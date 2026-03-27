const sshManager = require('../services/sshManager');
const { authenticateSocket } = require('../middleware/skyauth');
const metricsCollector = require('../utils/metricsCollector');
const { serverStore } = require('../utils/database');

/**
 * Terminal WebSocket Handler
 * Manages real-time terminal sessions via WebSocket
 * Updated to use SkyAuth and PostgreSQL
 */
module.exports = (io) => {
  // Store active terminal sessions
  const sessions = new Map(); // terminalId -> { connectionId, stream, userId, serverId, config, socketId }

  // Store active monitoring sessions
  const monitoringSessions = new Map(); // socketId -> Set of serverIds being monitored

  io.on('connection', async (socket) => {

	let isAuthenticated = false;
	let userId = null;
	let user = null;

	/**
	 * Authenticate the WebSocket connection using SkyAuth
	 */
	socket.on('auth', async (data) => {
	  try {
		const { token } = data;

		if (!token) {
		  socket.emit('auth:error', { message: 'No token provided' });
		  return;
		}

		// Create a mock socket object for authenticateSocket
		const mockSocket = {
		  handshake: {
			auth: { token }
		  }
		};

		// Verify with SkyAuth
		user = await authenticateSocket(mockSocket);

		if (!user || !user.id) {
		  socket.emit('auth:error', { message: 'Invalid token' });
		  return;
		}

		isAuthenticated = true;
		userId = user.id;

		socket.emit('auth:success', {
		  message: 'Authentication successful',
		  user: { id: user.id, username: user.username, email: user.email }
		});
	  } catch (error) {
		console.error('[Terminal] Authentication error:', error.message);
		socket.emit('auth:error', { message: error.message });
	  }
	});

	/**
	 * Connect to a server and start terminal session
	 */
	socket.on('terminal:connect', async (data) => {
	  try {
		if (!isAuthenticated) {
		  socket.emit('terminal:error', { terminalId: data.terminalId, message: 'Not authenticated' });
		  return;
		}

		const { terminalId, serverId, config } = data;

		if (!terminalId || !config || !config.host || !config.username) {
		  socket.emit('terminal:error', { terminalId, message: 'Invalid server configuration or missing terminalId' });
		  return;
		}

		// Create unique connection ID for sshManager
		const connectionId = `${userId}-${terminalId}`;


		// Connect to SSH server
		await sshManager.connect(connectionId, config);

		// Terminal options - use provided size or defaults
		const terminalOptions = {
		  term: 'xterm-256color',
		  cols: data.cols || 80,
		  rows: data.rows || 24
		};

		// Start interactive shell with PTY options
		const stream = await sshManager.startShell(
		  connectionId,
		  // On shell output
		  (outputData) => {
			socket.emit('terminal:output', { terminalId, data: outputData });
		  },
		  // On shell close
		  (error) => {
			if (error) {
			  socket.emit('terminal:error', { terminalId, message: error.message || 'Unknown shell error' });
			}
		  },
		  terminalOptions
		);

		// Store session keyed by terminalId
		sessions.set(terminalId, {
		  connectionId,
		  stream,
		  userId,
		  serverId,
		  config: {
			host: config.host,
			username: config.username,
			port: config.port
		  },
		  socketId: socket.id
		});

		socket.emit('terminal:ready', {
		  terminalId,
		  connectionId,
		  message: `Connected to ${config.username}@${config.host}`
		});

	  } catch (error) {
		console.error(`[Terminal] Connection error for terminal ${data.terminalId}:`, error.message);
		socket.emit('terminal:error', {
		  terminalId: data.terminalId,
		  message: `Connection failed: ${error.message}`
		});
	  }
	});

	/**
	 * Send input to terminal
	 */
	    socket.on('terminal:input', (data) => {
	      const { terminalId, data: inputData } = data;
	      const session = sessions.get(terminalId);

	      if (!session || !session.stream) {
	        console.error(`[Terminal] No active terminal session found for terminalId: ${terminalId}`);
	        socket.emit('terminal:error', { terminalId, message: 'No active terminal session' });
	        return;
	      }

	      try {
	        session.stream.write(inputData);
	      } catch (error) {
	        console.error(`[Terminal] Write error for terminal ${terminalId}:`, error);
	        socket.emit('terminal:error', { terminalId, message: error.message || 'Unknown write error' });
	      }
	    });
	  /**
	   * Resize terminal window
	   */
	  socket.on('terminal:resize', (data) => {
	    const { terminalId, cols, rows } = data;
	    const session = sessions.get(terminalId);

	    if (!session || !session.stream) {
	      return;
	    }

	    // Validate dimensions
	    if (!cols || !rows || typeof cols !== 'number' || typeof rows !== 'number') {
	      console.error(`[Terminal] Invalid resize dimensions for terminal ${terminalId}: cols=${cols}, rows=${rows}`);
	      return;
	    }

	    if (cols < 1 || rows < 1 || cols > 1000 || rows > 1000) {
	      console.error(`[Terminal] Resize dimensions out of range for terminal ${terminalId}: ${cols}x${rows}`);
	      return;
	    }

	    if (session.stream.setWindow) {
	      try {
	        session.stream.setWindow(rows, cols);
	      } catch (error) {
	        console.error(`[Terminal] Resize error for terminal ${terminalId}:`, error.message);
	      }
	    }
	  });

	  /**
	   * Execute a single command (non-interactive)
	   */
	  socket.on('command:execute', async (data) => {
	    try {
	      if (!isAuthenticated) {
	        socket.emit('command:error', { message: 'Not authenticated' });
	        return;
	      }

	      const { serverId, config, command } = data;

	      if (!command) {
	        socket.emit('command:error', { message: 'No command provided' });
	        return;
	      }

	      // Create temporary connection ID for command execution
	      const connectionId = `cmd-${userId}-${serverId}-${Date.now()}`;

	      // Connect if not already connected
	      if (!sshManager.isConnected(connectionId)) {
	        await sshManager.connect(connectionId, config);
	      }

	      // Execute command
	      const result = await sshManager.executeCommand(connectionId, command);

	      socket.emit('command:result', {
	        command,
	        ...result
	      });

	      // Clean up temporary connection
	      setTimeout(() => {
	        sshManager.disconnect(connectionId);
	      }, 1000);

	    } catch (error) {
	      console.error(`[Terminal] Command execution error:`, error.message);
	      socket.emit('command:error', {
	        message: error.message
	      });
	    }
	  });

	  /**
	   * Disconnect terminal session
	   */
	  socket.on('terminal:disconnect', (data) => {
	    const { terminalId } = data;
	    const session = sessions.get(terminalId);

	    if (session) {

	      try {
	        if (session.stream) {
	          session.stream.end();
	        }
	        sshManager.disconnect(session.connectionId);
	      } catch (error) {
	        console.error(`[Terminal] Disconnect error for terminal ${terminalId}:`, error.message);
	      }

	      sessions.delete(terminalId);
	      socket.emit('terminal:closed', { terminalId });
	    }
	  });

	  /**
	   * Get connection status
	   */
	  socket.on('terminal:status', (data) => {
	    const { terminalId } = data;
	    const session = sessions.get(terminalId);

	    if (session) {
	      const metadata = sshManager.getMetadata(session.connectionId);
	      socket.emit('terminal:status', {
	        terminalId,
	        connected: true,
	        ...session.config,
	        ...metadata
	      });
	    } else {
	      socket.emit('terminal:status', {
	        terminalId,
	        connected: false
	      });
	    }
	  });

	  /**
	   * Start monitoring a server
	   */
	  socket.on('monitoring:start', async (data) => {
	    try {
	      if (!isAuthenticated) {
	        socket.emit('monitoring:error', { message: 'Not authenticated' });
	        return;
	      }

	      const { serverId } = data;

	      if (!serverId) {
	        socket.emit('monitoring:error', { message: 'Server ID required' });
	        return;
	      }

	      // Get server details from PostgreSQL
	      const server = await serverStore.getServerById(serverId, userId);

	      if (!server) {
	        socket.emit('monitoring:error', { message: 'Server not found or access denied' });
	        return;
	      }

	      // Get decrypted credentials
	      const credentials = await serverStore.getServerCredentials(serverId, userId);

	      // Server config
	      const serverConfig = {
	        host: server.host,
	        port: server.port,
	        username: server.username,
	        password: credentials
	      };


	      // Add to monitoring sessions
	      if (!monitoringSessions.has(socket.id)) {
	        monitoringSessions.set(socket.id, new Set());
	      }
	      monitoringSessions.get(socket.id).add(serverId);

	      // Start collecting metrics
	      metricsCollector.startCollecting(serverId, serverConfig, (error, metrics) => {
	        if (error) {
	          console.error(`[Monitoring] Error collecting metrics for server ${serverId}:`, error.message);
	          socket.emit('monitoring:error', {
	            serverId,
	            message: `Failed to collect metrics: ${error.message}`
	          });
	        } else {
	          socket.emit('monitoring:metrics', {
	            serverId,
	            metrics
	          });
	        }
	      }, 3000); // Collect every 3 seconds

	      socket.emit('monitoring:started', { serverId });

	    } catch (error) {
	      console.error(`[Monitoring] Start monitoring error:`, error.message);
	      socket.emit('monitoring:error', { message: error.message });
	    }
	  });

	  /**
	   * Stop monitoring a server
	   */
	  socket.on('monitoring:stop', (data) => {
	    try {
	      const { serverId } = data;

	      if (!serverId) {
	        return;
	      }


	      // Remove from monitoring sessions
	      const socketServers = monitoringSessions.get(socket.id);
	      if (socketServers) {
	        socketServers.delete(serverId);
	        if (socketServers.size === 0) {
	          monitoringSessions.delete(socket.id);
	        }
	      }

	      // Check if any other socket is monitoring this server
	      let isServerBeingMonitored = false;
	      for (const [, servers] of monitoringSessions.entries()) {
	        if (servers.has(serverId)) {
	          isServerBeingMonitored = true;
	          break;
	        }
	      }

	      // Stop collecting if no one is monitoring
	      if (!isServerBeingMonitored) {
	        metricsCollector.stopCollecting(serverId);
	      }

	      socket.emit('monitoring:stopped', { serverId });

	    } catch (error) {
	      console.error(`[Monitoring] Stop monitoring error:`, error.message);
	    }
	  });

	  /**
	   * List services on a server
	   */
	  socket.on('services:list', async (data) => {
	    try {
	      if (!isAuthenticated) {
	        socket.emit('services:error', { message: 'Not authenticated' });
	        return;
	      }

	      const { serverId } = data;

	      if (!serverId) {
	        socket.emit('services:error', { message: 'Server ID required' });
	        return;
	      }

	      // Get server details from PostgreSQL
	      const server = await serverStore.getServerById(serverId, userId);

	      if (!server) {
	        socket.emit('services:error', { message: 'Server not found or access denied' });
	        return;
	      }

	      // Get decrypted credentials
	      const credentials = await serverStore.getServerCredentials(serverId, userId);

	      const serverConfig = {
	        host: server.host,
	        port: server.port,
	        username: server.username,
	        password: credentials
	      };


	      const connectionId = `services-${userId}-${serverId}`;

	      // Connect to SSH server
	      await sshManager.connect(connectionId, serverConfig);

	      // Get ALL system services (systemd) - removed head limit
	      const systemServicesResult = await sshManager.executeCommand(
	        connectionId,
	        "systemctl list-units --type=service --state=active,inactive --plain --no-pager --no-legend | awk '{print $1, $2, $3, $4}'"
	      );

	      // Get user-enabled services to identify which ones are user-started
	      const userServicesResult = await sshManager.executeCommand(
	        connectionId,
	        "systemctl list-unit-files --type=service --state=enabled --plain --no-pager --no-legend | awk '{print $1}'"
	      );

	      // Parse user-enabled services into a Set for quick lookup
	      const userEnabledServices = new Set();
	      if (userServicesResult.stdout) {
	        const lines = userServicesResult.stdout.trim().split('\n');
	        for (const line of lines) {
	          const serviceName = line.trim().replace('.service', '');
	          userEnabledServices.add(serviceName);
	        }
	      }

	      // Get Docker containers
	      const dockerResult = await sshManager.executeCommand(
	        connectionId,
	        "docker ps -a --format '{{.Names}}|{{.State}}|{{.Status}}' 2>/dev/null || echo ''"
	      );

	      // List of common system services (not user-started)
	      const systemServicePrefixes = [
	        'systemd-', 'dbus', 'accounts-daemon', 'acpid', 'apparmor', 'apport',
	        'atd', 'avahi-', 'bluetooth', 'console-setup', 'cron', 'cups',
	        'getty@', 'irqbalance', 'keyboard-setup', 'kmod-static-nodes',
	        'ModemManager', 'multipathd', 'network', 'networking', 'NetworkManager',
	        'packagekit', 'polkit', 'rsyslog', 'rtkit-daemon', 'setvtrgb',
	        'snapd', 'ssh', 'sshd', 'switcheroo-control', 'udev', 'udisks2',
	        'unattended-upgrades', 'upower', 'user@', 'wpa_supplicant'
	      ];

	      // Parse system services
	      const systemServices = [];
	      if (systemServicesResult.stdout) {
	        const lines = systemServicesResult.stdout.trim().split('\n');
	        for (const line of lines) {
	          const parts = line.trim().split(/\s+/);
	          if (parts.length >= 3) {
	            const serviceName = parts[0].replace('.service', '');

	            // Determine if this is a user service or system service
	            const isSystemService = systemServicePrefixes.some(prefix =>
	              serviceName.startsWith(prefix) || serviceName === prefix
	            );
	            const isUserEnabled = userEnabledServices.has(serviceName);

	            // Category: 'user' if enabled and not a common system service, otherwise 'system'
	            const category = (!isSystemService && isUserEnabled) ? 'user' : 'system';

	            systemServices.push({
	              name: serviceName,
	              status: parts[2] || 'unknown',
	              type: 'system',
	              category: category,
	              cpu: 0,
	              memory: 'N/A',
	              uptime: 'N/A'
	            });
	          }
	        }
	      }

	      // Parse Docker containers - all Docker containers are considered user services
	      const dockerContainers = [];
	      if (dockerResult.stdout && dockerResult.stdout.trim()) {
	        const lines = dockerResult.stdout.trim().split('\n').filter(l => l);
	        for (const line of lines) {
	          const parts = line.split('|');
	          if (parts.length >= 2) {
	            dockerContainers.push({
	              name: parts[0],
	              status: parts[1],
	              type: 'docker',
	              category: 'user',
	              cpu: 0,
	              memory: 'N/A',
	              uptime: parts[2] || 'N/A'
	            });
	          }
	        }
	      }

	      const services = [...systemServices, ...dockerContainers];

	      socket.emit('services:list', { serverId, services });

	      // Clean up connection
	      setTimeout(() => {
	        sshManager.disconnect(connectionId);
	      }, 1000);

	    } catch (error) {
	      console.error(`[Services] List services error:`, error.message);
	      socket.emit('services:error', { message: error.message });
	    }
	  });

	  /**
	   * Get service logs
	   */
	  socket.on('services:logs', async (data) => {
	    try {
	      if (!isAuthenticated) {
	        socket.emit('services:error', { message: 'Not authenticated' });
	        return;
	      }

	      const { serverId, serviceName, serviceType } = data;

	      if (!serverId || !serviceName || !serviceType) {
	        socket.emit('services:error', { message: 'Server ID, service name, and type required' });
	        return;
	      }

	      // Get server details from PostgreSQL
	      const server = await serverStore.getServerById(serverId, userId);

	      if (!server) {
	        socket.emit('services:error', { message: 'Server not found or access denied' });
	        return;
	      }

	      // Get decrypted credentials
	      const credentials = await serverStore.getServerCredentials(serverId, userId);

	      const serverConfig = {
	        host: server.host,
	        port: server.port,
	        username: server.username,
	        password: credentials
	      };


	      const connectionId = `services-logs-${userId}-${serverId}`;

	      // Connect to SSH server
	      await sshManager.connect(connectionId, serverConfig);

	      let command;
	      let logs = [];

	      if (serviceType === 'docker') {
	        command = `docker logs --tail 100 ${serviceName} 2>&1`;
	        const result = await sshManager.executeCommand(connectionId, command);
	        logs = result.stdout ? result.stdout.trim().split('\n').filter(l => l) : [];
	      } else {
	        // Try without sudo first (for users in systemd-journal/adm groups)
	        command = `journalctl -u ${serviceName}.service -n 100 --no-pager 2>&1`;
	        let result = await sshManager.executeCommand(connectionId, command);

	        // If permission denied, try with sudo -n (non-interactive)
	        if (result.stderr && result.stderr.includes('systemd-journal')) {
	          command = `sudo -n journalctl -u ${serviceName}.service -n 100 --no-pager 2>&1`;
	          result = await sshManager.executeCommand(connectionId, command);

	          // If sudo also fails, provide helpful error message
	          if (result.stderr && (result.stderr.includes('password is required') || result.stderr.includes('a terminal is required'))) {
	            logs = [
	              'Error: Unable to read service logs. This requires one of the following:',
	              '',
	              '1. Add your user to the systemd-journal group:',
	              '   sudo usermod -aG systemd-journal <username>',
	              '',
	              '2. Configure passwordless sudo for journalctl:',
	              '   sudo visudo',
	              '   Add line: <username> ALL=(ALL) NOPASSWD: /usr/bin/journalctl',
	              '',
	              '3. Use a user account with admin privileges',
	              '',
	              'After making changes, log out and log back in for group changes to take effect.'
	            ];
	          } else {
	            logs = result.stdout ? result.stdout.trim().split('\n').filter(l => l) : [];
	          }
	        } else {
	          logs = result.stdout ? result.stdout.trim().split('\n').filter(l => l) : [];
	        }
	      }

	      socket.emit('services:logs', { serverId, serviceName, logs });

	      // Clean up connection
	      setTimeout(() => {
	        sshManager.disconnect(connectionId);
	      }, 1000);

	    } catch (error) {
	      console.error(`[Services] Get logs error:`, error.message);
	      socket.emit('services:error', { message: error.message });
	    }
	  });

	  /**
	   * Perform service action (start/stop/restart)
	   */
	  socket.on('services:action', async (data) => {
	    try {
	      if (!isAuthenticated) {
	        socket.emit('services:error', { message: 'Not authenticated' });
	        return;
	      }

	      const { serverId, serviceName, serviceType, action } = data;

	      if (!serverId || !serviceName || !serviceType || !action) {
	        socket.emit('services:error', { message: 'Server ID, service name, type, and action required' });
	        return;
	      }

	      if (!['start', 'stop', 'restart'].includes(action)) {
	        socket.emit('services:error', { message: 'Invalid action' });
	        return;
	      }

	      // Get server details from PostgreSQL
	      const server = await serverStore.getServerById(serverId, userId);

	      if (!server) {
	        socket.emit('services:error', { message: 'Server not found or access denied' });
	        return;
	      }

	      // Get decrypted credentials
	      const credentials = await serverStore.getServerCredentials(serverId, userId);

	      const serverConfig = {
	        host: server.host,
	        port: server.port,
	        username: server.username,
	        password: credentials
	      };


	      const connectionId = `services-action-${userId}-${serverId}`;

	      // Connect to SSH server
	      await sshManager.connect(connectionId, serverConfig);

	      let command;
	      if (serviceType === 'docker') {
	        command = `docker ${action} ${serviceName}`;
	      } else {
	        command = `sudo systemctl ${action} ${serviceName}.service`;
	      }

	      const result = await sshManager.executeCommand(connectionId, command);

	      socket.emit('services:action:result', {
	        serverId,
	        serviceName,
	        action,
	        success: result.exitCode === 0,
	        message: result.exitCode === 0 ? `Successfully ${action}ed ${serviceName}` : result.stderr
	      });

	      // Clean up connection
	      setTimeout(() => {
	        sshManager.disconnect(connectionId);
	      }, 1000);

	    } catch (error) {
	      console.error(`[Services] Action error:`, error.message);
	      socket.emit('services:error', { message: error.message });
	    }
	  });

	  /**
	   * List files in a directory
	   */
	  socket.on('files:list', async (data) => {
	    try {
	      if (!isAuthenticated) {
	        socket.emit('files:error', { message: 'Not authenticated' });
	        return;
	      }

	      const { serverId, path } = data;

	      if (!serverId || !path) {
	        socket.emit('files:error', { message: 'Server ID and path required' });
	        return;
	      }

	      // Get server details from PostgreSQL
	      const server = await serverStore.getServerById(serverId, userId);

	      if (!server) {
	        socket.emit('files:error', { message: 'Server not found or access denied' });
	        return;
	      }

	      // Get decrypted credentials
	      const credentials = await serverStore.getServerCredentials(serverId, userId);

	      const serverConfig = {
	        host: server.host,
	        port: server.port,
	        username: server.username,
	        password: credentials
	      };


	      const connectionId = `files-${userId}-${serverId}`;
	      await sshManager.connect(connectionId, serverConfig);

	      // Expand tilde to home directory if needed
	      let expandedPath = path;
	      if (path === '~' || path.startsWith('~/')) {
	        const homeDirResult = await sshManager.executeCommand(connectionId, 'echo $HOME');
	        const homeDir = homeDirResult.stdout.trim();
	        expandedPath = path === '~' ? homeDir : path.replace('~', homeDir);
	      }

	      // Use ls with detailed info
	      const command = `ls -lah --time-style=long-iso "${expandedPath}" 2>&1`;
	      const result = await sshManager.executeCommand(connectionId, command);

	      const files = [];
	      if (result.stdout) {
	        const lines = result.stdout.trim().split('\n').slice(1); // Skip "total" line
	        for (const line of lines) {
	          // Updated regex to handle human-readable sizes (4.0K, 336K, etc.)
	          const match = line.match(/^([drwx-]+)\s+\d+\s+\S+\s+\S+\s+(\S+)\s+(\S+\s+\S+)\s+(.+)$/);
	          if (match) {
	            const [, permissions, size, date, name] = match;
	            if (name !== '.' && name !== '..') {
	              files.push({
	                name,
	                type: permissions.startsWith('d') ? 'directory' : 'file',
	                permissions,
	                size: size, // Keep as string (e.g., "4.0K")
	                modified: date
	              });
	            }
	          }
	        }
	      }

	      socket.emit('files:list', { serverId, path, files });

	      setTimeout(() => {
	        sshManager.disconnect(connectionId);
	      }, 1000);

	    } catch (error) {
	      console.error(`[Files] List error:`, error.message);
	      socket.emit('files:error', { serverId: data.serverId, message: error.message });
	    }
	  });

	  /**
	   * Download a file
	   */
	  socket.on('files:download', async (data) => {
	    try {
	      if (!isAuthenticated) {
	        socket.emit('files:error', { message: 'Not authenticated' });
	        return;
	      }

	      const { serverId, path } = data;

	      // Get server details from PostgreSQL
	      const server = await serverStore.getServerById(serverId, userId);

	      if (!server) {
	        socket.emit('files:error', { message: 'Server not found or access denied' });
	        return;
	      }

	      // Get decrypted credentials
	      const credentials = await serverStore.getServerCredentials(serverId, userId);

	      const serverConfig = {
	        host: server.host,
	        port: server.port,
	        username: server.username,
	        password: credentials
	      };


	      const connectionId = `files-dl-${userId}-${serverId}`;
	      await sshManager.connect(connectionId, serverConfig);

	      // Expand tilde to home directory if needed
	      let expandedPath = path;
	      if (path === '~' || path.startsWith('~/')) {
	        const homeDirResult = await sshManager.executeCommand(connectionId, 'echo $HOME');
	        const homeDir = homeDirResult.stdout.trim();
	        expandedPath = path === '~' ? homeDir : path.replace('~', homeDir);
	      }

	      // Read file and base64 encode
	      const command = `base64 "${expandedPath}" 2>&1`;
	      const result = await sshManager.executeCommand(connectionId, command);

	      if (result.exitCode === 0 && result.stdout) {
	        const filename = path.split('/').pop();
	        socket.emit('files:download', {
	          serverId,
	          filename,
	          content: result.stdout.trim(),
	          mimeType: 'application/octet-stream'
	        });
	      } else {
	        socket.emit('files:error', { serverId, message: 'Failed to read file' });
	      }

	      setTimeout(() => {
	        sshManager.disconnect(connectionId);
	      }, 1000);

	    } catch (error) {
	      console.error(`[Files] Download error:`, error.message);
	      socket.emit('files:error', { serverId: data.serverId, message: error.message });
	    }
	  });

	  /**
	   * Upload a file
	   */
	  socket.on('files:upload', async (data) => {
	    try {
	      if (!isAuthenticated) {
	        socket.emit('files:error', { message: 'Not authenticated' });
	        return;
	      }

	      const { serverId, path, filename, content } = data;

	      // Get server details from PostgreSQL
	      const server = await serverStore.getServerById(serverId, userId);

	      if (!server) {
	        socket.emit('files:error', { message: 'Server not found or access denied' });
	        return;
	      }

	      // Get decrypted credentials
	      const credentials = await serverStore.getServerCredentials(serverId, userId);

	      const serverConfig = {
	        host: server.host,
	        port: server.port,
	        username: server.username,
	        password: credentials
	      };


	      const connectionId = `files-ul-${userId}-${serverId}`;
	      await sshManager.connect(connectionId, serverConfig);

	      // Expand tilde to home directory if needed
	      let expandedPath = path;
	      if (path === '~' || path.startsWith('~/')) {
	        const homeDirResult = await sshManager.executeCommand(connectionId, 'echo $HOME');
	        const homeDir = homeDirResult.stdout.trim();
	        expandedPath = path === '~' ? homeDir : path.replace('~', homeDir);
	      }

	      const fullPath = expandedPath === '/' ? `/${filename}` : `${expandedPath}/${filename}`;

	      // Write base64 content to file
	      const command = `echo "${content}" | base64 -d > "${fullPath}" 2>&1`;
	      const result = await sshManager.executeCommand(connectionId, command);

	      socket.emit('files:uploaded', {
	        serverId,
	        success: result.exitCode === 0,
	        message: result.exitCode === 0 ? 'File uploaded successfully' : result.stderr
	      });

	      setTimeout(() => {
	        sshManager.disconnect(connectionId);
	      }, 1000);

	    } catch (error) {
	      console.error(`[Files] Upload error:`, error.message);
	      socket.emit('files:error', { serverId: data.serverId, message: error.message });
	    }
	  });

	  /**
	   * Delete a file or directory
	   */
	  socket.on('files:delete', async (data) => {
	    try {
	      if (!isAuthenticated) {
	        socket.emit('files:error', { message: 'Not authenticated' });
	        return;
	      }

	      const { serverId, path } = data;

	      // Get server details from PostgreSQL
	      const server = await serverStore.getServerById(serverId, userId);

	      if (!server) {
	        socket.emit('files:error', { message: 'Server not found or access denied' });
	        return;
	      }

	      // Get decrypted credentials
	      const credentials = await serverStore.getServerCredentials(serverId, userId);

	      const serverConfig = {
	        host: server.host,
	        port: server.port,
	        username: server.username,
	        password: credentials
	      };


	      const connectionId = `files-del-${userId}-${serverId}`;
	      await sshManager.connect(connectionId, serverConfig);

	      // Expand tilde to home directory if needed
	      let expandedPath = path;
	      if (path === '~' || path.startsWith('~/')) {
	        const homeDirResult = await sshManager.executeCommand(connectionId, 'echo $HOME');
	        const homeDir = homeDirResult.stdout.trim();
	        expandedPath = path === '~' ? homeDir : path.replace('~', homeDir);
	      }

	      // Delete file or directory
	      const command = `rm -rf "${expandedPath}" 2>&1`;
	      const result = await sshManager.executeCommand(connectionId, command);

	      socket.emit('files:deleted', {
	        serverId,
	        success: result.exitCode === 0,
	        message: result.exitCode === 0 ? 'Deleted successfully' : result.stderr
	      });

	      setTimeout(() => {
	        sshManager.disconnect(connectionId);
	      }, 1000);

	    } catch (error) {
	      console.error(`[Files] Delete error:`, error.message);
	      socket.emit('files:error', { serverId: data.serverId, message: error.message });
	    }
	  });

	  /**
	   * Read a file for editing
	   */
	  socket.on('files:read', async (data) => {
	    try {
	      if (!isAuthenticated) {
	        socket.emit('files:error', { message: 'Not authenticated' });
	        return;
	      }

	      const { serverId, path } = data;

	      // Get server details from PostgreSQL
	      const server = await serverStore.getServerById(serverId, userId);

	      if (!server) {
	        socket.emit('files:error', { message: 'Server not found or access denied' });
	        return;
	      }

	      // Get decrypted credentials
	      const credentials = await serverStore.getServerCredentials(serverId, userId);

	      const serverConfig = {
	        host: server.host,
	        port: server.port,
	        username: server.username,
	        password: credentials
	      };


	      const connectionId = `files-read-${userId}-${serverId}`;
	      await sshManager.connect(connectionId, serverConfig);

	      // Expand tilde to home directory if needed
	      let expandedPath = path;
	      if (path === '~' || path.startsWith('~/')) {
	        const homeDirResult = await sshManager.executeCommand(connectionId, 'echo $HOME');
	        const homeDir = homeDirResult.stdout.trim();
	        expandedPath = path === '~' ? homeDir : path.replace('~', homeDir);
	      }

	      // Read file content
	      const command = `cat "${expandedPath}" 2>&1`;
	      const result = await sshManager.executeCommand(connectionId, command);

	      if (result.exitCode === 0) {
	        socket.emit('files:content', {
	          serverId,
	          path,
	          content: result.stdout
	        });
	      } else {
	        socket.emit('files:error', { serverId, message: `Failed to read file: ${result.stderr}` });
	      }

	      setTimeout(() => {
	        sshManager.disconnect(connectionId);
	      }, 1000);

	    } catch (error) {
	      console.error(`[Files] Read error:`, error.message);
	      socket.emit('files:error', { serverId: data.serverId, message: error.message });
	    }
	  });

	  /**
	   * Save a file
	   */
	  socket.on('files:save', async (data) => {
	    try {
	      if (!isAuthenticated) {
	        socket.emit('files:error', { message: 'Not authenticated' });
	        return;
	      }

	      const { serverId, path, content } = data;

	      // Get server details from PostgreSQL
	      const server = await serverStore.getServerById(serverId, userId);

	      if (!server) {
	        socket.emit('files:error', { message: 'Server not found or access denied' });
	        return;
	      }

	      // Get decrypted credentials
	      const credentials = await serverStore.getServerCredentials(serverId, userId);

	      const serverConfig = {
	        host: server.host,
	        port: server.port,
	        username: server.username,
	        password: credentials
	      };


	      const connectionId = `files-save-${userId}-${serverId}`;
	      await sshManager.connect(connectionId, serverConfig);

	      // Expand tilde to home directory if needed
	      let expandedPath = path;
	      if (path === '~' || path.startsWith('~/')) {
	        const homeDirResult = await sshManager.executeCommand(connectionId, 'echo $HOME');
	        const homeDir = homeDirResult.stdout.trim();
	        expandedPath = path === '~' ? homeDir : path.replace('~', homeDir);
	      }

	      // Escape single quotes in content for shell
	      const escapedContent = content.replace(/'/g, "'\\''");

	      // Write content to file using cat with heredoc
	      const command = `cat > "${expandedPath}" << 'EOFMARKER'\n${escapedContent}\nEOFMARKER\n`;
	      const result = await sshManager.executeCommand(connectionId, command);

	      socket.emit('files:saved', {
	        serverId,
	        success: result.exitCode === 0,
	        message: result.exitCode === 0 ? 'File saved successfully' : result.stderr
	      });

	      setTimeout(() => {
	        sshManager.disconnect(connectionId);
	      }, 1000);

	    } catch (error) {
	      console.error(`[Files] Save error:`, error.message);
	      socket.emit('files:error', { serverId: data.serverId, message: error.message });
	    }
	  });

	  /**
	   * Handle client disconnect
	   */
	    socket.on('disconnect', (reason) => {

	      // Clean up all terminal sessions for this socket
	      for (const [terminalId, session] of sessions.entries()) {
	        if (session.socketId === socket.id) {
	          try {
	            if (session.stream) {
	              session.stream.end();
	            }
	            sshManager.disconnect(session.connectionId);
	            sessions.delete(terminalId);
	          } catch (error) {
	            console.error(`[Terminal] Error cleaning up terminal ${terminalId}:`, error.message);
	          }
	        }
	      }

	      // Clean up monitoring sessions for this socket
	      const socketServers = monitoringSessions.get(socket.id);
	      if (socketServers) {
	        for (const serverId of socketServers) {
	          // Check if any other socket is monitoring this server
	          let isServerBeingMonitored = false;
	          for (const [otherSocketId, servers] of monitoringSessions.entries()) {
	            if (otherSocketId !== socket.id && servers.has(serverId)) {
	              isServerBeingMonitored = true;
	              break;
	            }
	          }

	          // Stop collecting if no one else is monitoring
	          if (!isServerBeingMonitored) {
	            metricsCollector.stopCollecting(serverId);
	          }
	        }
	        monitoringSessions.delete(socket.id);
	      }
	    });

	/**
	 * Error handling
	 */
	socket.on('error', (error) => {
	  console.error(`[Terminal] Socket error for ${socket.id}:`, error);
	});
  });

  // Cleanup on server shutdown
  process.on('SIGTERM', () => {
	sshManager.disconnectAll();
	sessions.clear();
	metricsCollector.stopAll();
	monitoringSessions.clear();
  });

  return io;
};
