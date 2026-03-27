-- SkyTerm PostgreSQL Schema Migration
-- Creates tables for SkyTerm in the existing SkySuite database

-- Create skyterm schema
CREATE SCHEMA IF NOT EXISTS skyterm;

-- Table: user_mappings
-- Maps SkyAuth users to SkyTerm (no need for separate user table)
CREATE TABLE IF NOT EXISTS skyterm.user_mappings (
  id SERIAL PRIMARY KEY,
  skyauth_user_id INTEGER NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMP DEFAULT NOW(),
  UNIQUE(skyauth_user_id)
);

-- Table: ssh_servers
-- Stores SSH server configurations for each user
CREATE TABLE IF NOT EXISTS skyterm.ssh_servers (
  id SERIAL PRIMARY KEY,
  skyauth_user_id INTEGER NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  host VARCHAR(255) NOT NULL,
  port INTEGER DEFAULT 22 NOT NULL,
  username VARCHAR(255) NOT NULL,
  auth_type VARCHAR(50) NOT NULL CHECK (auth_type IN ('password', 'key')),
  encrypted_credentials TEXT NOT NULL,  -- AES-256-CBC encrypted password or private key
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

-- Table: connection_logs
-- Tracks SSH connection sessions
CREATE TABLE IF NOT EXISTS skyterm.connection_logs (
  id SERIAL PRIMARY KEY,
  skyauth_user_id INTEGER NOT NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  server_id INTEGER REFERENCES skyterm.ssh_servers(id) ON DELETE CASCADE,
  connected_at TIMESTAMP DEFAULT NOW(),
  disconnected_at TIMESTAMP,
  ip_address INET,
  session_duration INTEGER, -- in seconds
  status VARCHAR(50) DEFAULT 'active' CHECK (status IN ('active', 'disconnected', 'failed'))
);

-- Table: audit_logs
-- Comprehensive audit trail for security and compliance
CREATE TABLE IF NOT EXISTS skyterm.audit_logs (
  id SERIAL PRIMARY KEY,
  skyauth_user_id INTEGER REFERENCES auth.users(id) ON DELETE SET NULL,
  server_id INTEGER REFERENCES skyterm.ssh_servers(id) ON DELETE CASCADE,
  action VARCHAR(100) NOT NULL, -- 'command', 'file_upload', 'file_download', 'file_delete', 'file_edit', 'connection', 'service_action'
  details JSONB,  -- Flexible storage for action-specific data
  timestamp TIMESTAMP DEFAULT NOW()
);

-- Table: server_metrics
-- Stores system metrics (CPU, memory, disk) for monitoring
CREATE TABLE IF NOT EXISTS skyterm.server_metrics (
  id SERIAL PRIMARY KEY,
  server_id INTEGER NOT NULL REFERENCES skyterm.ssh_servers(id) ON DELETE CASCADE,
  cpu_usage DECIMAL(5,2),  -- percentage (0-100)
  memory_usage DECIMAL(5,2),  -- percentage (0-100)
  memory_total BIGINT,  -- in bytes
  memory_used BIGINT,  -- in bytes
  disk_usage DECIMAL(5,2),  -- percentage (0-100)
  disk_total BIGINT,  -- in bytes
  disk_used BIGINT,  -- in bytes
  network_rx BIGINT,  -- bytes received
  network_tx BIGINT,  -- bytes transmitted
  recorded_at TIMESTAMP DEFAULT NOW()
);

-- Create indexes for better query performance
CREATE INDEX IF NOT EXISTS idx_ssh_servers_user ON skyterm.ssh_servers(skyauth_user_id);
CREATE INDEX IF NOT EXISTS idx_connection_logs_user ON skyterm.connection_logs(skyauth_user_id);
CREATE INDEX IF NOT EXISTS idx_connection_logs_server ON skyterm.connection_logs(server_id);
CREATE INDEX IF NOT EXISTS idx_connection_logs_status ON skyterm.connection_logs(status);
CREATE INDEX IF NOT EXISTS idx_audit_logs_user ON skyterm.audit_logs(skyauth_user_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_server ON skyterm.audit_logs(server_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_timestamp ON skyterm.audit_logs(timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_server_metrics_server ON skyterm.server_metrics(server_id);
CREATE INDEX IF NOT EXISTS idx_server_metrics_recorded ON skyterm.server_metrics(recorded_at DESC);

-- Create updated_at trigger function
CREATE OR REPLACE FUNCTION skyterm.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ language 'plpgsql';

-- Add trigger to ssh_servers table
CREATE TRIGGER update_ssh_servers_updated_at
  BEFORE UPDATE ON skyterm.ssh_servers
  FOR EACH ROW
  EXECUTE FUNCTION skyterm.update_updated_at_column();

-- Grant permissions (adjust as needed for your setup)
GRANT USAGE ON SCHEMA skyterm TO skydrive_user;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA skyterm TO skydrive_user;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA skyterm TO skydrive_user;

-- Comments for documentation
COMMENT ON SCHEMA skyterm IS 'SkyTerm SSH Terminal Manager - SkySuite integrated terminal service';
COMMENT ON TABLE skyterm.user_mappings IS 'Maps SkyAuth users to SkyTerm access';
COMMENT ON TABLE skyterm.ssh_servers IS 'SSH server configurations with encrypted credentials';
COMMENT ON TABLE skyterm.connection_logs IS 'SSH connection session tracking';
COMMENT ON TABLE skyterm.audit_logs IS 'Comprehensive audit trail for all user actions';
COMMENT ON TABLE skyterm.server_metrics IS 'System monitoring metrics for SSH servers';
