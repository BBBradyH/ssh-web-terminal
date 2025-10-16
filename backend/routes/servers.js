const express = require('express');
const router = express.Router();
const { auth } = require('../middleware/auth');
const sshManager = require('../services/sshManager');
const db = require('../utils/db');

/**
 * @route   GET /api/servers
 * @desc    Get all servers for current user
 * @access  Private
 */
router.get('/', auth, async (req, res) => {
  await db.read();
  const userServers = db.data.servers.filter(server => server.userId === req.user.id);
  res.json({
	count: userServers.length,
	servers: userServers.map(s => {
      const { password, privateKey, passphrase, ...server } = s;
      return server;
    })
  });
});

/**
 * @route   POST /api/servers
 * @desc    Add a new server
 * @access  Private
 */
router.post('/', auth, async (req, res) => {
  try {
	await db.read();
	const { name, host, port, username, password, privateKey, passphrase } = req.body;
	
	// Validation
	if (!name || !host || !username) {
	  return res.status(400).json({
		error: 'Validation failed',
		message: 'Name, host, and username are required'
	  });
	}

	if (!password) {
	  return res.status(400).json({
		error: 'Validation failed',
		message: 'Password is required'
	  });
	}
	
	

    const nextId = (db.data.servers.reduce((max, s) => Math.max(s.id, max), 0) || 0) + 1;
	
	  // Create server
		const server = {
		  id: nextId,
		  userId: req.user.id,
		  name,
		  host,
		  port: port || 22,
		  username,
		  password: password,
		  privateKey: privateKey,
		  passphrase: passphrase,
		  createdAt: new Date(),
		  lastConnected: null
		};

	db.data.servers.push(server);
	await db.write();
	
	// Return server without sensitive data
	const { password: _, privateKey: __, passphrase: ___, ...safeServer } = server;
	
	res.status(201).json({
	  message: 'Server added successfully',
	  server: safeServer
	});
  } catch (error) {
	res.status(500).json({
	  error: 'Failed to add server',
	  message: error.message
	});
  }
});

/**
 * @route   GET /api/servers/connections/active
 * @desc    Get all active SSH connections
 * @access  Private
 */
router.get('/connections/active', auth, (req, res) => {
  const connections = sshManager.getAllConnections();

  res.json({
	count: connections.length,
	connections
  });
});

/**
 * @route   GET /api/servers/:id
 * @desc    Get server by ID
 * @access  Private
 */
router.get('/:id', auth, async (req, res) => {
  await db.read();
  const server = db.data.servers.find(s => s.id === parseInt(req.params.id));

  if (!server) {
	return res.status(404).json({
	  error: 'Server not found'
	});
  }

  // Check ownership
  if (server.userId !== req.user.id) {
	return res.status(403).json({
	  error: 'Access denied'
	});
  }

  res.json({ server: server });
});

/**
 * @route   PUT /api/servers/:id
 * @desc    Update server
 * @access  Private
 */
router.put('/:id', auth, async (req, res) => {
  await db.read();
  const serverIndex = db.data.servers.findIndex(s => s.id === parseInt(req.params.id));
  
  if (serverIndex === -1) {
	return res.status(404).json({
	  error: 'Server not found'
	});
  }

  const server = db.data.servers[serverIndex];
  
  // Check ownership
  if (server.userId !== req.user.id) {
	return res.status(403).json({
	  error: 'Access denied'
	});
  }
  
  // Update allowed fields
  const { name, host, port, username, password, privateKey, passphrase } = req.body;
  
  if (name) server.name = name;
  if (host) server.host = host;
  if (port) server.port = port;
  if (username) server.username = username;
  if (password !== undefined) server.password = password;
  if (privateKey !== undefined) server.privateKey = privateKey;
  if (passphrase !== undefined) server.passphrase = passphrase;

  db.data.servers[serverIndex] = server;
  await db.write();
  
  // Return server without sensitive data
  const { password: _, privateKey: __, passphrase: ___, ...safeServer } = server;
  
  res.json({
	message: 'Server updated successfully',
	server: safeServer
  });
});

/**
 * @route   DELETE /api/servers/:id
 * @desc    Delete server
 * @access  Private
 */
router.delete('/:id', auth, async (req, res) => {
  await db.read();
  const serverIndex = db.data.servers.findIndex(s => s.id === parseInt(req.params.id));

  if (serverIndex === -1) {
	return res.status(404).json({
	  error: 'Server not found'
	});
  }

  const server = db.data.servers[serverIndex];

  // Check ownership
  if (server.userId !== req.user.id) {
	return res.status(403).json({
	  error: 'Access denied'
	});
  }
  
  db.data.servers.splice(serverIndex, 1);
  await db.write();
  
  res.json({
	message: 'Server deleted successfully'
  });
});

/**
 * @route   POST /api/servers/:id/test
 * @desc    Test SSH connection to server
 * @access  Private
 */
router.post('/:id/test', auth, async (req, res) => {
  try {
    await db.read();
	const server = db.data.servers.find(s => s.id === parseInt(req.params.id));
	
	if (!server) {
	  return res.status(404).json({
		error: 'Server not found'
	  });
	}
	
	// Check ownership
	if (server.userId !== req.user.id) {
	  return res.status(403).json({
		error: 'Access denied'
	  });
	}
	
	// Create test connection
	const connectionId = `test-${req.user.id}-${server.id}-${Date.now()}`;
	
	const config = {
	  host: server.host,
	  port: server.port,
	  username: server.username,
	  password: server.password,
	  privateKey: server.privateKey,
	  passphrase: server.passphrase
	};
	
	// Try to connect
	await sshManager.connect(connectionId, config);
	
	// Execute a simple command
	const result = await sshManager.executeCommand(connectionId, 'echo "Connection successful"');
	
	// Disconnect
	sshManager.disconnect(connectionId);
	
	// Update last connected time
    server.lastConnected = new Date();
    const serverIndex = db.data.servers.findIndex(s => s.id === parseInt(req.params.id));
    db.data.servers[serverIndex] = server;
	await db.write();
	
	res.json({
	  success: true,
	  message: 'Connection test successful',
	  output: result.stdout.trim()
	});
	
  } catch (error) {
	res.status(500).json({
	  success: false,
	  error: 'Connection test failed',
	  message: error.message
	});
  }
});

module.exports = router;
