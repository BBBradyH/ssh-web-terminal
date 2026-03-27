const { Client } = require('ssh2');

/**
 * Metrics Collector
 * Collects system metrics from SSH servers
 */

class MetricsCollector {
  constructor() {
    this.activeCollectors = new Map(); // serverId -> interval
    this.previousNetworkStats = new Map(); // serverId -> { bytes, timestamp }
  }

  /**
   * Parse uptime output to get formatted uptime string
   */
  parseUptime(uptimeOutput) {
    try {
      // uptime output: " 14:23:45 up 10 days, 5:32, 2 users, load average: 0.00, 0.01, 0.05"
      const match = uptimeOutput.match(/up\s+(.+?),\s+\d+\s+user/);
      if (match) {
        return match[1].trim();
      }
      return 'Unknown';
    } catch (error) {
      return 'Unknown';
    }
  }

  /**
   * Execute a command via SSH and return the output
   */
  executeCommand(conn, command) {
    return new Promise((resolve, reject) => {
      conn.exec(command, (err, stream) => {
        if (err) return reject(err);

        let output = '';
        let errorOutput = '';

        stream.on('close', (code) => {
          if (code !== 0 && errorOutput) {
            reject(new Error(errorOutput));
          } else {
            resolve(output.trim());
          }
        });

        stream.on('data', (data) => {
          output += data.toString();
        });

        stream.stderr.on('data', (data) => {
          errorOutput += data.toString();
        });
      });
    });
  }

  /**
   * Collect metrics from a server
   */
  async collectMetrics(serverConfig, serverId) {
    return new Promise((resolve, reject) => {
      const conn = new Client();
      const metrics = {
        cpu: 0,
        memory: 0,
        disk: 0,
        network: 0,
        uptime: '0h',
        processes: 0,
        timestamp: Date.now()
      };

      conn.on('ready', async () => {
        try {
          // CPU Usage - try multiple methods for compatibility with different systems
          let cpuValue = 0;

          try {
            let cpuDetected = false;

            // Method 1: Try QNAP/BusyBox format (CPU: x% usr y% sys z% idle)
            const cpuCommand1 = "top -bn1 | grep -E '^CPU:' | awk '{for(i=1;i<=NF;i++) if($i==\"idle\") print $(i-1)}' | tr -d '%'";
            const cpuOutput1 = await this.executeCommand(conn, cpuCommand1);
            const idlePercent1 = parseFloat(cpuOutput1);
            if (!isNaN(idlePercent1) && idlePercent1 >= 0 && idlePercent1 <= 100) {
              cpuValue = 100 - idlePercent1;
              cpuDetected = true;
            }

            // If that didn't work, try standard Linux format
            if (!cpuDetected) {
              const cpuCommand2 = "top -bn1 | grep 'Cpu(s)' | sed 's/.*, *\\([0-9.]*\\)%* id.*/\\1/' | awk '{print 100 - $1}'";
              const cpuOutput2 = await this.executeCommand(conn, cpuCommand2);
              const cpuValue2 = parseFloat(cpuOutput2);
              if (!isNaN(cpuValue2) && cpuValue2 >= 0 && cpuValue2 <= 100) {
                cpuValue = cpuValue2;
                cpuDetected = true;
              }
            }

            // If still invalid, try mpstat
            if (!cpuDetected) {
              const cpuCommand3 = "mpstat 1 1 | awk '/Average/ {print 100 - $NF}'";
              const cpuOutput3 = await this.executeCommand(conn, cpuCommand3);
              const cpuValue3 = parseFloat(cpuOutput3);
              if (!isNaN(cpuValue3) && cpuValue3 >= 0 && cpuValue3 <= 100) {
                cpuValue = cpuValue3;
                cpuDetected = true;
              }
            }

            // Last resort: try generic top parsing
            if (!cpuDetected) {
              const cpuCommand4 = "top -bn2 -d 0.5 | grep -i 'cpu' | tail -1 | awk '{for(i=1;i<=NF;i++) if($i ~ /id/) print $(i-1)}' | tr -d '%,'";
              const cpuOutput4 = await this.executeCommand(conn, cpuCommand4);
              const idlePercent4 = parseFloat(cpuOutput4);
              if (!isNaN(idlePercent4) && idlePercent4 >= 0 && idlePercent4 <= 100) {
                cpuValue = 100 - idlePercent4;
                cpuDetected = true;
              }
            }

            // If no method worked, log it
            if (!cpuDetected) {
              console.warn(`[MetricsCollector] Could not detect CPU for server ${serverId} using any method`);
            }
          } catch (cmdError) {
            console.error(`[MetricsCollector] CPU detection error for server ${serverId}:`, cmdError.message);
            cpuValue = 0;
          }

          // Validate and cap CPU value
          if (isNaN(cpuValue) || cpuValue < 0) {
            cpuValue = 0;
          } else if (cpuValue > 100) {
            // Cap at 100% (multi-core systems should show average, not total)
            cpuValue = 100;
          }

          metrics.cpu = parseFloat(cpuValue.toFixed(2));

          // Memory Usage
          const memCommand = "free | grep Mem | awk '{print ($3/$2) * 100.0}'";
          const memOutput = await this.executeCommand(conn, memCommand);
          let memValue = parseFloat(memOutput) || 0;
          // Validate and cap memory value
          if (isNaN(memValue) || memValue < 0) {
            memValue = 0;
          } else if (memValue > 100) {
            memValue = 100;
          }
          metrics.memory = parseFloat(memValue.toFixed(2));

          // Disk Usage
          const diskCommand = "df -h / | awk 'NR==2 {print $5}' | sed 's/%//'";
          const diskOutput = await this.executeCommand(conn, diskCommand);
          let diskValue = parseFloat(diskOutput) || 0;
          // Validate and cap disk value
          if (isNaN(diskValue) || diskValue < 0) {
            diskValue = 0;
          } else if (diskValue > 100) {
            diskValue = 100;
          }
          metrics.disk = parseFloat(diskValue.toFixed(2));

          // Network Usage (calculate rate from total bytes)
          const netCommand = "cat /proc/net/dev | grep -E 'eth0|ens|enp' | head -n1 | awk '{print $2 + $10}'";
          const netOutput = await this.executeCommand(conn, netCommand);
          const currentBytes = parseFloat(netOutput) || 0;
          const currentTime = Date.now();

          // Calculate rate if we have previous data
          const previousData = this.previousNetworkStats.get(serverId);
          if (previousData) {
            const timeDiffSeconds = (currentTime - previousData.timestamp) / 1000;
            const bytesDiff = currentBytes - previousData.bytes;
            // Convert to MB/s
            metrics.network = (bytesDiff / timeDiffSeconds / 1024 / 1024);

            // Cap at reasonable value (if negative or too high, something went wrong)
            if (metrics.network < 0 || metrics.network > 10000) {
              metrics.network = 0;
            }
          } else {
            metrics.network = 0; // First sample, no rate yet
          }

          // Store current data for next calculation
          this.previousNetworkStats.set(serverId, {
            bytes: currentBytes,
            timestamp: currentTime
          });

          // Uptime
          const uptimeCommand = "uptime";
          const uptimeOutput = await this.executeCommand(conn, uptimeCommand);
          metrics.uptime = this.parseUptime(uptimeOutput);

          // Process count
          const processCommand = "ps aux | wc -l";
          const processOutput = await this.executeCommand(conn, processCommand);
          metrics.processes = parseInt(processOutput) || 0;

          conn.end();
          resolve(metrics);
        } catch (error) {
          conn.end();
          reject(error);
        }
      });

      conn.on('error', (err) => {
        reject(err);
      });

      // Connect to server
      const config = {
        host: serverConfig.host,
        port: serverConfig.port || 22,
        username: serverConfig.username
      };

      if (serverConfig.password) {
        config.password = serverConfig.password;
      } else if (serverConfig.privateKey) {
        config.privateKey = serverConfig.privateKey;
        if (serverConfig.passphrase) {
          config.passphrase = serverConfig.passphrase;
        }
      }

      conn.connect(config);
    });
  }

