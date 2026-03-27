/**
 * SkyTerm Admin API Routes
 * Provides administrative endpoints for SkyAdmin panel
 * All routes require admin authentication via SkyAuth
 */

const express = require('express');
const router = express.Router();
const { authenticateToken, requireAdmin } = require('../middleware/skyauth');
const { pool, serverStore, auditLogger, connectionLogger, metricsStore } = require('../utils/database');

/**
 * @route   GET /api/admin/skyterm/users
 * @desc    Get all users with their server counts and activity
 * @access  Admin only
 */
router.get('/users', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        u.id,
        u.username,
        u.email,
        u.full_name,
        u.role,
        u.created_at,
        COUNT(DISTINCT s.id) as server_count,
        COUNT(DISTINCT c.id) FILTER (WHERE c.status = 'active') as active_connections,
        MAX(c.connected_at) as last_connection
      FROM auth.users u
      LEFT JOIN skyterm.ssh_servers s ON s.skyauth_user_id = u.id
      LEFT JOIN skyterm.connection_logs c ON c.skyauth_user_id = u.id
      GROUP BY u.id, u.username, u.email, u.full_name, u.role, u.created_at
      ORDER BY u.created_at DESC
    `);

    res.json({
      count: result.rows.length,
      users: result.rows.map(user => ({
        id: user.id,
        username: user.username,
        email: user.email,
        fullName: user.full_name,
        role: user.role,
        createdAt: user.created_at,
        serverCount: parseInt(user.server_count) || 0,
        activeConnections: parseInt(user.active_connections) || 0,
        lastConnection: user.last_connection
      }))
    });
  } catch (error) {
    console.error('[Admin] Error fetching users:', error);
    res.status(500).json({
      error: 'Failed to fetch users',
      message: error.message
    });
  }
});

/**
 * @route   GET /api/admin/skyterm/servers
 * @desc    Get all SSH servers across all users
 * @access  Admin only
 */
router.get('/servers', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        s.id,
        s.name,
        s.host,
        s.port,
        s.username,
        s.auth_type,
        s.created_at,
        s.updated_at,
        u.username as owner_username,
        u.email as owner_email,
        COUNT(c.id) FILTER (WHERE c.status = 'active') as active_connections
      FROM skyterm.ssh_servers s
      JOIN auth.users u ON u.id = s.skyauth_user_id
      LEFT JOIN skyterm.connection_logs c ON c.server_id = s.id
      GROUP BY s.id, s.name, s.host, s.port, s.username, s.auth_type, s.created_at, s.updated_at, u.username, u.email
      ORDER BY s.created_at DESC
    `);

    res.json({
      count: result.rows.length,
      servers: result.rows.map(server => ({
        id: server.id,
        name: server.name,
        host: server.host,
        port: server.port,
        username: server.username,
        authType: server.auth_type,
        createdAt: server.created_at,
        updatedAt: server.updated_at,
        owner: {
          username: server.owner_username,
          email: server.owner_email
        },
        activeConnections: parseInt(server.active_connections) || 0
      }))
    });
  } catch (error) {
    console.error('[Admin] Error fetching servers:', error);
    res.status(500).json({
      error: 'Failed to fetch servers',
      message: error.message
    });
  }
});

/**
 * @route   GET /api/admin/skyterm/audit-logs
 * @desc    Get audit logs with pagination and filtering
 * @access  Admin only
 */
