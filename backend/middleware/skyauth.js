/**
 * SkyAuth Integration Middleware
 * Handles authentication via SkyAuth JWT tokens
 */

const axios = require('axios');

// SkyAuth configuration
const SKYAUTH_URL = process.env.SKYAUTH_URL || 'https://auth.skysuite.org';

/**
 * Verify JWT token with SkyAuth service
 * @param {string} token - JWT access token
 * @returns {Promise<Object>} User object if valid
 * @throws {Error} If token is invalid
 */
async function verifyTokenWithSkyAuth(token) {
  try {
    const response = await axios.get(`${SKYAUTH_URL}/auth/verify`, {
      headers: {
        'Authorization': `Bearer ${token}`
      },
      timeout: 5000 // 5 second timeout
    });

    if (response.data && response.data.valid && response.data.user) {
      return response.data.user;
    } else {
      throw new Error('Invalid token response from SkyAuth');
    }
  } catch (error) {
    if (error.response) {
      // SkyAuth responded with error
      throw new Error(`SkyAuth verification failed: ${error.response.data?.error || error.response.statusText}`);
    } else if (error.request) {
      // No response from SkyAuth
      throw new Error('SkyAuth service unavailable');
    } else {
      // Other error
      throw new Error(`Token verification error: ${error.message}`);
    }
  }
}

/**
 * Middleware to authenticate requests using SkyAuth
 * Validates JWT token and attaches user to req.user
 */
async function authenticateToken(req, res, next) {
  try {
    // Extract token from Authorization header
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.startsWith('Bearer ')
      ? authHeader.substring(7)
      : null;

    if (!token) {
      return res.status(401).json({
        error: 'Access token required',
        message: 'Please provide a valid authorization token'
      });
    }

    // Verify token with SkyAuth
    const user = await verifyTokenWithSkyAuth(token);

    // Check app permissions - user must have access to SkyTerm
    if (user.app_permissions && user.app_permissions.skyterm === false) {
      return res.status(403).json({
        error: 'Access denied',
        message: 'You do not have permission to access SkyTerm',
        redirect: 'https://skysuite.org/access-denied?app=skyterm'
      });
    }

    // Attach user to request object
    // User object contains: { id, username, email, role, app_permissions, ... }
    req.user = user;
    req.userId = user.id; // For backward compatibility with existing code

    next();
  } catch (error) {
    console.error('[SkyAuth] Authentication error:', error.message);

    return res.status(403).json({
      error: 'Authentication failed',
      message: error.message
    });
  }
}

/**
 * Middleware to require admin role
 * Must be used after authenticateToken
 */
function requireAdmin(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      error: 'Authentication required',
      message: 'Please authenticate first'
    });
  }

  if (req.user.role !== 'admin') {
    return res.status(403).json({
      error: 'Forbidden',
      message: 'Admin access required'
    });
  }

  next();
}

/**
 * WebSocket authentication helper
 * Verifies token from socket handshake
 * @param {Object} socket - Socket.IO socket
 * @returns {Promise<Object>} User object if valid
 * @throws {Error} If authentication fails
 */
async function authenticateSocket(socket) {
  try {
    // Extract token from handshake auth or query
    const token = socket.handshake.auth?.token || socket.handshake.query?.token;

    if (!token) {
      throw new Error('No authentication token provided');
    }

    // Verify with SkyAuth
    const user = await verifyTokenWithSkyAuth(token);

    return user;
  } catch (error) {
    console.error('[SkyAuth] Socket authentication error:', error.message);
    throw new Error(`Socket authentication failed: ${error.message}`);
  }
}

module.exports = {
  authenticateToken,
  requireAdmin,
  authenticateSocket,
  verifyTokenWithSkyAuth
};
