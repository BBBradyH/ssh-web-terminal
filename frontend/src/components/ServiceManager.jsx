import React, { useState, useRef, useEffect } from 'react';
import { List, RefreshCw, Search, PlayCircle, StopCircle, RotateCw, FileText } from 'lucide-react';

const ServiceManager = ({ server, websocketService }) => {
  const [services, setServices] = useState([]);
  const [selectedService, setSelectedService] = useState(null);
  const [logs, setLogs] = useState([]);
  const [filterType, setFilterType] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [actionInProgress, setActionInProgress] = useState(false);
  const logsEndRef = useRef(null);

  // Load services for the selected server
  useEffect(() => {
    if (server && websocketService.authenticated) {
      loadServices();
    }
  }, [server]);

  // Auto-refresh services
  useEffect(() => {
    if (autoRefresh && server && !document.hidden) {
      const interval = setInterval(() => {
        // Only refresh if page is visible to prevent unnecessary processing
        if (!document.hidden) {
          loadServices();
        }
      }, 5000);

      return () => clearInterval(interval);
    }
  }, [autoRefresh, server]);

  const loadServices = async () => {
    if (!server) {
      console.log('[loadServices] No server selected');
      return;
    }

    if (!websocketService.globalSocket) {
      console.error('[loadServices] WebSocket not connected');
      return;
    }

    console.log('[loadServices] Requesting services for server:', server.id);
    // Emit request to backend to get services list
    websocketService.globalSocket.emit('services:list', { serverId: server.id });
  };

  // Listen for services list from backend
  useEffect(() => {
    if (!websocketService.globalSocket) return;

    const handleServicesList = ({ serverId, services: servicesList }) => {
      if (serverId === server?.id) {
        console.log('Received services list:', servicesList?.length, 'services');
        setServices(servicesList || []);
      }
    };

    const handleServiceLogs = ({ serverId, serviceName, logs: serviceLogs }) => {
      if (serverId === server?.id && serviceName === selectedService?.name) {
        console.log('Received logs for', serviceName, ':', serviceLogs?.length, 'lines');
        setLogs(serviceLogs || []);
      }
    };

    const handleServiceActionResult = ({ serverId, serviceName, action, success, message }) => {
      if (serverId === server?.id) {
        console.log(`Service action ${action} on ${serviceName}:`, success ? 'success' : 'failed', message);
        setActionInProgress(false);
        if (!success) {
          alert(`Failed to ${action} ${serviceName}: ${message}`);
        } else {
          console.log(`Successfully ${action}ed ${serviceName}`);
        }
      }
    };

    const handleServicesError = ({ message }) => {
      console.error('Services error:', message);
      alert('Error: ' + message);
    };

    websocketService.globalSocket.on('services:list', handleServicesList);
    websocketService.globalSocket.on('services:logs', handleServiceLogs);
    websocketService.globalSocket.on('services:action:result', handleServiceActionResult);
    websocketService.globalSocket.on('services:error', handleServicesError);

    return () => {
      websocketService.globalSocket.off('services:list', handleServicesList);
      websocketService.globalSocket.off('services:logs', handleServiceLogs);
      websocketService.globalSocket.off('services:action:result', handleServiceActionResult);
      websocketService.globalSocket.off('services:error', handleServicesError);
    };
  }, [websocketService.globalSocket, server, selectedService]);

  // Load logs for selected service
  useEffect(() => {
    if (selectedService && server && websocketService.globalSocket) {
      console.log('Requesting logs for service:', selectedService.name);
      websocketService.globalSocket.emit('services:logs', {
        serverId: server.id,
        serviceName: selectedService.name,
        serviceType: selectedService.type
      });
    }
  }, [selectedService, server, websocketService.globalSocket]);

  const filteredServices = services.filter(s => {
    let matchesType = false;

    if (filterType === 'all') {
      matchesType = true;
    } else if (filterType === 'user') {
      matchesType = s.category === 'user';
    } else {
      matchesType = s.type === filterType;
    }

    const matchesSearch = s.name.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesType && matchesSearch;
  });

  const getStatusColor = (status) => {
    if (status === 'active' || status === 'running') return '#10b981';
    if (status === 'inactive' || status === 'exited') return '#6b7280';
    return '#ef4444';
  };

  const handleServiceAction = (service, action) => {
    console.log(`Performing ${action} on service:`, service.name);

    if (!websocketService.globalSocket) {
      console.error('WebSocket not connected');
      alert('Not connected to server');
      return;
    }

    if (actionInProgress) {
      console.log('Action already in progress, ignoring');
      return;
    }

    setActionInProgress(true);

    websocketService.globalSocket.emit('services:action', {
      serverId: server.id,
      serviceName: service.name,
      serviceType: service.type,
      action
    });

    // Reload services after action with timeout fallback
    setTimeout(() => {
      setActionInProgress(false); // Fallback in case no response
      loadServices();
      // Also reload logs if this is the selected service
      if (selectedService?.name === service.name) {
        websocketService.globalSocket.emit('services:logs', {
          serverId: server.id,
          serviceName: service.name,
          serviceType: service.type
        });
      }
    }, 2000);
  };

  if (!server) {
    return (
      <div className="flex items-center justify-center h-full text-gray-500">
        <div className="text-center">
          <List className="w-16 h-16 mx-auto mb-4 opacity-50" />
          <p className="text-lg mb-2">No Server Selected</p>
          <p className="text-sm">Click on a server to view its services</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full max-h-full overflow-hidden">
      {/* Services List */}
      <div className="w-96 bg-gray-800 border-r border-gray-700 flex flex-col min-h-0">
        <div className="p-4 border-b border-gray-700">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-lg font-bold flex items-center gap-2">
              <List className="w-5 h-5" />
              Services & Containers
            </h2>
            <button
              onClick={() => setAutoRefresh(!autoRefresh)}
              className={`p-2 rounded ${autoRefresh ? 'bg-blue-600' : 'bg-gray-700'}`}
              title={autoRefresh ? 'Auto-refresh ON' : 'Auto-refresh OFF'}
            >
              <RefreshCw className={`w-4 h-4 ${autoRefresh ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="flex flex-col gap-2 mb-3">
            <div className="flex gap-2">
              <button
                onClick={() => setFilterType('all')}
                className={`flex-1 px-3 py-1 rounded text-sm ${
                  filterType === 'all' ? 'bg-blue-600' : 'bg-gray-700 hover:bg-gray-600'
                }`}
              >
                All ({services.length})
              </button>
              <button
                onClick={() => setFilterType('user')}
                className={`flex-1 px-3 py-1 rounded text-sm ${
                  filterType === 'user' ? 'bg-blue-600' : 'bg-gray-700 hover:bg-gray-600'
                }`}
              >
                User ({services.filter(s => s.category === 'user').length})
              </button>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setFilterType('system')}
                className={`flex-1 px-3 py-1 rounded text-sm ${
                  filterType === 'system' ? 'bg-blue-600' : 'bg-gray-700 hover:bg-gray-600'
                }`}
              >
                System ({services.filter(s => s.type === 'system').length})
              </button>
              <button
                onClick={() => setFilterType('docker')}
                className={`flex-1 px-3 py-1 rounded text-sm ${
                  filterType === 'docker' ? 'bg-blue-600' : 'bg-gray-700 hover:bg-gray-600'
                }`}
              >
                Docker ({services.filter(s => s.type === 'docker').length})
              </button>
            </div>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 absolute left-2 top-2 text-gray-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search services..."
              className="w-full pl-8 pr-3 py-1 bg-gray-700 border border-gray-600 rounded text-sm focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2">
          {filteredServices.map(service => (
            <div
              key={`${service.type}-${service.name}`}
              onClick={() => setSelectedService(service)}
              className={`p-3 mb-2 rounded-lg cursor-pointer transition-colors ${
                selectedService?.name === service.name && selectedService?.type === service.type
                  ? 'bg-gray-700'
                  : 'bg-gray-750 hover:bg-gray-700'
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <div
                    className="w-2 h-2 rounded-full"
                    style={{ backgroundColor: getStatusColor(service.status) }}
                  />
                  <span className="font-medium text-sm">{service.name}</span>
                </div>
                <span className={`text-xs px-2 py-0.5 rounded ${
                  service.type === 'docker' ? 'bg-blue-600' : 'bg-purple-600'
                }`}>
                  {service.type}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs text-gray-400">
                <div>
                  <div className="text-gray-500">CPU</div>
                  <div className="font-medium text-gray-300">{service.cpu ? service.cpu.toFixed(1) : '0.0'}%</div>
                </div>
                <div>
                  <div className="text-gray-500">Memory</div>
                  <div className="font-medium text-gray-300">{service.memory || 'N/A'}</div>
                </div>
                <div>
                  <div className="text-gray-500">Uptime</div>
                  <div className="font-medium text-gray-300">{service.uptime || 'N/A'}</div>
                </div>
              </div>
            </div>
          ))}
          {filteredServices.length === 0 && (
            <div className="text-center text-gray-500 py-8">
              <p>No services found</p>
            </div>
          )}
        </div>
      </div>

      {/* Service Details & Logs */}
      <div className="flex-1 flex flex-col bg-gray-900 min-h-0 overflow-hidden">
        {selectedService ? (
          <>
            <div className="p-4 bg-gray-800 border-b border-gray-700">
              <div className="flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-3 mb-2">
                    <h3 className="text-xl font-bold">{selectedService.name}</h3>
                    <span
                      className="flex items-center gap-1 text-sm px-2 py-1 rounded"
                      style={{ backgroundColor: getStatusColor(selectedService.status) + '30', color: getStatusColor(selectedService.status) }}
                    >
                      <div className="w-2 h-2 rounded-full" style={{ backgroundColor: getStatusColor(selectedService.status) }} />
                      {selectedService.status}
                    </span>
                    <span className={`text-xs px-2 py-1 rounded ${
                      selectedService.type === 'docker' ? 'bg-blue-600' : 'bg-purple-600'
                    }`}>
                      {selectedService.type === 'docker' ? 'Docker Container' : 'System Service'}
                    </span>
                  </div>
                  <div className="flex gap-4 text-sm text-gray-400">
                    <span>CPU: <span className="text-gray-200 font-medium">{selectedService.cpu ? selectedService.cpu.toFixed(1) : '0.0'}%</span></span>
                    <span>Memory: <span className="text-gray-200 font-medium">{selectedService.memory || 'N/A'}</span></span>
                    <span>Uptime: <span className="text-gray-200 font-medium">{selectedService.uptime || 'N/A'}</span></span>
                  </div>
                </div>

                <div className="flex gap-2">
                  <button
                    onClick={() => handleServiceAction(selectedService, 'start')}
                    disabled={actionInProgress}
                    className={`p-2 bg-green-600 hover:bg-green-700 rounded transition-opacity ${actionInProgress ? 'opacity-50 cursor-not-allowed' : ''}`}
                    title="Start"
                  >
                    <PlayCircle className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => handleServiceAction(selectedService, 'stop')}
                    disabled={actionInProgress}
                    className={`p-2 bg-red-600 hover:bg-red-700 rounded transition-opacity ${actionInProgress ? 'opacity-50 cursor-not-allowed' : ''}`}
                    title="Stop"
                  >
                    <StopCircle className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => handleServiceAction(selectedService, 'restart')}
                    disabled={actionInProgress}
                    className={`p-2 bg-blue-600 hover:bg-blue-700 rounded transition-opacity ${actionInProgress ? 'opacity-50 cursor-not-allowed' : ''}`}
                    title="Restart"
                  >
                    <RotateCw className={`w-4 h-4 ${actionInProgress ? 'animate-spin' : ''}`} />
                  </button>
                  <button
                    onClick={() => {
                      if (websocketService.globalSocket) {
                        websocketService.globalSocket.emit('services:logs', {
                          serverId: server.id,
                          serviceName: selectedService.name,
                          serviceType: selectedService.type
                        });
                      }
                    }}
                    className="p-2 bg-gray-700 hover:bg-gray-600 rounded"
                    title="Refresh Logs"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            <div className="flex-1 flex flex-col p-4 min-h-0 overflow-hidden">
              <div className="flex items-center justify-between mb-3">
                <h4 className="font-semibold flex items-center gap-2">
                  <FileText className="w-4 h-4" />
                  {selectedService.type === 'docker' ? 'Container Logs' : 'Systemctl Journal'}
                </h4>
                <div className="text-xs text-gray-400">
                  {logs.length} entries • Live updates {autoRefresh ? 'ON' : 'OFF'}
                </div>
              </div>

              <div className="flex-1 bg-black rounded-lg p-4 font-mono text-xs overflow-y-auto min-h-0">
                {logs.map((log, idx) => (
                  <div key={idx} className="mb-1 text-gray-300 hover:bg-gray-900">
                    {log}
                  </div>
                ))}
                {logs.length === 0 && (
                  <div className="text-gray-500 text-center py-8">
                    No logs available
                  </div>
                )}
                <div ref={logsEndRef} />
              </div>
            </div>
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center text-gray-500">
            <div className="text-center">
              <List className="w-16 h-16 mx-auto mb-4 opacity-50" />
              <p className="text-lg mb-2">No Service Selected</p>
              <p className="text-sm">Click on a service to view logs and controls</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default ServiceManager;