router.get('/audit-logs', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const {
      userId,
      serverId,
      action,
      limit = 100,
      offset = 0
    } = req.query;

    const conditions = [];
    const values = [];
    let paramCount = 1;

    if (userId) {
      conditions.push(`a.skyauth_user_id = $${paramCount++}`);
      values.push(parseInt(userId));
    }
    if (serverId) {
      conditions.push(`a.server_id = $${paramCount++}`);
      values.push(parseInt(serverId));
    }
    if (action) {
      conditions.push(`a.action = $${paramCount++}`);
      values.push(action);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    values.push(parseInt(limit), parseInt(offset));

    const result = await pool.query(`
      SELECT
        a.id,
        a.action,
        a.details,
        a.timestamp,
        a.server_id,
        u.username,
        u.email,
        s.name as server_name,
        s.host as server_host
      FROM skyterm.audit_logs a
      LEFT JOIN auth.users u ON u.id = a.skyauth_user_id
      LEFT JOIN skyterm.ssh_servers s ON s.id = a.server_id
      ${whereClause}
      ORDER BY a.timestamp DESC
      LIMIT $${paramCount++} OFFSET $${paramCount}
    `, values);

    // Get total count
    const countResult = await pool.query(`
      SELECT COUNT(*) as total
      FROM skyterm.audit_logs a
      ${whereClause}
    `, values.slice(0, -2));

    res.json({
      count: result.rows.length,
      total: parseInt(countResult.rows[0].total),
      limit: parseInt(limit),
      offset: parseInt(offset),
      logs: result.rows.map(log => ({
        id: log.id,
        action: log.action,
        details: log.details,
        timestamp: log.timestamp,
        user: {
          username: log.username,
          email: log.email
        },
        server: log.server_id ? {
          id: log.server_id,
          name: log.server_name,
          host: log.server_host
        } : null
      }))
    });
  } catch (error) {
    console.error('[Admin] Error fetching audit logs:', error);
    res.status(500).json({
      error: 'Failed to fetch audit logs',
      message: error.message
    });
  }
});

/**
 * @route   GET /api/admin/skyterm/connections
 * @desc    Get all active and recent SSH connections
 * @access  Admin only
 */
router.get('/connections', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { status = 'active', limit = 100 } = req.query;

    const statusFilter = status === 'all' ? '' : `WHERE c.status = $1`;
    const values = status === 'all' ? [limit] : [status, limit];
    const limitParam = status === 'all' ? '$1' : '$2';

    const result = await pool.query(`
      SELECT
        c.id,
        c.connected_at,
        c.disconnected_at,
        c.ip_address,
        c.session_duration,
        c.status,
        u.username,
        u.email,
        s.name as server_name,
        s.host as server_host,
        s.port as server_port
      FROM skyterm.connection_logs c
      LEFT JOIN auth.users u ON u.id = c.skyauth_user_id
      LEFT JOIN skyterm.ssh_servers s ON s.id = c.server_id
      ${statusFilter}
      ORDER BY c.connected_at DESC
      LIMIT ${limitParam}
    `, values);

    res.json({
      count: result.rows.length,
      connections: result.rows.map(conn => ({
        id: conn.id,
        connectedAt: conn.connected_at,
        disconnectedAt: conn.disconnected_at,
        ipAddress: conn.ip_address,
        sessionDuration: conn.session_duration,
        status: conn.status,
        user: {
          username: conn.username,
          email: conn.email
        },
        server: {
          name: conn.server_name,
          host: conn.server_host,
          port: conn.server_port
        }
      }))
    });
  } catch (error) {
    console.error('[Admin] Error fetching connections:', error);
    res.status(500).json({
      error: 'Failed to fetch connections',
      message: error.message
    });
  }
});

/**
 * @route   GET /api/admin/skyterm/metrics
 * @desc    Get server metrics and statistics
 * @access  Admin only
 */
