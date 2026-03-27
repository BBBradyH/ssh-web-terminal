import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Terminal, Server, Plus, X, Play, Copy, Folder, Clock, Download, Search, Activity, Cpu, HardDrive, Wifi, BarChart3, List, RefreshCw, StopCircle, PlayCircle, RotateCw, FileText, Trash2 } from 'lucide-react';
import { LineChart, Line, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { io } from 'socket.io-client';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import '@xterm/xterm/css/xterm.css';
import TerminalView from './TerminalView';
import MonitoringDashboard from './MonitoringDashboard';
import ServiceManager from './ServiceManager';
import FileExplorer from './FileExplorer';
import FileExplorerSidebar from './FileExplorerSidebar';
import TextEditor from './TextEditor';

// API Configuration
const API_BASE_URL = import.meta.env.VITE_API_URL || 'https://skyterm.skysuite.org/api';
const WS_URL = import.meta.env.VITE_WS_URL || 'https://skyterm.skysuite.org';
const SKYAUTH_URL = import.meta.env.VITE_SKYAUTH_URL || 'https://auth.skysuite.org';

// API Service (Token stored in memory only - no localStorage)
class ApiService {
  constructor() {
	this.token = null; // Token only stored in memory
  }

  setToken(token) {
	this.token = token;
	// No localStorage - token only exists in current session
  }

  getToken() {
	return this.token;
  }

  clearToken() {
	this.token = null;
	// No localStorage to clear
  }

  async request(endpoint, options = {}) {
	const url = `${API_BASE_URL}${endpoint}`;
	const headers = {
	  'Content-Type': 'application/json',
	  ...options.headers
	};

	if (this.token) {
	  headers['Authorization'] = `Bearer ${this.token}`;
	}

	try {
	  const response = await fetch(url, {
		...options,
		headers
	  });

      const contentType = response.headers.get('content-type');
      if (contentType && contentType.indexOf('application/json') !== -1) {
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.message || data.error || 'Request failed');
        }
        return data;
      } else {
        const text = await response.text();
        if (!response.ok) {
          throw new Error(text || 'Request failed');
        }
        return text;
      }
	} catch (error) {
	  console.error('API Error:', error);
	  throw error;
	}
  }

  async login(username, password) {
	const data = await this.request('/auth/login', {
	  method: 'POST',
	  body: JSON.stringify({ username, password })
	});
	
	if (data.token) {
	  this.setToken(data.token);
	}
	
	return data;
  }

  async getServers() {
	return this.request('/servers');
  }

  async addServer(serverData) {
	return this.request('/servers', {
	  method: 'POST',
	  body: JSON.stringify(serverData)
	});
  }

  async deleteServer(id) {
	return this.request(`/servers/${id}`, {
	  method: 'DELETE'
	});
  }

  async updateServer(id, serverData) {
    return this.request(`/servers/${id}`, {
      method: 'PUT',
      body: JSON.stringify(serverData)
    });
  }

  async testServerConnection(id) {
	return this.request(`/servers/${id}/test`, {
	  method: 'POST'
	});
  }

  logout() {
	this.clearToken();
  }
}

const apiService = new ApiService();

// WebSocket Service
class WebSocketService {
  constructor() {
    this.globalSocket = null;
    this.authenticated = false;
    this.terminalCallbacks = new Map(); // Maps terminalId to { onOutput, onReady, onError, onClosed }
    this.monitoringCallbacks = new Map(); // Maps serverId to callback function
    this.connectingPromise = null; // Track ongoing connection attempts
  }

