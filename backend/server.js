const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
require('dotenv').config();

// Initialize Express app
const app = express();
const server = http.createServer(app);

app.set('trust proxy', 1);

// Allowed origins for CORS
const allowedOrigins = [
  process.env.FRONTEND_URL || 'http://localhost:3000',
  'https://admin.skysuite.org',
  'http://localhost:3011' // For local admin panel development
];

// Initialize Socket.IO with CORS
const io = new Server(server, {
  cors: {
    origin: allowedOrigins,
    methods: ['GET', 'POST'],
    credentials: true
  },
  pingTimeout: 60000,
  pingInterval: 25000,
  transports: ['websocket', 'polling'],
  allowEIO3: true,  // Allow Engine.IO v3 clients
  path: '/socket.io/',
  connectTimeout: 10000,
  upgradeTimeout: 10000
});

// Middleware
app.use(helmet()); // Security headers
app.use(cors({
  origin: allowedOrigins,
  credentials: true
}));
app.use(express.json()); // Parse JSON bodies
app.use(express.urlencoded({ extended: true })); // Parse URL-encoded bodies
app.use(morgan('dev')); // Logging

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: process.uptime()
  });
});

// API Routes (we'll add these in next steps)
app.get('/api', (req, res) => {
  res.json({
    message: 'SSH Terminal Manager API',
    version: '1.0.0',
    endpoints: {
      health: '/health',
      auth: '/api/auth/*',
      servers: '/api/servers/*',
      terminal: 'WebSocket connection required'
    }
  });
});

// Auth routes
app.use('/api/auth', require('./routes/auth'));

// Server routes
app.use('/api/servers', require('./routes/servers'));

// Admin routes
app.use('/api/admin/skyterm', require('./routes/admin'));

// WebSocket connection handling
require('./websocket/terminalSocket')(io);

// Make io accessible to routes
app.set('io', io);

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    error: 'Not Found',
    message: `Cannot ${req.method} ${req.path}`
  });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error('[Error]', err);
  
  res.status(err.status || 500).json({
    error: err.message || 'Internal Server Error',
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack })
  });
});

// Start server
const PORT = process.env.PORT || 7842;
server.listen(PORT, () => {
});

// Graceful shutdown
process.on('SIGTERM', () => {
  server.close(() => {
    process.exit(0);
  });
});

process.on('SIGINT', () => {
  server.close(() => {
    process.exit(0);
  });
});

module.exports = { app, server, io };