router.get('/metrics', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { serverId, hours = 24 } = req.query;

    if (serverId) {
      // Get metrics for specific server
      const metrics = await metricsStore.getMetricsHistory(parseInt(serverId), parseInt(hours));

      res.json({
        serverId: parseInt(serverId),
        hours: parseInt(hours),
        count: metrics.length,
        metrics: metrics
      });
    } else {
      // Get latest metrics for all servers
      const result = await pool.query(`
        SELECT DISTINCT ON (m.server_id)
          m.server_id,
          m.cpu_usage,
          m.memory_usage,
          m.memory_total,
          m.memory_used,
          m.disk_usage,
          m.disk_total,
          m.disk_used,
          m.network_rx,
          m.network_tx,
          m.recorded_at,
          s.name as server_name,
          s.host as server_host,
          u.username as owner_username
        FROM skyterm.server_metrics m
        JOIN skyterm.ssh_servers s ON s.id = m.server_id
        JOIN auth.users u ON u.id = s.skyauth_user_id
        ORDER BY m.server_id, m.recorded_at DESC
      `);

      res.json({
        count: result.rows.length,
        metrics: result.rows.map(m => ({
          serverId: m.server_id,
          serverName: m.server_name,
          serverHost: m.server_host,
          ownerUsername: m.owner_username,
          cpuUsage: parseFloat(m.cpu_usage),
          memoryUsage: parseFloat(m.memory_usage),
          memoryTotal: parseInt(m.memory_total),
          memoryUsed: parseInt(m.memory_used),
          diskUsage: parseFloat(m.disk_usage),
          diskTotal: parseInt(m.disk_total),
          diskUsed: parseInt(m.disk_used),
          networkRx: parseInt(m.network_rx),
          networkTx: parseInt(m.network_tx),
          recordedAt: m.recorded_at
        }))
      });
    }
  } catch (error) {
    console.error('[Admin] Error fetching metrics:', error);
    res.status(500).json({
      error: 'Failed to fetch metrics',
      message: error.message
    });
  }
});

/**
 * @route   GET /api/admin/skyterm/stats
 * @desc    Get overall system statistics
 * @access  Admin only
 */
router.get('/stats', authenticateToken, requireAdmin, async (req, res) => {
  try {
    // Get various statistics in parallel
    const [usersResult, serversResult, connectionsResult, logsResult] = await Promise.all([
      pool.query('SELECT COUNT(*) as total FROM auth.users'),
      pool.query('SELECT COUNT(*) as total FROM skyterm.ssh_servers'),
      pool.query('SELECT COUNT(*) as total FROM skyterm.connection_logs WHERE status = \'active\''),
      pool.query('SELECT COUNT(*) as total FROM skyterm.audit_logs WHERE timestamp > NOW() - INTERVAL \'24 hours\'')
    ]);

    // Get recent activity
    const activityResult = await pool.query(`
      SELECT
        DATE_TRUNC('hour', timestamp) as hour,
        COUNT(*) as events
      FROM skyterm.audit_logs
      WHERE timestamp > NOW() - INTERVAL '24 hours'
      GROUP BY hour
      ORDER BY hour DESC
      LIMIT 24
    `);

    res.json({
      stats: {
        totalUsers: parseInt(usersResult.rows[0].total),
        totalServers: parseInt(serversResult.rows[0].total),
        activeConnections: parseInt(connectionsResult.rows[0].total),
        recentEvents: parseInt(logsResult.rows[0].total)
      },
      activity: activityResult.rows.map(row => ({
        hour: row.hour,
        events: parseInt(row.events)
      }))
    });
  } catch (error) {
    console.error('[Admin] Error fetching stats:', error);
    res.status(500).json({
      error: 'Failed to fetch stats',
      message: error.message
    });
  }
});

/**
 * @route   DELETE /api/admin/skyterm/servers/:id
 * @desc    Delete any server (admin override)
 * @access  Admin only
 */
router.delete('/servers/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const serverId = parseInt(req.params.id);

    if (isNaN(serverId)) {
      return res.status(400).json({
        error: 'Invalid server ID'
      });
    }

    // Get server details before deletion
    const serverResult = await pool.query(
      'SELECT name, host FROM skyterm.ssh_servers WHERE id = $1',
      [serverId]
    );

    if (serverResult.rows.length === 0) {
      return res.status(404).json({
        error: 'Server not found'
      });
    }

    const server = serverResult.rows[0];

    // Delete the server
    await pool.query('DELETE FROM skyterm.ssh_servers WHERE id = $1', [serverId]);

    // Log admin action
    await auditLogger.log(
      req.user.id,
      serverId,
      'admin_server_deleted',
      { name: server.name, host: server.host, deletedBy: req.user.username }
    );

    res.json({
      message: 'Server deleted successfully',
      server: { name: server.name, host: server.host }
    });
  } catch (error) {
    console.error('[Admin] Error deleting server:', error);
    res.status(500).json({
      error: 'Failed to delete server',
      message: error.message
    });
  }
});

module.exports = router;
