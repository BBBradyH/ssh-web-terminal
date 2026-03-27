import { io } from 'socket.io-client';

class WebSocketService {
  constructor() {
	this.socket = null;
	this.connected = false;
	this.authenticated = false;
  }

  connect(token) {
	if (this.socket && this.connected) {
	  console.log('WebSocket already connected');
	  return this.socket;
	}

	// Connect to backend WebSocket server
	const WS_URL = import.meta.env.VITE_WS_URL || 'https://skyterm.skysuite.org';
	this.socket = io(WS_URL, {
	  transports: ['websocket'],
	  reconnection: true,
	  reconnectionDelay: 1000,
	  reconnectionAttempts: 5
	});

	// Connection established
	this.socket.on('connect', () => {
	  console.log('✅ WebSocket connected:', this.socket.id);
	  this.connected = true;
	  
	  // Authenticate immediately after connection
	  if (token) {
		this.authenticate(token);
	  }
	});

	// Disconnection
	this.socket.on('disconnect', (reason) => {
	  console.log('🔌 WebSocket disconnected:', reason);
	  this.connected = false;
	  this.authenticated = false;
	});

	// Connection error
	this.socket.on('connect_error', (error) => {
	  console.error('❌ WebSocket connection error:', error);
	});

	return this.socket;
  }

  authenticate(token) {
	if (!this.socket || !this.connected) {
	  console.error('Cannot authenticate - not connected');
	  return;
	}

	this.socket.emit('auth', { token });

	// Listen for auth response
	this.socket.once('auth:success', (data) => {
	  console.log('✅ Authenticated:', data.user);
	  this.authenticated = true;
	});

	this.socket.once('auth:error', (data) => {
	  console.error('❌ Authentication failed:', data.message);
	  this.authenticated = false;
	});
  }

  // Terminal connection
  connectTerminal(serverId, config, callbacks) {
	if (!this.authenticated) {
	  console.error('Must authenticate before connecting terminal');
	  return;
	}

	const { onOutput, onReady, onError, onClosed } = callbacks;

	// Emit connection request
	this.socket.emit('terminal:connect', { serverId, config });

	// Listen for terminal events
	this.socket.on('terminal:ready', (data) => {
	  console.log('🐚 Terminal ready:', data);
	  if (onReady) onReady(data);
	});

	this.socket.on('terminal:output', (data) => {
	  if (onOutput) onOutput(data);
	});

	this.socket.on('terminal:error', (data) => {
	  console.error('Terminal error:', data);
	  if (onError) onError(data);
	});

	this.socket.on('terminal:closed', () => {
	  console.log('Terminal closed');
	  if (onClosed) onClosed();
	});
  }

  // Send input to terminal
  sendInput(data) {
	if (this.socket && this.connected) {
	  this.socket.emit('terminal:input', data);
	}
  }

  // Resize terminal
  resizeTerminal(cols, rows) {
	if (this.socket && this.connected) {
	  this.socket.emit('terminal:resize', { cols, rows });
	}
  }

  // Disconnect terminal
  disconnectTerminal() {
	if (this.socket && this.connected) {
	  this.socket.emit('terminal:disconnect');
	}
  }

  // Execute single command
  executeCommand(serverId, config, command, callbacks) {
	if (!this.authenticated) {
	  console.error('Must authenticate before executing command');
	  return;
	}

	const { onResult, onError } = callbacks;

	this.socket.emit('command:execute', { serverId, config, command });

	this.socket.once('command:result', (data) => {
	  if (onResult) onResult(data);
	});

	this.socket.once('command:error', (data) => {
	  if (onError) onError(data);
	});
  }

  // Disconnect
  disconnect() {
	if (this.socket) {
	  this.socket.disconnect();
	  this.socket = null;
	  this.connected = false;
	  this.authenticated = false;
	}
  }

  isConnected() {
	return this.connected;
  }

  isAuthenticated() {
	return this.authenticated;
  }
}

export default new WebSocketService();