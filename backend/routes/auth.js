/**
 * SkyAuth Redirect Routes
 * All authentication is now handled by SkyAuth
 * This file provides redirect endpoints for backward compatibility
 */

const express = require('express');
const router = express.Router();
const { authenticateToken } = require('../middleware/skyauth');

const SKYAUTH_URL = process.env.SKYAUTH_URL || 'https://auth.skysuite.org';
const FRONTEND_URL = process.env.FRONTEND_URL || 'https://skyterm.skysuite.org';

/**
 * @route   POST /api/auth/register
 * @desc    Redirect to SkyAuth registration
 * @access  Public
 */
router.post('/register', (req, res) => {
  res.status(308).json({
    error: 'Registration moved',
    message: 'User registration is now handled by SkyAuth',
    redirectUrl: `${SKYAUTH_URL}/auth/register`,
    documentation: 'https://docs.skysuite.org/skyauth'
  });
});

/**
 * @route   POST /api/auth/login
 * @desc    Redirect to SkyAuth login
 * @access  Public
 */
router.post('/login', (req, res) => {
  res.status(308).json({
    error: 'Login moved',
    message: 'User login is now handled by SkyAuth',
    redirectUrl: `${SKYAUTH_URL}/auth/login`,
    documentation: 'https://docs.skysuite.org/skyauth'
  });
});

/**
 * @route   GET /api/auth/me
 * @desc    Get current authenticated user from SkyAuth
 * @access  Private (requires SkyAuth token)
 */
router.get('/me', authenticateToken, (req, res) => {
  // User is already attached by authenticateToken middleware
  res.json({
    user: {
      id: req.user.id,
      username: req.user.username,
      email: req.user.email,
      role: req.user.role,
      fullName: req.user.fullName || req.user.full_name
    }
  });
});

/**
 * @route   GET /api/auth/verify
 * @desc    Verify SkyAuth token
 * @access  Private (requires SkyAuth token)
 */
router.get('/verify', authenticateToken, (req, res) => {
  res.json({
    valid: true,
    user: {
      id: req.user.id,
      username: req.user.username,
      email: req.user.email,
      role: req.user.role
    }
  });
});

/**
 * @route   GET /api/auth/logout
 * @desc    Information about logout (handled by SkyAuth)
 * @access  Public
 */
router.post('/logout', (req, res) => {
  res.json({
    message: 'Logout is handled by SkyAuth',
    instructions: 'Clear your local token and redirect to SkyAuth logout',
    logoutUrl: `${SKYAUTH_URL}/auth/logout`
  });
});

module.exports = router;
