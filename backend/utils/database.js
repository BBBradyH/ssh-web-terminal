/**
 * PostgreSQL Database Adapter for SkyTerm
 * Replaces LowDB with PostgreSQL for production use
 */

const { Pool } = require('pg');
const crypto = require('crypto');
require('dotenv').config();

// PostgreSQL connection pool
const pool = new Pool({
  host: process.env.SKYAUTH_DB_HOST || 'localhost',
  port: parseInt(process.env.SKYAUTH_DB_PORT || '5433'),
  user: process.env.SKYAUTH_DB_USER || 'email_user',
  password: process.env.SKYAUTH_DB_PASSWORD,
  database: process.env.SKYAUTH_DB_NAME || 'skysuite',
  max: 20, // Maximum number of clients in pool
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 2000,
});

// Encryption configuration
const ENCRYPTION_KEY = process.env.CREDENTIALS_ENCRYPTION_KEY;
const ENCRYPTION_IV = process.env.CREDENTIALS_ENCRYPTION_IV;

/**
 * Encrypt credentials using AES-256-CBC
 */
function encryptCredentials(plainText) {
  if (!ENCRYPTION_KEY || !ENCRYPTION_IV) {
    throw new Error('Encryption keys not configured');
  }

  const cipher = crypto.createCipheriv(
    'aes-256-cbc',
    Buffer.from(ENCRYPTION_KEY, 'hex'),
    Buffer.from(ENCRYPTION_IV, 'hex')
  );

  let encrypted = cipher.update(plainText, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  return encrypted;
}

/**
 * Decrypt credentials using AES-256-CBC
 */
function decryptCredentials(encryptedText) {
  if (!ENCRYPTION_KEY || !ENCRYPTION_IV) {
    throw new Error('Encryption keys not configured');
  }

  const decipher = crypto.createDecipheriv(
    'aes-256-cbc',
    Buffer.from(ENCRYPTION_KEY, 'hex'),
    Buffer.from(ENCRYPTION_IV, 'hex')
  );

  let decrypted = decipher.update(encryptedText, 'hex', 'utf8');
  decrypted += decipher.final('utf8');
  return decrypted;
}

/**
 * Server Store - Manages SSH server configurations
 */
class ServerStore {
  /**
   * Get all servers for a user
   */
  async getServersByUserId(userId) {
    const result = await pool.query(
      `SELECT id, name, host, port, username, auth_type, encrypted_credentials, created_at, updated_at
       FROM skyterm.ssh_servers
       WHERE skyauth_user_id = $1
       ORDER BY name ASC`,
      [userId]
    );

    return result.rows.map(server => ({
      id: server.id,
      name: server.name,
      host: server.host,
      port: server.port,
      username: server.username,
      authType: server.auth_type,
      createdAt: server.created_at,
      updatedAt: server.updated_at
    }));
  }

  /**
   * Get a specific server by ID
   */
  async getServerById(serverId, userId) {
    const result = await pool.query(
      `SELECT id, name, host, port, username, auth_type, encrypted_credentials, created_at, updated_at
       FROM skyterm.ssh_servers
       WHERE id = $1 AND skyauth_user_id = $2`,
      [serverId, userId]
    );

    if (result.rows.length === 0) {
      return null;
    }

    const server = result.rows[0];
    return {
      id: server.id,
      name: server.name,
      host: server.host,
      port: server.port,
      username: server.username,
      authType: server.auth_type,
      encryptedPassword: server.encrypted_credentials, // Keep name for backward compat
      createdAt: server.created_at,
      updatedAt: server.updated_at
    };
  }

  /**
   * Get decrypted credentials for a server
   */
  async getServerCredentials(serverId, userId) {
    const result = await pool.query(
      `SELECT encrypted_credentials
       FROM skyterm.ssh_servers
       WHERE id = $1 AND skyauth_user_id = $2`,
      [serverId, userId]
    );

    if (result.rows.length === 0) {
      throw new Error('Server not found or access denied');
    }

    return decryptCredentials(result.rows[0].encrypted_credentials);
  }

  /**
   * Create a new server
   */
  async createServer(userId, serverData) {
    const { name, host, port, username, authType, password } = serverData;

    // Encrypt credentials
    const encryptedCreds = encryptCredentials(password);

    const result = await pool.query(
      `INSERT INTO skyterm.ssh_servers
       (skyauth_user_id, name, host, port, username, auth_type, encrypted_credentials)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, name, host, port, username, auth_type, created_at, updated_at`,
      [userId, name, host, port || 22, username, authType || 'password', encryptedCreds]
    );

    const server = result.rows[0];
    return {
      id: server.id,
      name: server.name,
      host: server.host,
      port: server.port,
      username: server.username,
      authType: server.auth_type,
      createdAt: server.created_at,
      updatedAt: server.updated_at
    };
  }

  /**
   * Update a server
   */
  async updateServer(serverId, userId, updates) {
    const { name, host, port, username, authType, password } = updates;

    // Build dynamic update query
    const fields = [];
    const values = [];
    let paramCount = 1;

    if (name !== undefined) {
      fields.push(`name = $${paramCount++}`);
      values.push(name);
    }
    if (host !== undefined) {
      fields.push(`host = $${paramCount++}`);
      values.push(host);
    }
    if (port !== undefined) {
      fields.push(`port = $${paramCount++}`);
      values.push(port);
    }
    if (username !== undefined) {
      fields.push(`username = $${paramCount++}`);
      values.push(username);
    }
    if (authType !== undefined) {
      fields.push(`auth_type = $${paramCount++}`);
      values.push(authType);
    }
    if (password !== undefined) {
      const encryptedCreds = encryptCredentials(password);
      fields.push(`encrypted_credentials = $${paramCount++}`);
      values.push(encryptedCreds);
    }

    if (fields.length === 0) {
      throw new Error('No fields to update');
    }

    // Add WHERE clause parameters
    values.push(serverId, userId);

    const result = await pool.query(
      `UPDATE skyterm.ssh_servers
       SET ${fields.join(', ')}, updated_at = NOW()
       WHERE id = $${paramCount++} AND skyauth_user_id = $${paramCount}
       RETURNING id, name, host, port, username, auth_type, created_at, updated_at`,
      values
    );

    if (result.rows.length === 0) {
      throw new Error('Server not found or access denied');
    }

    const server = result.rows[0];
    return {
      id: server.id,
      name: server.name,
      host: server.host,
      port: server.port,
      username: server.username,
      authType: server.auth_type,
      createdAt: server.created_at,
      updatedAt: server.updated_at
    };
  }

  /**
   * Delete a server
   */
  async deleteServer(serverId, userId) {
    const result = await pool.query(
      `DELETE FROM skyterm.ssh_servers
       WHERE id = $1 AND skyauth_user_id = $2
       RETURNING id`,
      [serverId, userId]
    );

    if (result.rows.length === 0) {
      throw new Error('Server not found or access denied');
    }

    return true;
  }
}

/**
 * Audit Logger - Records user actions
 */
class AuditLogger {
  /**
   * Log an action
   */
  async log(userId, serverId, action, details = {}) {
    await pool.query(
      `INSERT INTO skyterm.audit_logs
       (skyauth_user_id, server_id, action, details)
       VALUES ($1, $2, $3, $4)`,
      [userId, serverId, action, JSON.stringify(details)]
    );
  }

  /**
   * Get audit logs with pagination and filtering
   */
  async getLogs(filters = {}) {
    const { userId, serverId, action, limit = 100, offset = 0 } = filters;

    const conditions = [];
    const values = [];
    let paramCount = 1;

    if (userId) {
      conditions.push(`skyauth_user_id = $${paramCount++}`);
      values.push(userId);
    }
    if (serverId) {
      conditions.push(`server_id = $${paramCount++}`);
      values.push(serverId);
    }
    if (action) {
      conditions.push(`action = $${paramCount++}`);
      values.push(action);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    values.push(limit, offset);

    const result = await pool.query(
      `SELECT id, skyauth_user_id, server_id, action, details, timestamp
       FROM skyterm.audit_logs
       ${whereClause}
       ORDER BY timestamp DESC
       LIMIT $${paramCount++} OFFSET $${paramCount}`,
      values
    );

    return result.rows;
  }
}

/**
 * Connection Logger - Tracks SSH sessions
 */
class ConnectionLogger {
  /**
   * Log connection start
   */
  async logConnection(userId, serverId, ipAddress) {
    const result = await pool.query(
      `INSERT INTO skyterm.connection_logs
       (skyauth_user_id, server_id, ip_address, status)
       VALUES ($1, $2, $3, 'active')
       RETURNING id`,
      [userId, serverId, ipAddress]
    );

    return result.rows[0].id;
  }

  /**
   * Log connection end
   */
  async logDisconnection(connectionId, status = 'disconnected') {
    await pool.query(
      `UPDATE skyterm.connection_logs
       SET disconnected_at = NOW(),
           session_duration = EXTRACT(EPOCH FROM (NOW() - connected_at)),
           status = $2
       WHERE id = $1`,
      [connectionId, status]
    );
  }

  /**
   * Get active connections
   */
  async getActiveConnections(userId = null) {
    const query = userId
      ? `SELECT * FROM skyterm.connection_logs WHERE skyauth_user_id = $1 AND status = 'active' ORDER BY connected_at DESC`
      : `SELECT * FROM skyterm.connection_logs WHERE status = 'active' ORDER BY connected_at DESC`;

    const values = userId ? [userId] : [];
    const result = await pool.query(query, values);

    return result.rows;
  }
}

/**
 * Metrics Store - Stores system monitoring data
 */
class MetricsStore {
  /**
   * Save server metrics
   */
  async saveMetrics(serverId, metrics) {
    await pool.query(
      `INSERT INTO skyterm.server_metrics
       (server_id, cpu_usage, memory_usage, memory_total, memory_used,
        disk_usage, disk_total, disk_used, network_rx, network_tx)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        serverId,
        metrics.cpu_usage,
        metrics.memory_usage,
        metrics.memory_total,
        metrics.memory_used,
        metrics.disk_usage,
        metrics.disk_total,
        metrics.disk_used,
        metrics.network_rx,
        metrics.network_tx
      ]
    );
  }

  /**
   * Get latest metrics for a server
   */
  async getLatestMetrics(serverId) {
    const result = await pool.query(
      `SELECT * FROM skyterm.server_metrics
       WHERE server_id = $1
       ORDER BY recorded_at DESC
       LIMIT 1`,
      [serverId]
    );

    return result.rows[0] || null;
  }

  /**
   * Get metrics history for a server
   */
  async getMetricsHistory(serverId, hours = 24) {
    const result = await pool.query(
      `SELECT * FROM skyterm.server_metrics
       WHERE server_id = $1
         AND recorded_at > NOW() - INTERVAL '${hours} hours'
       ORDER BY recorded_at ASC`,
      [serverId]
    );

    return result.rows;
  }
}

// Export instances
module.exports = {
  pool,
  serverStore: new ServerStore(),
  auditLogger: new AuditLogger(),
  connectionLogger: new ConnectionLogger(),
  metricsStore: new MetricsStore(),
  encryptCredentials,
  decryptCredentials
};
