const API_BASE_URL = import.meta.env.VITE_API_URL || 'https://skyterm.skysuite.org/api';

// API Service - Token stored in memory only (no localStorage)
// Authentication is managed entirely by SkyAuth
class ApiService {
  constructor() {
	this.token = null; // Token only stored in memory
  }

  setToken(token) {
	this.token = token;
	// No localStorage - SkyAuth is the only source of authentication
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

	  const data = await response.json();

	  if (!response.ok) {
		throw new Error(data.message || data.error || 'Request failed');
	  }

	  return data;
	} catch (error) {
	  console.error('API Error:', error);
	  throw error;
	}
  }

  // Auth endpoints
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

  async register(username, password) {
	const data = await this.request('/auth/register', {
	  method: 'POST',
	  body: JSON.stringify({ username, password })
	});
	
	if (data.token) {
	  this.setToken(data.token);
	}
	
	return data;
  }

  async getCurrentUser() {
	return this.request('/auth/me');
  }

  logout() {
	this.clearToken();
  }

  // Server endpoints
  async getServers() {
	return this.request('/servers');
  }

  async addServer(serverData) {
	return this.request('/servers', {
	  method: 'POST',
	  body: JSON.stringify(serverData)
	});
  }

  async getServer(id) {
	return this.request(`/servers/${id}`);
  }

  async updateServer(id, serverData) {
	return this.request(`/servers/${id}`, {
	  method: 'PUT',
	  body: JSON.stringify(serverData)
	});
  }

  async deleteServer(id) {
	return this.request(`/servers/${id}`, {
	  method: 'DELETE'
	});
  }

  async testServerConnection(id) {
	return this.request(`/servers/${id}/test`, {
	  method: 'POST'
	});
  }

  async getActiveConnections() {
	return this.request('/servers/connections/active');
  }
}

export default new ApiService();