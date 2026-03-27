/**
 * SkyTerm Servers API Routes
 * Manages SSH server configurations
 * Integrated with SkyAuth and PostgreSQL
 */

const express = require('express');
const router = express.Router();
const { authenticateToken } = require('../middleware/skyauth');
const { serverStore, auditLogger } = require('../utils/database');
const sshManager = require('../services/sshManager');

/**
 * @route   GET /api/servers
 * @desc    Get all servers for current user
 * @access  Private
 */
router.get('/', authenticateToken, async (req, res) => {
  try {
    const servers = await serverStore.getServersByUserId(req.user.id);

    res.json({
      count: servers.length,
      servers
    });
  } catch (error) {
    console.error('[Servers] Error fetching servers:', error);
    res.status(500).json({
      error: 'Failed to fetch servers',
      message: error.message
    });
  }
});

/**
 * @route   POST /api/servers
 * @desc    Add a new server
 * @access  Private
 */
router.post('/', authenticateToken, async (req, res) => {
  try {
    const { name, host, port, username, password, authType } = req.body;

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
        message: 'Password or SSH key is required'
      });
    }

    // Create server in database
    const server = await serverStore.createServer(req.user.id, {
      name,
      host,
      port: port || 22,
      username,
      password, // Will be encrypted by serverStore
      authType: authType || 'password'
    });

    // Log action
    await auditLogger.log(
      req.user.id,
      server.id,
      'server_created',
      { name, host, port: port || 22 }
    );

    res.status(201).json({
      message: 'Server added successfully',
      server
    });
  } catch (error) {
    console.error('[Servers] Error adding server:', error);
    res.status(500).json({
      error: 'Failed to add server',
      message: error.message
    });
  }
});

/**
 * @route   GET /api/servers/connections/active
 * @desc    Get all active SSH connections for current user
 * @access  Private
 */
router.get('/connections/active', authenticateToken, (req, res) => {
  try {
    const allConnections = sshManager.getAllConnections();

    // Filter to only user's connections
    const userConnections = allConnections.filter(conn =>
      conn.userId === req.user.id
    );

    res.json({
      count: userConnections.length,
      connections: userConnections
    });
  } catch (error) {
    console.error('[Servers] Error fetching connections:', error);
    res.status(500).json({
      error: 'Failed to fetch connections',
      message: error.message
    });
  }
});

/**
 * @route   GET /api/servers/:id
 * @desc    Get server by ID
 * @access  Private
 */
router.get('/:id', authenticateToken, async (req, res) => {
  try {
    const serverId = parseInt(req.params.id);

    if (isNaN(serverId)) {
      return res.status(400).json({
        error: 'Invalid server ID'
      });
    }

    const server = await serverStore.getServerById(serverId, req.user.id);

    if (!server) {
      return res.status(404).json({
        error: 'Server not found or access denied'
      });
    }

    res.json({ server });
  } catch (error) {
    console.error('[Servers] Error fetching server:', error);
    res.status(500).json({
      error: 'Failed to fetch server',
      message: error.message
    });
  }
});

/**
 * @route   PUT /api/servers/:id
 * @desc    Update server
 * @access  Private
 */
router.put('/:id', authenticateToken, async (req, res) => {
  try {
    const serverId = parseInt(req.params.id);

    if (isNaN(serverId)) {
      return res.status(400).json({
        error: 'Invalid server ID'
      });
    }

    const { name, host, port, username, password, authType } = req.body;

    // Build updates object (only include provided fields)
    const updates = {};
    if (name !== undefined) updates.name = name;
    if (host !== undefined) updates.host = host;
    if (port !== undefined) updates.port = port;
    if (username !== undefined) updates.username = username;
    if (password !== undefined) updates.password = password;
    if (authType !== undefined) updates.authType = authType;

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        error: 'No fields to update'
      });
    }

    const server = await serverStore.updateServer(serverId, req.user.id, updates);

    // Log action
    await auditLogger.log(
      req.user.id,
      serverId,
      'server_updated',
      { fields: Object.keys(updates) }
    );

    res.json({
      message: 'Server updated successfully',
      server
    });
  } catch (error) {
    console.error('[Servers] Error updating server:', error);

    if (error.message === 'Server not found or access denied') {
      return res.status(404).json({
        error: error.message
      });
    }

    res.status(500).json({
      error: 'Failed to update server',
      message: error.message
    });
  }
});

/**
 * @route   DELETE /api/servers/:id
 * @desc    Delete server
 * @access  Private
 */
router.delete('/:id', authenticateToken, async (req, res) => {
  try {
    const serverId = parseInt(req.params.id);

    if (isNaN(serverId)) {
      return res.status(400).json({
        error: 'Invalid server ID'
      });
    }

    // Get server name before deletion for audit log
    const server = await serverStore.getServerById(serverId, req.user.id);

    if (!server) {
      return res.status(404).json({
        error: 'Server not found or access denied'
      });
    }

    await serverStore.deleteServer(serverId, req.user.id);

    // Log action
    await auditLogger.log(
      req.user.id,
      serverId,
      'server_deleted',
      { name: server.name, host: server.host }
    );

    res.json({
      message: 'Server deleted successfully'
    });
  } catch (error) {
    console.error('[Servers] Error deleting server:', error);

    if (error.message === 'Server not found or access denied') {
      return res.status(404).json({
        error: error.message
      });
    }

    res.status(500).json({
      error: 'Failed to delete server',
      message: error.message
    });
  }
});

/**
 * @route   POST /api/servers/:id/test
 * @desc    Test SSH connection to server
 * @access  Private
 */
router.post('/:id/test', authenticateToken, async (req, res) => {
  try {
    const serverId = parseInt(req.params.id);

    if (isNaN(serverId)) {
      return res.status(400).json({
        error: 'Invalid server ID'
      });
    }

    const server = await serverStore.getServerById(serverId, req.user.id);

    if (!server) {
      return res.status(404).json({
        error: 'Server not found or access denied'
      });
    }

    // Get decrypted credentials
    const credentials = await serverStore.getServerCredentials(serverId, req.user.id);

    // Create test connection
    const connectionId = `test-${req.user.id}-${serverId}-${Date.now()}`;

    const config = {
      host: server.host,
      port: server.port,
      username: server.username,
      password: credentials
    };

    // Try to connect
    await sshManager.connect(connectionId, config);

    // Execute a simple command
    const result = await sshManager.executeCommand(connectionId, 'echo "Connection successful"');

    // Disconnect
    sshManager.disconnect(connectionId);

    // Log successful test
    await auditLogger.log(
      req.user.id,
      serverId,
      'connection_test',
      { success: true, host: server.host }
    );

    res.json({
      success: true,
      message: 'Connection test successful',
      output: result.stdout?.trim() || 'Connection successful'
    });

  } catch (error) {
    console.error('[Servers] Connection test failed:', error);

    // Log failed test
    try {
      await auditLogger.log(
        req.user.id,
        parseInt(req.params.id),
        'connection_test',
        { success: false, error: error.message }
      );
    } catch (logError) {
      console.error('[Servers] Failed to log connection test:', logError);
    }

    res.status(500).json({
      success: false,
      error: 'Connection test failed',
      message: error.message
    });
  }
});

module.exports = router;
