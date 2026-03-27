#!/usr/bin/env node

/**
 * SkyTerm Data Migration Script
 * Migrates data from LowDB (db.json) to PostgreSQL
 *
 * This script:
 * 1. Backs up the existing db.json
 * 2. Reads and decrypts user and server data
 * 3. Maps local users to SkyAuth users
 * 4. Migrates SSH servers with re-encrypted credentials
 * 5. Preserves all existing data integrity
 *
 * Usage: node migrate-to-postgresql.js
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Client } = require('pg');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

// Configuration
const DB_JSON_PATH = path.join(__dirname, '../db.json');
const BACKUP_PATH = path.join(__dirname, `../db.json.backup.${Date.now()}`);

// PostgreSQL connection
const pgClient = new Client({
  host: process.env.SKYAUTH_DB_HOST || 'localhost',
  port: process.env.SKYAUTH_DB_PORT || 5433,
  user: process.env.SKYAUTH_DB_USER || 'email_user',
  password: process.env.SKYAUTH_DB_PASSWORD,
  database: process.env.SKYAUTH_DB_NAME || 'skysuite',
});

// Encryption configuration (from original ssh-web)
const ENCRYPTION_KEY = process.env.CREDENTIALS_ENCRYPTION_KEY;
const ENCRYPTION_IV = process.env.CREDENTIALS_ENCRYPTION_IV;

/**
 * Decrypt credentials using AES-256-CBC
 */