  connect(token) {
    // If already connected and authenticated, return immediately
    if (this.globalSocket && this.globalSocket.connected && this.authenticated) {
      return Promise.resolve(this.globalSocket);
    }

    // If connecting, wait for existing connection
    if (this.connectingPromise) {
      return this.connectingPromise;
    }

    this.connectingPromise = new Promise((resolve, reject) => {
      // If socket exists but not connected, disconnect it first
      if (this.globalSocket) {
        this.globalSocket.disconnect();
        this.globalSocket = null;
      }

      this.globalSocket = io(WS_URL, {
        transports: ['polling', 'websocket'],
        withCredentials: true,
        path: '/socket.io/'
      });


      // Add detailed debugging
      this.globalSocket.io.on('error', (error) => {
        console.error('Socket.IO Manager error:', error);
      });

      this.globalSocket.io.on('reconnect_attempt', () => {
      });

      this.globalSocket.io.on('reconnect_failed', () => {
        console.error('Reconnection failed');
      });

      this.globalSocket.io.on('open', () => {
      });

      this.globalSocket.io.on('close', (reason) => {
      });

      this.globalSocket.io.on('packet', (packet) => {
      });

      this.globalSocket.io.on('ping', () => {
      });

      this.globalSocket.io.on('pong', () => {
      });

      const connectTimeout = setTimeout(() => {
        console.error('Connection timeout - cleaning up');
        if (this.globalSocket) {
          this.globalSocket.disconnect();
          this.globalSocket = null;
        }
        this.connectingPromise = null;
        reject(new Error('WebSocket connection timeout'));
      }, 10000);

      let isResolved = false;

      this.globalSocket.on('connect', () => {
        if (isResolved) return;  // Prevent multiple resolutions


        // Resolve immediately - the disconnect handler will catch if it drops
        clearTimeout(connectTimeout);
        isResolved = true;
        this.connectingPromise = null;
        resolve(this.globalSocket);
      });

      this.globalSocket.on('connect_error', (error) => {
        if (isResolved) return;
        clearTimeout(connectTimeout);
        this.connectingPromise = null;
        isResolved = true;
        console.error('WebSocket connection error:', error);
        reject(error);
      });

      this.globalSocket.on('disconnect', (reason, details) => {

        // If disconnected before authentication, reject the connection
        if (!isResolved && this.connectingPromise) {
          clearTimeout(connectTimeout);
          isResolved = true;
          this.connectingPromise = null;
          reject(new Error(`Socket disconnected during connection: ${reason}`));
        }

        this.authenticated = false;
        this.terminalCallbacks.clear(); // Clear all callbacks on global disconnect
        this.monitoringCallbacks.clear(); // Clear all monitoring callbacks
      });

      // Generic handlers for multiplexed terminal events
          this.globalSocket.on('terminal:ready', (payload) => {
            const { terminalId, ...data } = payload;
            const callbacks = this.terminalCallbacks.get(terminalId);
            if (callbacks && callbacks.onReady) callbacks.onReady(data);
          });
      this.globalSocket.on('terminal:output', ({ terminalId, data }) => {
        const callbacks = this.terminalCallbacks.get(terminalId);
        if (callbacks && callbacks.onOutput) callbacks.onOutput(data);
      });

      this.globalSocket.on('terminal:error', ({ terminalId, error }) => {
        console.error(`Terminal ${terminalId} error:`, error);
        const callbacks = this.terminalCallbacks.get(terminalId);
        if (callbacks && callbacks.onError) callbacks.onError(error);
        this.terminalCallbacks.delete(terminalId); // Clean up on error
      });

      this.globalSocket.on('terminal:closed', ({ terminalId }) => {
        const callbacks = this.terminalCallbacks.get(terminalId);
        if (callbacks && callbacks.onClosed) callbacks.onClosed();
        this.terminalCallbacks.delete(terminalId); // Clean up on close
      });

      // Monitoring event handlers
      this.globalSocket.on('monitoring:metrics', ({ serverId, metrics }) => {
        const callback = this.monitoringCallbacks.get(serverId);
        if (callback) callback(null, metrics);
      });

      this.globalSocket.on('monitoring:error', ({ serverId, message }) => {
        console.error(`Monitoring error for server ${serverId}:`, message);
        const callback = this.monitoringCallbacks.get(serverId);
        if (callback) callback(new Error(message), null);
      });

      this.globalSocket.on('monitoring:started', ({ serverId }) => {
      });

      this.globalSocket.on('monitoring:stopped', ({ serverId }) => {
      });
    }); // Close the Promise

    return this.connectingPromise;
  }

  authenticate(token) {
    if (!this.globalSocket || !this.globalSocket.connected) {
      console.error('Cannot authenticate - global socket not connected');
      return Promise.reject(new Error('Global socket not connected'));
    }

    // If already authenticated, return immediately
    if (this.authenticated) {
      return Promise.resolve({ id: null, username: 'authenticated' });
    }


    return new Promise((resolve, reject) => {
      this.globalSocket.emit('auth', { token });

      this.globalSocket.once('auth:success', (data) => {
        this.authenticated = true;
        resolve(data.user);
      });

      this.globalSocket.once('auth:error', (data) => {
        console.error('❌ Authentication failed:', data.message);
        this.authenticated = false;
        reject(new Error(data.message));
      });
    });
  }

  connectTerminal(terminalId, serverId, config, callbacks, terminalSize) {
    if (!this.authenticated) {
      console.error('Must authenticate before connecting terminal');
      return;
    }

    this.terminalCallbacks.set(terminalId, callbacks);

    // Send connection request with terminal size
    const connectData = {
      terminalId,
      serverId,
      config,
      cols: terminalSize?.cols || 80,
      rows: terminalSize?.rows || 24
    };

    this.globalSocket.emit('terminal:connect', connectData);
  }

  sendInput(terminalId, data) {
    if (this.globalSocket && this.globalSocket.connected) {
      this.globalSocket.emit('terminal:input', { terminalId, data });
    }
  }

  disconnectTerminal(terminalId) {
    if (this.globalSocket && this.globalSocket.connected) {
      this.globalSocket.emit('terminal:disconnect', { terminalId });
      this.terminalCallbacks.delete(terminalId);
    }
  }

  startMonitoring(serverId, callback) {
    if (!this.authenticated) {
      console.error('Must authenticate before starting monitoring');
      return;
    }

    this.monitoringCallbacks.set(serverId, callback);
    this.globalSocket.emit('monitoring:start', { serverId });
  }

  stopMonitoring(serverId) {
    if (this.globalSocket && this.globalSocket.connected) {
      this.globalSocket.emit('monitoring:stop', { serverId });
      this.monitoringCallbacks.delete(serverId);
    }
  }

  disconnect() {
    if (this.globalSocket) {
      this.globalSocket.disconnect();
      this.globalSocket = null;
      this.authenticated = false;
      this.terminalCallbacks.clear();
      this.monitoringCallbacks.clear();
      this.connectingPromise = null;
    }
  }

  // Soft disconnect - only disconnect if not currently connecting or authenticated
  softDisconnect() {
    // Don't disconnect if we're connecting OR if we're already authenticated
    if (!this.connectingPromise && !this.authenticated && this.globalSocket) {
      this.disconnect();
    } else {
    }
  }
}

const websocketService = new WebSocketService();

