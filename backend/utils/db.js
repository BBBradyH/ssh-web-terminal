const { Low } = require('lowdb');
const { JSONFile } = require('lowdb/node');
const fs = require('fs');
const crypto = require('crypto');

// Validate encryption keys
if (!process.env.CREDENTIALS_ENCRYPTION_KEY || !process.env.CREDENTIALS_ENCRYPTION_IV) {
  throw new Error('Missing required encryption keys (CREDENTIALS_ENCRYPTION_KEY or CREDENTIALS_ENCRYPTION_IV) in .env file');
}

const algorithm = 'aes-256-cbc';
let key, iv;

try {
  key = Buffer.from(process.env.CREDENTIALS_ENCRYPTION_KEY, 'hex');
  iv = Buffer.from(process.env.CREDENTIALS_ENCRYPTION_IV, 'hex');

  // Validate key and IV lengths
  if (key.length !== 32) {
    throw new Error('CREDENTIALS_ENCRYPTION_KEY must be 32 bytes (64 hex characters)');
  }
  if (iv.length !== 16) {
    throw new Error('CREDENTIALS_ENCRYPTION_IV must be 16 bytes (32 hex characters)');
  }
} catch (error) {
  throw new Error(`Invalid encryption keys: ${error.message}`);
}

class EncryptedJSONFile {
  constructor(filename) {
    this.filename = filename;
  }

  read() {
    try {
      const encryptedData = fs.readFileSync(this.filename);
      if (encryptedData.length === 0) {
        return null;
      }
      const decipher = crypto.createDecipheriv(algorithm, key, iv);
      let decrypted = decipher.update(encryptedData);
      decrypted = Buffer.concat([decrypted, decipher.final()]);
      return JSON.parse(decrypted.toString());
    } catch (error) {
      if (error.code === 'ENOENT') {
        return null;
      }
      throw error;
    }
  }

  write(data) {
    const cipher = crypto.createCipheriv(algorithm, key, iv);
    let encrypted = cipher.update(JSON.stringify(data));
    encrypted = Buffer.concat([encrypted, cipher.final()]);
    fs.writeFileSync(this.filename, encrypted);
  }
}

const adapter = new EncryptedJSONFile('db.json');
const db = new Low(adapter, { users: [], servers: [] });

// Initialize database with default data
(async () => {
  try {
    await db.read();
    // Ensure data structure exists
    db.data ||= { users: [], servers: [] };
    db.data.users ||= [];
    db.data.servers ||= [];
    await db.write();
  } catch (error) {
    console.error('❌ Database initialization error:', error.message);
    throw error;
  }
})();

module.exports = db;