function decryptCredentials(encryptedText) {
  try {
    const decipher = crypto.createDecipheriv(
      'aes-256-cbc',
      Buffer.from(ENCRYPTION_KEY, 'hex'),
      Buffer.from(ENCRYPTION_IV, 'hex')
    );
    let decrypted = decipher.update(encryptedText, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  } catch (error) {
    console.error('Decryption failed:', error.message);
    return null;
  }
}

/**
 * Encrypt credentials using AES-256-CBC (same method for PostgreSQL)
 */
function encryptCredentials(plainText) {
  try {
    const cipher = crypto.createCipheriv(
      'aes-256-cbc',
      Buffer.from(ENCRYPTION_KEY, 'hex'),
      Buffer.from(ENCRYPTION_IV, 'hex')
    );
    let encrypted = cipher.update(plainText, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    return encrypted;
  } catch (error) {
    console.error('Encryption failed:', error.message);
    return null;
  }
}

/**
 * Load and parse db.json
 */
function loadLowDB() {
  try {
    if (!fs.existsSync(DB_JSON_PATH)) {
      console.log('⚠️  No db.json found - will create fresh database');
      return { users: [], servers: [] };
    }

    const rawData = fs.readFileSync(DB_JSON_PATH, 'utf8');
    const data = JSON.parse(rawData);

    console.log(`✅ Loaded db.json: ${data.users?.length || 0} users, ${data.servers?.length || 0} servers`);
    return data;
  } catch (error) {
    console.error('❌ Error loading db.json:', error.message);
    throw error;
  }
}

/**
 * Find or create SkyAuth user mapping
 * Returns SkyAuth user ID
 */
async function mapUserToSkyAuth(localUser) {
  try {
    // Try to find existing SkyAuth user by username or email
    const emailQuery = `
      SELECT id, username, email
      FROM auth.users
      WHERE username = $1 OR email = $1
      LIMIT 1
    `;

    const result = await pgClient.query(emailQuery, [localUser.username]);

    if (result.rows.length > 0) {
      const skyAuthUser = result.rows[0];
      console.log(`  ✅ Mapped local user "${localUser.username}" to SkyAuth user ID ${skyAuthUser.id} (${skyAuthUser.email})`);

      // Create user mapping
      await pgClient.query(
        'INSERT INTO skyterm.user_mappings (skyauth_user_id) VALUES ($1) ON CONFLICT (skyauth_user_id) DO NOTHING',
        [skyAuthUser.id]
      );

      return skyAuthUser.id;
    } else {
      console.log(`  ⚠️  No SkyAuth user found for "${localUser.username}" - user will need to be created manually`);
      return null;
    }
  } catch (error) {
    console.error(`  ❌ Error mapping user "${localUser.username}":`, error.message);
    return null;
  }
}

/**
 * Migrate SSH servers for a user
 */
async function migrateServers(localServers, localUserId, skyAuthUserId) {
  if (!skyAuthUserId) {
    console.log(`  ⏭️  Skipping servers for unmapped user`);
    return 0;
  }

  let migratedCount = 0;

  for (const server of localServers) {
    try {
      // Decrypt credentials from old format
      const decryptedCreds = decryptCredentials(server.encryptedPassword || server.encryptedKey);

      if (!decryptedCreds) {
        console.log(`    ⚠️  Failed to decrypt credentials for server "${server.name}" - skipping`);
        continue;
      }

      // Re-encrypt for PostgreSQL (same encryption method, but fresh to ensure no corruption)
      const encryptedCreds = encryptCredentials(decryptedCreds);

      // Insert into PostgreSQL
      await pgClient.query(
        `INSERT INTO skyterm.ssh_servers
         (skyauth_user_id, name, host, port, username, auth_type, encrypted_credentials, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
        [
          skyAuthUserId,
          server.name,
          server.host,
          server.port || 22,
          server.username,
          server.authType || 'password',
          encryptedCreds
        ]
      );

      migratedCount++;
      console.log(`    ✅ Migrated server: "${server.name}" (${server.host}:${server.port})`);
    } catch (error) {
      console.error(`    ❌ Error migrating server "${server.name}":`, error.message);
    }
  }

  return migratedCount;
}

/**
 * Main migration function
 */
async function migrate() {
  console.log('\n🚀 SkyTerm Data Migration to PostgreSQL\n');
  console.log('=' + '='.repeat(60));

  try {
    // 1. Validate environment variables
    if (!ENCRYPTION_KEY || !ENCRYPTION_IV) {
      throw new Error('Missing CREDENTIALS_ENCRYPTION_KEY or CREDENTIALS_ENCRYPTION_IV in .env');
    }

    console.log('\n📋 Step 1: Loading existing data...');
    const lowdbData = loadLowDB();

    // 2. Backup db.json
    if (fs.existsSync(DB_JSON_PATH)) {
      console.log('\n💾 Step 2: Creating backup...');
      fs.copyFileSync(DB_JSON_PATH, BACKUP_PATH);
      console.log(`✅ Backup created: ${BACKUP_PATH}`);
    }

    // 3. Connect to PostgreSQL
    console.log('\n🔌 Step 3: Connecting to PostgreSQL...');
    await pgClient.connect();
    console.log('✅ Connected to PostgreSQL');

    // 4. Migrate users and servers
    console.log('\n👥 Step 4: Migrating users and servers...\n');

    let totalServers = 0;
    const users = lowdbData.users || [];

    for (const localUser of users) {
      console.log(`\n📝 Processing user: ${localUser.username}`);

      // Map to SkyAuth user
      const skyAuthUserId = await mapUserToSkyAuth(localUser);

      // Migrate servers for this user
      const userServers = (lowdbData.servers || []).filter(s => s.userId === localUser.id);
      console.log(`  Found ${userServers.length} servers for this user`);

      const migratedCount = await migrateServers(userServers, localUser.id, skyAuthUserId);
      totalServers += migratedCount;
    }

    // 5. Summary
    console.log('\n' + '='.repeat(60));
    console.log('\n✅ Migration Complete!\n');
    console.log(`📊 Summary:`);
    console.log(`  - Users processed: ${users.length}`);
    console.log(`  - Servers migrated: ${totalServers}`);
    console.log(`  - Backup location: ${BACKUP_PATH}\n`);
    console.log('⚠️  Important Next Steps:');
    console.log('  1. Review migrated data in PostgreSQL');
    console.log('  2. Test SSH connections with migrated servers');
    console.log('  3. Update backend to use PostgreSQL instead of LowDB');
    console.log('  4. Keep backup file until migration is verified\n');

  } catch (error) {
    console.error('\n❌ Migration failed:', error.message);
    console.error('\nStack trace:', error.stack);
    process.exit(1);
  } finally {
    await pgClient.end();
  }
}

// Run migration
migrate();
