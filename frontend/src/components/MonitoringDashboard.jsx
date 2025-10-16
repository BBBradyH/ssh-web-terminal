import React from 'react';
import { Cpu, Activity, HardDrive, Wifi, BarChart3 } from 'lucide-react';
import { LineChart, Line, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';

// Metric Card Component
const MetricCard = ({ title, value, icon, unit }) => {
  const getColor = (val) => {
    if (val >= 90) return '#ef4444';
    if (val >= 70) return '#f59e0b';
    return '#10b981';
  };

  return (
    <div className="bg-gray-800 rounded-lg p-4">
      <div className="flex items-center justify-between mb-2">
        <span className="text-sm text-gray-400">{title}</span>
        <div style={{ color: getColor(value) }}>
          {icon}
        </div>
      </div>
      <div className="text-3xl font-bold" style={{ color: getColor(value) }}>
        {value.toFixed(1)}{unit}
      </div>
      <div className="mt-2 w-full bg-gray-700 rounded-full h-1.5">
        <div
          className="h-1.5 rounded-full transition-all duration-300"
          style={{
            width: `${Math.min(value, 100)}%`,
            backgroundColor: getColor(value)
          }}
        />
      </div>
    </div>
  );
};

// Info Row Component
const InfoRow = ({ label, value }) => (
  <div className="flex justify-between items-center text-sm">
    <span className="text-gray-400">{label}</span>
    <span className="font-medium">{value}</span>
  </div>
);

// Health Bar Component
const HealthBar = ({ label, value }) => {
  const getColor = (val) => {
    if (val >= 90) return '#ef4444';
    if (val >= 70) return '#f59e0b';
    return '#10b981';
  };

  const getStatus = (val) => {
    if (val >= 90) return 'Critical';
    if (val >= 70) return 'Warning';
    return 'Healthy';
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <span className="text-sm font-medium">{label}</span>
        <div className="flex items-center gap-2">
          <span className="text-sm text-gray-400">{value.toFixed(1)}%</span>
          <span
            className="text-xs px-2 py-1 rounded"
            style={{
              backgroundColor: getColor(value) + '20',
              color: getColor(value)
            }}
          >
            {getStatus(value)}
          </span>
        </div>
      </div>
      <div className="w-full bg-gray-700 rounded-full h-2">
        <div
          className="h-2 rounded-full transition-all duration-300"
          style={{
            width: `${value}%`,
            backgroundColor: getColor(value)
          }}
        />
      </div>
    </div>
  );
};

// Main Monitoring Dashboard Component
const MonitoringDashboard = ({ server }) => {
  const getStatusText = (val) => {
    if (val >= 90) return 'Critical';
    if (val >= 70) return 'Warning';
    return 'Healthy';
  };

  if (!server) {
    return (
      <div className="flex items-center justify-center h-full text-gray-500">
        <div className="text-center">
          <BarChart3 className="w-16 h-16 mx-auto mb-4 opacity-50" />
          <p className="text-lg mb-2">No Server Selected</p>
          <p className="text-sm">Click on a server to view monitoring details</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold">{server.name}</h2>
          <p className="text-gray-400 text-sm mt-1">
            {server.username}@{server.host}:{server.port}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <div
              className="w-3 h-3 rounded-full"
              style={{ backgroundColor: server.status === 'connected' ? '#10b981' : '#6b7280' }}
            />
            <span className="text-sm font-medium">
              {server.status === 'connected' ? 'Connected' : 'Disconnected'}
            </span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          title="CPU Usage"
          value={server.metrics.cpu}
          icon={<Cpu className="w-6 h-6" />}
          unit="%"
        />
        <MetricCard
          title="Memory"
          value={server.metrics.memory}
          icon={<Activity className="w-6 h-6" />}
          unit="%"
        />
        <MetricCard
          title="Disk Usage"
          value={server.metrics.disk}
          icon={<HardDrive className="w-6 h-6" />}
          unit="%"
        />
        <MetricCard
          title="Network"
          value={server.metrics.network}
          icon={<Wifi className="w-6 h-6" />}
          unit=" MB/s"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-gray-800 rounded-lg p-4">
          <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
            <Cpu className="w-5 h-5" />
            CPU Usage Over Time
          </h3>
          <ResponsiveContainer width="100%" height={200}>
            <AreaChart data={server.history}>
              <defs>
                <linearGradient id="cpuGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.8}/>
                  <stop offset="95%" stopColor="#3b82f6" stopOpacity={0}/>
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
              <XAxis dataKey="time" stroke="#9ca3af" />
              <YAxis stroke="#9ca3af" />
              <Tooltip
                contentStyle={{ backgroundColor: '#1f2937', border: 'none', borderRadius: '0.5rem' }}
              />
              <Area
                type="monotone"
                dataKey="cpu"
                stroke="#3b82f6"
                fillOpacity={1}
                fill="url(#cpuGradient)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        <div className="bg-gray-800 rounded-lg p-4">
          <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
            <Activity className="w-5 h-5" />
            Memory Usage Over Time
          </h3>
          <ResponsiveContainer width="100%" height={200}>
            <AreaChart data={server.history}>
              <defs>
                <linearGradient id="memGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#10b981" stopOpacity={0.8}/>
                  <stop offset="95%" stopColor="#10b981" stopOpacity={0}/>
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
              <XAxis dataKey="time" stroke="#9ca3af" />
              <YAxis stroke="#9ca3af" />
              <Tooltip
                contentStyle={{ backgroundColor: '#1f2937', border: 'none', borderRadius: '0.5rem' }}
              />
              <Area
                type="monotone"
                dataKey="memory"
                stroke="#10b981"
                fillOpacity={1}
                fill="url(#memGradient)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        <div className="bg-gray-800 rounded-lg p-4">
          <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
            <Wifi className="w-5 h-5" />
            Network Traffic
          </h3>
          <ResponsiveContainer width="100%" height={200}>
            <LineChart data={server.history}>
              <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
              <XAxis dataKey="time" stroke="#9ca3af" />
              <YAxis stroke="#9ca3af" />
              <Tooltip
                contentStyle={{ backgroundColor: '#1f2937', border: 'none', borderRadius: '0.5rem' }}
              />
              <Line
                type="monotone"
                dataKey="network"
                stroke="#f59e0b"
                strokeWidth={2}
                dot={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>

        <div className="bg-gray-800 rounded-lg p-4">
          <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
            <BarChart3 className="w-5 h-5" />
            System Information
          </h3>
          <div className="space-y-3">
            <InfoRow label="Uptime" value={server.metrics.uptime} />
            <InfoRow label="Active Processes" value={server.metrics.processes} />
            <InfoRow label="Status" value={getStatusText(Math.max(server.metrics.cpu, server.metrics.memory, server.metrics.disk))} />
            <InfoRow label="Host" value={server.host} />
            <InfoRow label="Port" value={server.port} />
          </div>
        </div>
      </div>

      <div className="bg-gray-800 rounded-lg p-4">
        <h3 className="text-lg font-semibold mb-4">Health Status</h3>
        <div className="space-y-3">
          <HealthBar label="CPU" value={server.metrics.cpu} />
          <HealthBar label="Memory" value={server.metrics.memory} />
          <HealthBar label="Disk" value={server.metrics.disk} />
        </div>
      </div>
    </div>
  );
};

export default MonitoringDashboard;
