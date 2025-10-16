const { Client } = require('ssh2');

/**
 * SSH Connection Manager
 * Manages SSH connections to multiple servers
 */
class SSHManager {
  constructor() {
	// Map of connectionId -> SSH Client
	this.connections = new Map();
	
	// Map of connectionId -> connection metadata
	this.metadata = new Map();
	
  }
  
  /**
   * Connect to a remote server via SSH
   * @param {string} connectionId - Unique identifier for this connection
   * @param {object} config - SSH configuration
   * @returns {Promise<Client>} SSH client instance
   */
    async connect(connectionId, config) {
      return new Promise((resolve, reject) => {
        // Check if already connected
        if (this.connections.has(connectionId)) {
          return resolve(this.connections.get(connectionId));
        }
        
        const conn = new Client();
        
        // Connection ready
        conn.on('ready', () => {
		this.connections.set(connectionId, conn);
		this.metadata.set(connectionId, {
		  host: config.host,
		  port: config.port,
		  username: config.username,
		  connectedAt: new Date(),
		  lastActivity: new Date()
		});
		
		resolve(conn);
	  });
	  
	  // Connection error
	  conn.on('error', (err) => {
		console.error(`❌ SSH connection error (${connectionId}):`, err.message);
		this.cleanup(connectionId);
		reject(err);
	  });
	  
	  // Connection closed
	  conn.on('close', () => {
		this.cleanup(connectionId);
	  });
	  
	  // Connection end
	  conn.on('end', () => {
		this.cleanup(connectionId);
	  });
	  
	  // Attempt connection
	  try {
		const sshConfig = {
		  host: config.host,
		  port: config.port || 22,
		  username: config.username,
		  readyTimeout: parseInt(process.env.SSH_CONNECTION_TIMEOUT) || 30000,
		  keepaliveInterval: parseInt(process.env.SSH_KEEPALIVE_INTERVAL) || 10000,
		  keepaliveCountMax: 3
		};
		
		// Authentication: password or private key
		if (config.password) {
		  sshConfig.password = config.password;
		} else {
		  return reject(new Error('Password is required for authentication'));
		}
		
		conn.connect(sshConfig);
	  } catch (error) {
		reject(error);
	  }
	});
  }
  
  /**
   * Execute a command on a remote server
   * @param {string} connectionId - Connection identifier
   * @param {string} command - Command to execute
   * @returns {Promise<object>} Command output
   */
  async executeCommand(connectionId, command) {
	return new Promise((resolve, reject) => {
	  const conn = this.connections.get(connectionId);
	  
	  if (!conn) {
		return reject(new Error(`Connection ${connectionId} not found`));
	  }
	  
	  // Update last activity
	  const meta = this.metadata.get(connectionId);
	  if (meta) {
		meta.lastActivity = new Date();
	  }
	  
	  conn.exec(command, (err, stream) => {
		if (err) {
		  console.error(`❌ Command execution error:`, err.message);
		  return reject(err);
		}
		
		let stdout = '';
		let stderr = '';
		
		stream.on('data', (data) => {
		  stdout += data.toString();
		});
		
		stream.stderr.on('data', (data) => {
		  stderr += data.toString();
		});
		
		stream.on('close', (code, signal) => {
		  resolve({
			stdout: stdout,
			stderr: stderr,
			exitCode: code,
			signal: signal
		  });
		});
		
		stream.on('error', (error) => {
		  reject(error);
		});
	  });
	});
  }
  
  /**
   * Start an interactive shell session
   * @param {string} connectionId - Connection identifier
   * @param {Function} onData - Callback for shell output
   * @param {Function} onClose - Callback for shell close
   * @param {object} terminalOptions - Terminal options (cols, rows, term type)
   * @returns {Promise<Stream>} Shell stream
   */
  async startShell(connectionId, onData, onClose, terminalOptions = {}) {
	return new Promise((resolve, reject) => {
	  const conn = this.connections.get(connectionId);

	  if (!conn) {
		return reject(new Error(`Connection ${connectionId} not found`));
	  }

	  // Set up PTY options for proper terminal emulation
	  const shellOptions = {
		term: terminalOptions.term || 'xterm-256color',
		cols: terminalOptions.cols || 80,
		rows: terminalOptions.rows || 24,
		modes: {
		  ECHO: 1,  // Enable echo
		  TTY_OP_ISPEED: 38400,  // Input speed
		  TTY_OP_OSPEED: 38400   // Output speed
		}
	  };

	  conn.shell(shellOptions, (err, stream) => {
		if (err) {
		  console.error(`❌ Shell creation error:`, err.message);
		  return reject(err);
		}

		
		// Handle shell output
		stream.on('data', (data) => {
		  if (onData) {
			onData(data.toString());
		  }
		});
		
		// Handle stderr
		stream.stderr.on('data', (data) => {
		  if (onData) {
			onData(data.toString());
		  }
		});
		
		// Handle shell close
		      stream.on('close', () => {
		        if (onClose) {
		          onClose(null); // Pass null for clean close
		        }
		      });		
		// Handle errors
		stream.on('error', (error) => {
		  console.error(`❌ Shell error:`, error.message);
		  if (onClose) {
			onClose(error);
		  }
		});
		
		resolve(stream);
	  });
	});
  }
  
  /**
   * Disconnect from a server
   * @param {string} connectionId - Connection identifier
   */
  disconnect(connectionId) {
	const conn = this.connections.get(connectionId);
	
	if (conn) {
	  conn.end();
	  this.cleanup(connectionId);
	}
  }
  
  /**
   * Clean up connection data
   * @param {string} connectionId - Connection identifier
   */
  cleanup(connectionId) {
	this.connections.delete(connectionId);
	this.metadata.delete(connectionId);
  }
  
  /**
   * Check if a connection exists and is active
   * @param {string} connectionId - Connection identifier
   * @returns {boolean}
   */
  isConnected(connectionId) {
	return this.connections.has(connectionId);
  }
  
  /**
   * Get connection metadata
   * @param {string} connectionId - Connection identifier
   * @returns {object|null}
   */
  getMetadata(connectionId) {
	return this.metadata.get(connectionId) || null;
  }
  
  /**
   * Get all active connections
   * @returns {Array}
   */
  getAllConnections() {
	const connections = [];
	
	for (const [id, meta] of this.metadata.entries()) {
	  connections.push({
		id,
		...meta
	  });
	}
	
	return connections;
  }
  
  /**
   * Get connection count
   * @returns {number}
   */
  getConnectionCount() {
	return this.connections.size;
  }
  
  /**
   * Disconnect all connections
   */
  disconnectAll() {
	
	for (const [connectionId, conn] of this.connections.entries()) {
	  try {
		conn.end();
	  } catch (error) {
		console.error(`Error disconnecting ${connectionId}:`, error.message);
	  }
	}
	
	this.connections.clear();
	this.metadata.clear();
	
  }
}

// Export singleton instance
module.exports = new SSHManager();