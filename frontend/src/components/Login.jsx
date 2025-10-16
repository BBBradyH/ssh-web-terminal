import React, { useState } from 'react';
import apiService from '../services/apiService';

const Login = ({ onLoginSuccess }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleLogin = async (e) => {
	e.preventDefault();
	setError('');
	setLoading(true);

	try {
	  const response = await apiService.login(username, password);
	  onLoginSuccess(response.user, response.token);
	} catch (err) {
	  setError(err.message || 'Login failed');
	} finally {
	  setLoading(false);
	}
  };

  return (
	<div className="flex items-center justify-center min-h-screen bg-gray-900">
	  <div className="bg-gray-800 p-8 rounded-lg shadow-lg w-96">
		<h1 className="text-2xl font-bold text-white mb-6">SSH Terminal Manager</h1>
		
		<form onSubmit={handleLogin}>
		  <div className="mb-4">
			<label className="block text-gray-300 mb-2">Username</label>
			<input
			  type="text"
			  value={username}
			  onChange={(e) => setUsername(e.target.value)}
			  className="w-full px-4 py-2 bg-gray-700 text-white rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
			  required
			/>
		  </div>
		  
		  <div className="mb-6">
			<label className="block text-gray-300 mb-2">Password</label>
			<input
			  type="password"
			  value={password}
			  onChange={(e) => setPassword(e.target.value)}
			  className="w-full px-4 py-2 bg-gray-700 text-white rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
			  required
			/>
		  </div>
		  
		  {error && (
			<div className="mb-4 p-3 bg-red-900 text-red-200 rounded">
			  {error}
			</div>
		  )}
		  
		  <button
			type="submit"
			disabled={loading}
			className="w-full py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-600 text-white rounded font-medium"
		  >
			{loading ? 'Logging in...' : 'Login'}
		  </button>
		  
		  		</form>
	  </div>
	</div>
  );
};

export default Login;