  /**
   * Start collecting metrics for a server at regular intervals
   */
  startCollecting(serverId, serverConfig, callback, interval = 3000) {
    // Stop any existing collector for this server
    this.stopCollecting(serverId);

    // Collect metrics immediately
    this.collectMetrics(serverConfig, serverId)
      .then(metrics => callback(null, metrics))
      .catch(error => callback(error, null));

    // Set up interval for continuous collection
    const intervalId = setInterval(async () => {
      try {
        const metrics = await this.collectMetrics(serverConfig, serverId);
        callback(null, metrics);
      } catch (error) {
        callback(error, null);
      }
    }, interval);

    this.activeCollectors.set(serverId, intervalId);
  }

  /**
   * Stop collecting metrics for a server
   */
  stopCollecting(serverId) {
    const intervalId = this.activeCollectors.get(serverId);
    if (intervalId) {
      clearInterval(intervalId);
      this.activeCollectors.delete(serverId);
      this.previousNetworkStats.delete(serverId); // Clean up network stats
    }
  }

  /**
   * Stop all metric collection
   */
  stopAll() {
    for (const [serverId, intervalId] of this.activeCollectors.entries()) {
      clearInterval(intervalId);
    }
    this.activeCollectors.clear();
    this.previousNetworkStats.clear();
  }

  /**
   * Get list of servers being monitored
   */
  getActiveServers() {
    return Array.from(this.activeCollectors.keys());
  }
}

module.exports = new MetricsCollector();
