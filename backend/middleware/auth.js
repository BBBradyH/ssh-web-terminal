const jwt = require('jsonwebtoken');

/**
 * Authentication middleware
 * Verifies JWT token and attaches user info to request
 */
const auth = async (req, res, next) => {
  try {
	// Get token from header
	const token = req.header('Authorization')?.replace('Bearer ', '');
	
	if (!token) {
	  return res.status(401).json({
		error: 'Authentication required',
		message: 'No token provided'
	  });
	}
	
	// Verify token
	const decoded = jwt.verify(token, process.env.JWT_SECRET);
	
	// Attach user info to request
	req.user = {
	  id: decoded.id,
	  username: decoded.username
	};
	
	next();
  } catch (error) {
	if (error.name === 'JsonWebTokenError') {
	  return res.status(401).json({
		error: 'Invalid token',
		message: 'The provided token is invalid'
	  });
	}
	
	if (error.name === 'TokenExpiredError') {
	  return res.status(401).json({
		error: 'Token expired',
		message: 'Your session has expired. Please login again'
	  });
	}
	
	res.status(401).json({
	  error: 'Authentication failed',
	  message: error.message
	});
  }
};

/**
 * Optional authentication middleware
 * Attaches user info if token is present, but doesn't require it
 */
const optionalAuth = async (req, res, next) => {
  try {
	const token = req.header('Authorization')?.replace('Bearer ', '');
	
	if (token) {
	  const decoded = jwt.verify(token, process.env.JWT_SECRET);
	  req.user = {
		id: decoded.id,
		username: decoded.username
	  };
	}
	
	next();
  } catch (error) {
	// Don't fail if token is invalid, just continue without user
	next();
  }
};

/**
 * Generate JWT token
 */
const generateToken = (user) => {
  return jwt.sign(
	{
	  id: user.id,
	  username: user.username
	},
	process.env.JWT_SECRET,
	{
	  expiresIn: process.env.JWT_EXPIRE || '7d'
	}
  );
};

/**
 * Verify token without middleware
 */
const verifyToken = (token) => {
  try {
	return jwt.verify(token, process.env.JWT_SECRET);
  } catch (error) {
	return null;
  }
};

module.exports = {
  auth,
  optionalAuth,
  generateToken,
  verifyToken
};