const express = require('express');
const router = express.Router();
const { body, validationResult } = require('express-validator');
const rateLimit = require('express-rate-limit');
const { generateToken } = require('../middleware/auth');
const userStore = require('../utils/userStore');

/**
 * @route   POST /api/auth/register
 * @desc    Register a new user
 * @access  Public
 */
router.post(
  '/register',
  [
	body('username')
	  .trim()
	  .isLength({ min: 3 })
	  .withMessage('Username must be at least 3 characters')
	  .matches(/^[a-zA-Z0-9_]+$/)
	  .withMessage('Username can only contain letters, numbers, and underscores'),
	body('password')
	  .isLength({ min: 6 })
	  .withMessage('Password must be at least 6 characters')
  ],
  async (req, res) => {
	try {
	  // Check for validation errors
	  const errors = validationResult(req);
	  if (!errors.isEmpty()) {
		return res.status(400).json({
		  error: 'Validation failed',
		  details: errors.array()
		});
	  }
	  
	  const { username, password } = req.body;
	  
	  // Create user
	  const user = await userStore.createUser(username, password);
	  
	  // Generate token
	  const token = generateToken(user);
	  
	  res.status(201).json({
		message: 'User registered successfully',
		user,
		token
	  });
	} catch (error) {
	  if (error.message === 'Username already exists') {
		return res.status(409).json({
		  error: 'Username already exists',
		  message: 'Please choose a different username'
		});
	  }
	  
	  res.status(500).json({
		error: 'Registration failed',
		message: error.message
	  });
	}
  }
);

const loginLimiter = rateLimit({
  windowMs: process.env.RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000, // 15 minutes
  max: process.env.RATE_LIMIT_MAX_REQUESTS || 5, // limit each IP to 5 requests per windowMs
  message: 'Too many login attempts from this IP, please try again after 15 minutes'
});

/**
 * @route   POST /api/auth/login
 * @desc    Login user
 * @access  Public
 */
router.post(
  '/login',
  loginLimiter,
  [
	body('username').trim().notEmpty().withMessage('Username is required'),
	body('password').notEmpty().withMessage('Password is required')
  ],
  async (req, res) => {
	try {
	  // Check for validation errors
	  const errors = validationResult(req);
	  if (!errors.isEmpty()) {
		return res.status(400).json({
		  error: 'Validation failed',
		  details: errors.array()
		});
	  }
	  
	  const { username, password } = req.body;
	  
	  // Validate credentials
	  const user = await userStore.validateUser(username, password);
	  
	  // Generate token
	  const token = generateToken(user);
	  
	  res.json({
		message: 'Login successful',
		user,
		token
	  });
	} catch (error) {
	  res.status(401).json({
		error: 'Login failed',
		message: 'Invalid username or password'
	  });
	}
  }
);

/**
 * @route   GET /api/auth/me
 * @desc    Get current user
 * @access  Private
 */
router.get('/me', require('../middleware/auth').auth, async (req, res) => {
  const user = await userStore.getUserById(req.user.id);

  if (!user) {
	return res.status(404).json({
	  error: 'User not found'
	});
  }

  res.json({
	user
  });
});

/**
 * @route   GET /api/auth/users
 * @desc    Get all users (for testing)
 * @access  Private
 */
router.get('/users', require('../middleware/auth').auth, async (req, res) => {
  const users = await userStore.getAllUsers();

  res.json({
	count: users.length,
	users
  });
});

module.exports = router;