// Helper functions
function generateMetricHistory() {
  const history = [];
  for (let i = 20; i >= 0; i--) {
	history.push({
	  time: `${i}m`,
	  cpu: Math.random() * 100,
	  memory: Math.random() * 100,
	  network: Math.random() * 200
	});
  }
  return history;
}

// SkyAuth SSO Login Component
// No local authentication - all auth handled by SkyAuth
const Login = () => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleLogin = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      // POST to SkyAuth login endpoint
      const response = await fetch(`${SKYAUTH_URL}/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ username, password }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || data.message || 'Login failed');
      }

      if (data.accessToken) {
        // Reload page with token in URL
        window.location.href = `${window.location.origin}/?token=${encodeURIComponent(data.accessToken)}`;
      } else {
        throw new Error('No token received from authentication server');
      }
    } catch (err) {
      console.error('Login error:', err);
      setError(err.message || 'Failed to login. Please try again.');
      setLoading(false);
    }
  };

  return (
    <div className="flex items-center justify-center min-h-screen bg-gray-900">
      <div className="bg-gray-800 p-8 rounded-lg shadow-lg w-96">
        <div className="mb-6 text-center">
          <Terminal className="w-16 h-16 mx-auto text-blue-500 mb-4" />
          <h1 className="text-2xl font-bold text-white mb-2">Welcome to SkyTerm</h1>
          <p className="text-gray-400 text-sm">Sign in with your SkyAuth account</p>
        </div>

        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-300 mb-2">
              Username or Email
            </label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full px-4 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              placeholder="Enter your username"
              required
              disabled={loading}
              autoComplete="username"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-300 mb-2">
              Password
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-4 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              placeholder="Enter your password"
              required
              disabled={loading}
              autoComplete="current-password"
            />
          </div>

          {error && (
            <div className="bg-red-900/50 border border-red-700 text-red-200 px-4 py-3 rounded-lg text-sm">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-blue-600 hover:bg-blue-700 disabled:bg-blue-800 disabled:cursor-not-allowed text-white font-medium py-2 px-4 rounded-lg transition-colors flex items-center justify-center gap-2"
          >
            {loading ? (
              <>
                <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white"></div>
                <span>Signing in...</span>
              </>
            ) : (
              <span>Sign In</span>
            )}
          </button>
        </form>

        <div className="mt-6 text-center">
          <p className="text-gray-500 text-xs">
            Powered by SkySuite Authentication
          </p>
        </div>
      </div>
    </div>
  );
};

// Main SSH Terminal Manager Component
const SSHTerminalManager = () => {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [servers, setServers] = useState([]);
  const [terminals, setTerminals] = useState([]); // Stores array of terminal IDs
  const [editors, setEditors] = useState([]); // Stores array of editor IDs
  const [activeTab, setActiveTab] = useState(null); // Can be terminal ID or editor ID
  const [activeTabType, setActiveTabType] = useState(null); // 'terminal' or 'editor'
  const [activeTerminal, setActiveTerminal] = useState(null);
  const terminalDataRef = useRef(new Map()); // terminalId -> { serverId, serverName, output, terminalDomRef }
  const editorDataRef = useRef(new Map()); // editorId -> { serverId, filePath, fileName, initialContent }
  const terminalBuffersRef = useRef(new Map()); // Store output buffers by terminal ID
  const activeTerminalRef = useRef(null); // Track active terminal with ref for immediate access
  const terminalInstancesRef = useRef(new Map()); // terminalId -> { xterm, fitAddon }
  const [showAddServer, setShowAddServer] = useState(false);
  const [newServer, setNewServer] = useState({ name: '', host: '', username: '', port: 22, password: '' });
  const [showEditServer, setShowEditServer] = useState(false);
  const [editingServer, setEditingServer] = useState(null);
  const [viewMode, setViewMode] = useState('terminal'); // 'terminal' or 'monitoring'
  const [selectedMonitorServer, setSelectedMonitorServer] = useState(null);
  const [isPageVisible, setIsPageVisible] = useState(true);

  // Handle page visibility to prevent unnecessary processing when tab is not visible
  useEffect(() => {
    const handleVisibilityChange = () => {
      setIsPageVisible(!document.hidden);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  const loadServers = async () => {
	try {
	  const response = await apiService.getServers();
	  setServers(response.servers.map(s => ({
		...s,
		status: 'disconnected',
		color: '#' + Math.floor(Math.random()*16777215).toString(16),
		metrics: {
		  cpu: 0,
		  memory: 0,
		  disk: 0,
		  network: 0,
		  uptime: '0h',
		  processes: 0
		},
		history: generateMetricHistory()
	  })));
	} catch (error) {
	  console.error('Failed to load servers:', error);
	}
  };

  useEffect(() => {
    const checkAuth = async () => {
      // Check for token in URL parameters (OAuth callback from SkyAuth)
      const urlParams = new URLSearchParams(window.location.search);
      const urlToken = urlParams.get('token');

      if (urlToken) {
        // Clear the token from URL
        window.history.replaceState({}, document.title, window.location.pathname);

        // Store the token in memory only
        apiService.setToken(urlToken);

        try {
          // Connect and authenticate WebSocket
          await websocketService.connect(urlToken);
          const userData = await websocketService.authenticate(urlToken);

          setUser(userData);
          setIsAuthenticated(true);

          // Load servers
          await loadServers();
        } catch (error) {
          console.error('OAuth authentication failed:', error);
          apiService.clearToken();
          setIsAuthenticated(false);
          setUser(null);
        }
      } else {
        // No token in URL and no localStorage - redirect to SkyAuth login
        // Token only exists in memory for current session
        setIsAuthenticated(false);
      }
      setLoading(false);
    };

    // Only run once, ignore React Strict Mode double mounting
    let mounted = true;
    checkAuth().then(() => {
      if (!mounted) {
        // If component unmounted during auth, use soft disconnect to avoid breaking ongoing connections
        websocketService.softDisconnect();
      }
    });

    return () => {
      mounted = false;
      // Don't disconnect here - let the checkAuth promise handle it
    };
  }, []);

  const handleLogout = () => {
    // Clear local state
    apiService.logout();
    websocketService.disconnect();
    setIsAuthenticated(false);
    setUser(null);
    setServers([]);
    setTerminals([]);

    // Redirect to login page (clears token from memory)
    window.location.href = `${window.location.origin}/`;
  };

  const handleEditClick = (server) => {
    setEditingServer({ ...server, password: '' });
    setShowEditServer(true);
  };

  const connectToServer = async (server) => {
    try {
      // Fetch full server details including password
      const fullServerDetails = await apiService.request(`/servers/${server.id}`);
      const password = fullServerDetails.server.password;

      const config = {
        host: server.host,
        port: server.port,
        username: server.username,
        password: password
      };
      const terminalId = Date.now();
      const newTerminal = {
        id: terminalId,
        serverId: server.id,
        serverName: server.name,
        output: [`Connecting to ${server.username}@${server.host}...
`]
      };

      terminalDataRef.current.set(terminalId, newTerminal);
      setTerminals(prevTerminals => [...prevTerminals, terminalId]);
      setActiveTerminal(terminalId);
      activeTerminalRef.current = terminalId; // Update ref immediately
      setActiveTab(terminalId);
      setActiveTabType('terminal');

      // Get terminal size from the currently active xterm instance, if available, otherwise use defaults
      const activeXterm = activeTerminal ? (terminalInstancesRef.current.get(activeTerminal)?.xterm) : null;
      const terminalSize = activeXterm ? {
        cols: activeXterm.cols,
        rows: activeXterm.rows
      } : { cols: 80, rows: 24 };

      // Connect via WebSocket
      websocketService.connectTerminal(terminalId, server.id, config, {
        onOutput: (data) => {
          const { xterm } = terminalInstancesRef.current.get(terminalId) || {};
          if (xterm) {
            xterm.write(data);
          }
        },
        onReady: (data) => {
          setServers(prevServers => prevServers.map(s =>
            s.id === server.id ? { ...s, status: 'connected' } : s
          ));
          const readyMsg = `✅ Connected to ${server.name}\r\n`;
          const { xterm } = terminalInstancesRef.current.get(terminalId) || {};
          if (xterm) {
            xterm.write(readyMsg);
          }
        },
        onError: (error) => {
          console.error('Terminal error:', error);
          const errorMsg = `❌ Error: ${error.message}\r\n`;
          const { xterm } = terminalInstancesRef.current.get(terminalId) || {};
          if (xterm) {
            xterm.write(errorMsg);
          }
        },
        onClosed: () => {
          setServers(prevServers => prevServers.map(s =>
            s.id === server.id ? { ...s, status: 'disconnected' } : s
          ));
        }
      }, terminalSize);
    } catch (error) {
      console.error('Failed to get server password:', error);
      alert('Failed to get server password: ' + error.message);
    }
  };

  const closeTerminal = (terminalId) => {
    websocketService.disconnectTerminal(terminalId);

    // Dispose xterm instance
    const { xterm, fitAddon } = terminalInstancesRef.current.get(terminalId) || {};
    if (xterm) {
      xterm.dispose();
    }
    if (fitAddon) {
      fitAddon.dispose();
    }
    terminalInstancesRef.current.delete(terminalId);

    // Clean up buffer
    terminalBuffersRef.current.delete(terminalId);

    // Remove from terminalDataRef
    terminalDataRef.current.delete(terminalId);

    const remainingTerminals = terminals.filter(id => id !== terminalId);
    setTerminals(remainingTerminals);

    // Update active tab if this terminal was active
    if (activeTab === terminalId && activeTabType === 'terminal') {
      // Find another tab to activate (prefer terminals, then editors)
      if (remainingTerminals.length > 0) {
        setActiveTab(remainingTerminals[0]);
        setActiveTabType('terminal');
        setActiveTerminal(remainingTerminals[0]);
        activeTerminalRef.current = remainingTerminals[0];
      } else if (editors.length > 0) {
        setActiveTab(editors[0]);
        setActiveTabType('editor');
        setActiveTerminal(null);
        activeTerminalRef.current = null;
      } else {
        setActiveTab(null);
        setActiveTabType(null);
        setActiveTerminal(null);
        activeTerminalRef.current = null;
      }
    }
  };

  const handleOpenFile = (filePath, fileName) => {

    // Get the server ID from the active terminal
    const terminal = terminalDataRef.current.get(activeTerminal);
    if (!terminal) {
      console.error('[handleOpenFile] No active terminal to determine server');
      return;
    }

    const serverId = terminal.serverId;
    const editorId = Date.now();


    // Request file contents from server
    websocketService.globalSocket.emit('files:read', {
      serverId,
      path: filePath
    });

    // Listen for file content response
    const handleFileContent = ({ serverId: responseServerId, path, content }) => {

      if (responseServerId === serverId && path === filePath) {

        // Create editor with file content
        const newEditor = {
          id: editorId,
          serverId,
          filePath,
          fileName,
          initialContent: content
        };

        editorDataRef.current.set(editorId, newEditor);
        setEditors(prevEditors => [...prevEditors, editorId]);
        setActiveTab(editorId);
        setActiveTabType('editor');


        // Clean up listener
        websocketService.globalSocket.off('files:content', handleFileContent);
      }
    };

    websocketService.globalSocket.on('files:content', handleFileContent);
  };

  const handleSaveFile = async (editorId, filePath, content) => {
    const editor = editorDataRef.current.get(editorId);
    if (!editor) {
      throw new Error('Editor not found');
    }

    return new Promise((resolve, reject) => {
      const handleSaved = ({ serverId, success, message }) => {
        if (serverId === editor.serverId) {
          if (success) {
            // Update initial content to mark file as saved
            editorDataRef.current.set(editorId, {
              ...editor,
              initialContent: content
            });
            resolve();
          } else {
            reject(new Error(message));
          }
          websocketService.globalSocket.off('files:saved', handleSaved);
        }
      };

      websocketService.globalSocket.on('files:saved', handleSaved);

      // Send save request
      websocketService.globalSocket.emit('files:save', {
        serverId: editor.serverId,
        path: filePath,
        content: content
      });

      // Timeout after 10 seconds
      setTimeout(() => {
        websocketService.globalSocket.off('files:saved', handleSaved);
        reject(new Error('Save timeout'));
      }, 10000);
    });
  };

  const closeEditor = (editorId) => {
    editorDataRef.current.delete(editorId);

    const remainingEditors = editors.filter(id => id !== editorId);
    setEditors(remainingEditors);

    // Update active tab if this editor was active
    if (activeTab === editorId && activeTabType === 'editor') {
      // Find another tab to activate (prefer editors, then terminals)
      if (remainingEditors.length > 0) {
        setActiveTab(remainingEditors[0]);
        setActiveTabType('editor');
      } else if (terminals.length > 0) {
        const firstTerminal = terminals[0];
        setActiveTab(firstTerminal);
        setActiveTabType('terminal');
        setActiveTerminal(firstTerminal);
        activeTerminalRef.current = firstTerminal;
      } else {
        setActiveTab(null);
        setActiveTabType(null);
      }
    }
  };

  const executeCommand = (terminalId, command) => {
    // Command execution is now handled directly via WebSocket
    // This function is kept for compatibility but may not be needed
    if (!command.trim()) return;
    websocketService.sendInput(terminalId, command + '\r');
  };

  const addServer = async () => {
    if (!newServer.name || !newServer.host || !newServer.username || !newServer.password) {
      alert('Please fill in all fields');
      return;
    }

    try {
      const response = await apiService.addServer(newServer);

      setServers([...servers, {
        ...response.server,
        status: 'disconnected',
        color: '#' + Math.floor(Math.random()*16777215).toString(16),
        metrics: {
          cpu: 0,
          memory: 0,
          disk: 0,
          network: 0,
          uptime: '0h',
          processes: 0
        },
        history: generateMetricHistory()
      }]);

      setNewServer({ name: '', host: '', username: '', port: 22, password: '' });
      setShowAddServer(false);
      alert('Server added successfully!');
    } catch (error) {
      console.error('Failed to add server:', error);
      alert('Failed to add server: ' + error.message);
    }
  };

  const updateServer = async () => {
    if (!editingServer) return;

    try {
      const serverData = { ...editingServer };
      if (serverData.password === '') {
        delete serverData.password;
      }
      delete serverData.privateKey;
      delete serverData.passphrase;

      const response = await apiService.updateServer(editingServer.id, serverData);

      const oldServer = servers.find(s => s.id === editingServer.id);
      const updatedServer = { ...oldServer, ...response.server };

      setServers(servers.map(s => s.id === editingServer.id ? updatedServer : s));

      setShowEditServer(false);
      setEditingServer(null);
      alert('Server updated successfully!');
    } catch (error) {
      console.error('Failed to update server:', error);
      alert('Failed to update server: ' + error.message);
    }
  };

  const testConnection = async (server) => {
    try {
      alert('Testing connection...');
      const response = await apiService.testServerConnection(server.id);
      alert(response.success ? 'Connection successful! ✅' : 'Connection failed ❌');
    } catch (error) {
      alert('Connection test failed: ' + error.message);
    }
  };

  const deleteServer = async (server) => {
    if (!window.confirm(`Are you sure you want to delete "${server.name}"?\n\nThis action cannot be undone.`)) {
      return;
    }

    try {
      await apiService.deleteServer(server.id);

      // Stop monitoring for this server
      websocketService.stopMonitoring(server.id);

      // Close any terminals connected to this server
      const terminalsToClose = terminals.filter(terminalId => {
        const terminal = terminalDataRef.current.get(terminalId);
        return terminal?.serverId === server.id;
      });

      terminalsToClose.forEach(terminalId => {
        closeTerminal(terminalId);
      });

      // Remove server from state
      setServers(servers.filter(s => s.id !== server.id));

      alert('Server deleted successfully!');
    } catch (error) {
      console.error('Failed to delete server:', error);
      alert('Failed to delete server: ' + error.message);
    }
  };

  // Helper function to get color based on metric value
  const getMetricColor = (value) => {
    if (value >= 90) return '#ef4444'; // red
    if (value >= 70) return '#f59e0b'; // orange
    return '#10b981'; // green
  };

  // Ref to track which servers are currently being monitored
  const monitoredServersRef = useRef(new Set());

  // Monitor servers when they're added
  useEffect(() => {
    if (!isAuthenticated) {
      // Clear monitored servers when not authenticated
      monitoredServersRef.current.clear();
      return;
    }

    // Start monitoring for new servers only
    servers.forEach(server => {
      if (!monitoredServersRef.current.has(server.id)) {
        monitoredServersRef.current.add(server.id);

        websocketService.startMonitoring(server.id, (error, metrics) => {
          if (error) {
            console.error(`Monitoring error for server ${server.id}:`, error);
            return; // Don't update state on error
          }

          // Only update if metrics are valid
          if (metrics && typeof metrics === 'object') {
            // Update server metrics and history
            setServers(prevServers => {
              // Check if server still exists before updating
              const serverExists = prevServers.some(s => s.id === server.id);
              if (!serverExists) return prevServers;

              return prevServers.map(s => {
                if (s.id === server.id) {
                  // Add new metrics to history (keep last 21 points)
                  const newHistory = [...(s.history || [])];
                  newHistory.push({
                    time: new Date().toLocaleTimeString(),
                    cpu: metrics.cpu || 0,
                    memory: metrics.memory || 0,
                    network: metrics.network || 0
                  });

                  if (newHistory.length > 21) {
                    newHistory.shift(); // Remove oldest
                  }

                  return {
                    ...s,
                    metrics: {
                      cpu: metrics.cpu || 0,
                      memory: metrics.memory || 0,
                      disk: metrics.disk || 0,
                      network: metrics.network || 0,
                      uptime: metrics.uptime || '0h',
                      processes: metrics.processes || 0
                    },
                    history: newHistory
                  };
                }
                return s;
              });
            });
          }
        });
      }
    });

    // Cleanup function - stop monitoring servers that were removed
    return () => {
      const currentServerIds = new Set(servers.map(s => s.id));
      monitoredServersRef.current.forEach(serverId => {
        if (!currentServerIds.has(serverId)) {
          websocketService.stopMonitoring(serverId);
          monitoredServersRef.current.delete(serverId);
        }
      });
    };
  }, [isAuthenticated, servers.map(s => s.id).join(',')]); // Only re-run when server IDs change

  if (loading) {
	return (
	  <div className="flex items-center justify-center min-h-screen bg-gray-900 text-white">
		<div>Loading...</div>
	  </div>
	);
  }

  if (!isAuthenticated) {
    return <Login />;
  }

  return (
    <div className="flex h-screen bg-gray-900 text-gray-100">
      {/* Sidebar */}
      <div className="w-64 bg-gray-800 border-r border-gray-700 flex flex-col">
        <div className="p-4 border-b border-gray-700">
          <div className="flex items-center justify-between mb-2">
            <h1 className="text-xl font-bold flex items-center gap-2">
              <Terminal className="w-6 h-6" />
              SSH Manager
            </h1>
          </div>
          <div className="text-xs text-gray-400 mb-3">
            Logged in as: {user?.username}
          </div>
          <div className="flex flex-col gap-2">
            <div className="flex gap-2">
              <button
                onClick={() => setViewMode('terminal')}
                className={`flex-1 px-2 py-1 rounded text-xs font-medium ${
                  viewMode === 'terminal' ? 'bg-blue-600' : 'bg-gray-700 hover:bg-gray-600'
                }`}
              >
                Terminal
              </button>
              <button
                onClick={() => setViewMode('monitoring')}
                className={`flex-1 px-2 py-1 rounded text-xs font-medium ${
                  viewMode === 'monitoring' ? 'bg-blue-600' : 'bg-gray-700 hover:bg-gray-600'
                }`}
              >
                Monitor
              </button>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setViewMode('services')}
                className={`flex-1 px-2 py-1 rounded text-xs font-medium ${
                  viewMode === 'services' ? 'bg-blue-600' : 'bg-gray-700 hover:bg-gray-600'
                }`}
              >
                Services
              </button>
              <button
                onClick={() => setViewMode('files')}
                className={`flex-1 px-2 py-1 rounded text-xs font-medium ${
                  viewMode === 'files' ? 'bg-blue-600' : 'bg-gray-700 hover:bg-gray-600'
                }`}
              >
                Files
              </button>
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          <div className="flex justify-between items-center mb-3">
            <h2 className="text-sm font-semibold text-gray-400 uppercase">Servers</h2>
            <button
              onClick={() => setShowAddServer(true)}
              className="p-1 hover:bg-gray-700 rounded"
              title="Add Server"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-2">
            {servers.map(server => (
              <div
                key={server.id}
                className={`p-3 bg-gray-700 rounded-lg hover:bg-gray-600 transition-colors ${
                  (viewMode === 'monitoring' || viewMode === 'services' || viewMode === 'files') && selectedMonitorServer === server.id ? 'ring-2 ring-blue-500' : ''
                }`}
                onClick={() => {
                  if (viewMode === 'monitoring' || viewMode === 'services' || viewMode === 'files') {
                    setSelectedMonitorServer(server.id);
                  }
                }}
              >
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <div
                      className="w-2 h-2 rounded-full"
                      style={{ backgroundColor: server.status === 'connected' ? '#10b981' : '#6b7280' }}
                    />
                    <span className="font-medium text-sm">{server.name}</span>
                  </div>
                  <Server className="w-4 h-4 text-gray-400" />
                </div>
                <div className="text-xs text-gray-400 mb-2">
                  {server.username}@{server.host}:{server.port}
                </div>

                {/* Resource metrics display */}
                <div className="grid grid-cols-3 gap-1 text-xs mb-2">
                  <div className="flex items-center gap-1">
                    <Cpu className="w-3 h-3" style={{ color: getMetricColor(server.metrics?.cpu || 0) }} />
                    <span>{(server.metrics?.cpu || 0).toFixed(0)}%</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <Activity className="w-3 h-3" style={{ color: getMetricColor(server.metrics?.memory || 0) }} />
                    <span>{(server.metrics?.memory || 0).toFixed(0)}%</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <HardDrive className="w-3 h-3" style={{ color: getMetricColor(server.metrics?.disk || 0) }} />
                    <span>{(server.metrics?.disk || 0).toFixed(0)}%</span>
                  </div>
                </div>

                {viewMode === 'terminal' && (
                  <div className="flex gap-1">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        connectToServer(server);
                      }}
                      className="flex-1 px-2 py-1 bg-blue-600 hover:bg-blue-700 rounded text-xs"
                    >
                      Connect
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        testConnection(server);
                      }}
                      className="px-2 py-1 bg-gray-600 hover:bg-gray-500 rounded text-xs"
                      title="Test Connection"
                    >
                      Test
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleEditClick(server);
                      }}
                      className="px-2 py-1 bg-yellow-600 hover:bg-yellow-700 rounded text-xs"
                      title="Edit Server"
                    >
                      Edit
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteServer(server);
                      }}
                      className="px-2 py-1 bg-red-600 hover:bg-red-700 rounded text-xs"
                      title="Delete Server"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="p-4 border-t border-gray-700">
          <button
            onClick={handleLogout}
            className="w-full px-3 py-2 bg-red-600 hover:bg-red-700 rounded text-sm font-medium"
          >
            Logout
          </button>
        </div>
      </div>

      {/* Main Terminal Area */}
      <div className="flex-1 flex flex-col">
        {/* Terminal View - keep mounted but hide when not active */}
        <div className={viewMode === 'terminal' ? 'flex-1 flex flex-col min-h-0 overflow-hidden' : 'hidden'}>
          {(terminals.length > 0 || editors.length > 0) && (
            <div className="flex bg-gray-800 border-b border-gray-700 overflow-x-auto">
              {terminals.map(terminalId => {
                const terminal = terminalDataRef.current.get(terminalId);
                const server = servers.find(s => s.id === terminal?.serverId);
                const isActive = activeTab === terminalId && activeTabType === 'terminal';
                return (
                  <div
                    key={`terminal-${terminalId}`}
                    onClick={() => {
                      setActiveTab(terminalId);
                      setActiveTabType('terminal');
                      setActiveTerminal(terminalId);
                      activeTerminalRef.current = terminalId;
                    }}
                    className={`flex items-center gap-2 px-4 py-2 cursor-pointer border-r border-gray-700 ${isActive ? 'bg-gray-900' : 'hover:bg-gray-700'}`}
                    style={{
                      borderTop: isActive ? `3px solid ${server?.color}` : 'none'
                    }}
                  >
                    <Terminal className="w-3 h-3" />
                    <span className="text-sm">{terminal?.serverName}</span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        closeTerminal(terminalId);
                      }}
                      className="hover:bg-gray-600 rounded p-1"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
              {editors.map(editorId => {
                const editor = editorDataRef.current.get(editorId);
                const isActive = activeTab === editorId && activeTabType === 'editor';
                return (
                  <div
                    key={`editor-${editorId}`}
                    onClick={() => {
                      setActiveTab(editorId);
                      setActiveTabType('editor');
                    }}
                    className={`flex items-center gap-2 px-4 py-2 cursor-pointer border-r border-gray-700 ${isActive ? 'bg-gray-900' : 'hover:bg-gray-700'}`}
                    style={{
                      borderTop: isActive ? '3px solid #f59e0b' : 'none'
                    }}
                  >
                    <FileText className="w-3 h-3" />
                    <span className="text-sm">{editor?.fileName}</span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        closeEditor(editorId);
                      }}
                      className="hover:bg-gray-600 rounded p-1"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex-1 flex min-h-0 overflow-hidden">
            {/* Terminals - render all but only show active */}
            {terminals.map(terminalId => (
              <div key={`terminal-container-${terminalId}`} className={activeTab === terminalId && activeTabType === 'terminal' ? 'flex-1 flex min-h-0 overflow-hidden' : 'hidden'}>
                <div className="flex-1 flex min-h-0 overflow-hidden">
                  <TerminalView
                    terminalId={terminalId}
                    isActive={activeTab === terminalId && activeTabType === 'terminal'}
                    websocketService={websocketService}
                    terminalInstancesRef={terminalInstancesRef}
                    terminalBuffersRef={terminalBuffersRef}
                  />
                </div>

                {/* File Explorer Sidebar - only show when this terminal tab is active */}
                <div className="w-80 border-l border-gray-700 flex flex-col min-h-0 overflow-hidden">
                  <FileExplorerSidebar
                    server={servers.find(s => {
                      const terminal = terminalDataRef.current.get(terminalId);
                      return s.id === terminal?.serverId;
                    })}
                    websocketService={websocketService}
                    onOpenFile={handleOpenFile}
                  />
                </div>
              </div>
            ))}

            {/* Editors - render all but only show active */}
            {editors.map(editorId => {
              const editor = editorDataRef.current.get(editorId);
              return (
                <div key={`editor-container-${editorId}`} className={activeTab === editorId && activeTabType === 'editor' ? 'flex-1 flex min-h-0 overflow-hidden' : 'hidden'}>
                  <TextEditor
                    editorId={editorId}
                    filePath={editor?.filePath}
                    fileName={editor?.fileName}
                    initialContent={editor?.initialContent || ''}
                    onSave={handleSaveFile}
                    onClose={closeEditor}
                    isActive={activeTab === editorId && activeTabType === 'editor'}
                  />
                </div>
              );
            })}

            {/* No active tab message */}
            {!activeTab && (
              <div className="flex-1 flex items-center justify-center text-gray-500">
                <div className="text-center">
                  <Terminal className="w-16 h-16 mx-auto mb-4 opacity-50" />
                  <p className="text-lg mb-2">No Active Terminal</p>
                  <p className="text-sm">Click "Connect" on a server to start</p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Monitoring View - keep mounted but hide when not active */}
        <div className={viewMode === 'monitoring' ? 'flex-1 overflow-y-auto p-6' : 'hidden'}>
          <MonitoringDashboard
            server={servers.find(s => s.id === selectedMonitorServer)}
          />
        </div>

        {/* Services View - keep mounted but hide when not active */}
        <div className={viewMode === 'services' ? 'flex-1 flex flex-col min-h-0 overflow-hidden' : 'hidden'}>
          <ServiceManager
            server={servers.find(s => s.id === selectedMonitorServer)}
            websocketService={websocketService}
          />
        </div>

        {/* Files View - keep mounted but hide when not active */}
        <div className={viewMode === 'files' ? 'flex-1 flex flex-col min-h-0 overflow-hidden' : 'hidden'}>
          <FileExplorer
            server={servers.find(s => s.id === selectedMonitorServer)}
            websocketService={websocketService}
          />
        </div>
      </div>

      {/* Add Server Modal */}
      {showAddServer && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-gray-800 rounded-lg p-6 w-96">
            <h2 className="text-xl font-bold mb-4">Add New Server</h2>
            <div className="space-y-3">
              <input
                type="text"
                placeholder="Server Name"
                value={newServer.name}
                onChange={(e) => setNewServer({ ...newServer, name: e.target.value })}
                className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded focus:outline-none focus:border-blue-500"
              />
              <input
                type="text"
                placeholder="Host (IP or domain)"
                value={newServer.host}
                onChange={(e) => setNewServer({ ...newServer, host: e.target.value })}
                className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded focus:outline-none focus:border-blue-500"
              />
              <input
                type="text"
                placeholder="Username"
                value={newServer.username}
                onChange={(e) => setNewServer({ ...newServer, username: e.target.value })}
                className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded focus:outline-none focus:border-blue-500"
              />
              <input
                type="password"
                placeholder="Password"
                value={newServer.password}
                onChange={(e) => setNewServer({ ...newServer, password: e.target.value })}
                className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded focus:outline-none focus:border-blue-500"
              />
              <input
                type="number"
                placeholder="Port"
                value={newServer.port}
                onChange={(e) => setNewServer({ ...newServer, port: parseInt(e.target.value) })}
                className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded focus:outline-none focus:border-blue-500"
              />
            </div>
            <div className="flex gap-3 mt-6">
              <button
                onClick={addServer}
                className="flex-1 px-4 py-2 bg-blue-600 hover:bg-blue-700 rounded font-medium"
              >
                Add Server
              </button>
              <button
                onClick={() => setShowAddServer(false)}
                className="flex-1 px-4 py-2 bg-gray-700 hover:bg-gray-600 rounded font-medium"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Server Modal */}
      {showEditServer && editingServer && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-gray-800 rounded-lg p-6 w-96">
            <h2 className="text-xl font-bold mb-4">Edit Server</h2>
            <div className="space-y-3">
              <input
                type="text"
                placeholder="Server Name"
                value={editingServer.name}
                onChange={(e) => setEditingServer({ ...editingServer, name: e.target.value })}
                className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded focus:outline-none focus:border-blue-500"
              />
              <input
                type="text"
                placeholder="Host (IP or domain)"
                value={editingServer.host}
                onChange={(e) => setEditingServer({ ...editingServer, host: e.target.value })}
                className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded focus:outline-none focus:border-blue-500"
              />
              <input
                type="text"
                placeholder="Username"
                value={editingServer.username}
                onChange={(e) => setEditingServer({ ...editingServer, username: e.target.value })}
                className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded focus:outline-none focus:border-blue-500"
              />
              <input
                type="password"
                placeholder="Password (leave blank to keep unchanged)"
                value={editingServer.password || ''}
                onChange={(e) => setEditingServer({ ...editingServer, password: e.target.value })}
                className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded focus:outline-none focus:border-blue-500"
              />
              <input
                type="number"
                placeholder="Port"
                value={editingServer.port}
                onChange={(e) => setEditingServer({ ...editingServer, port: parseInt(e.target.value) })}
                className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded focus:outline-none focus:border-blue-500"
              />
            </div>
            <div className="flex gap-3 mt-6">
              <button
                onClick={updateServer}
                className="flex-1 px-4 py-2 bg-blue-600 hover:bg-blue-700 rounded font-medium"
              >
                Update Server
              </button>
              <button
                onClick={() => setShowEditServer(false)}
                className="flex-1 px-4 py-2 bg-gray-700 hover:bg-gray-600 rounded font-medium"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SSHTerminalManager;
