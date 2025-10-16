# SSH Web Terminal Manager - Cleanup Guide

This guide will help you clean up the project and remove any personal or sensitive information before sharing or deploying.

## Quick Start

We've created automated scripts to help you clean up the project:

```bash
# 1. Run security audit to see what needs to be cleaned
./security-audit.sh

# 2. Remove sensitive files and create documentation
./cleanup.sh

# 3. (Optional) Remove console.log statements
./remove-console-logs.sh
```

## What Gets Removed

### Sensitive Files
- **`.env`** - Contains JWT secrets and encryption keys
- **`db.json`** - Contains encrypted user data and server credentials
- **`.claude/`** - Personal AI assistant settings
- **`example/`** - Example/demo files

### Development Artifacts
- Console.log statements (optional)
- Personal configuration files

## Manual Cleanup Steps

If you prefer to clean up manually, follow these steps:

### 1. Remove Sensitive Files

```bash
# Remove personal settings
rm -rf /var/www/ssh-web/.claude

# Remove example directory
rm -rf /var/www/ssh-web/example

# Remove environment file (keep .env.example)
rm /var/www/ssh-web/backend/.env

# Remove database (contains user data)
rm /var/www/ssh-web/backend/db.json
```

### 2. Create New Secrets

Before deploying, generate new secrets for `.env`:

```bash
# Generate JWT Secret (64 bytes)
node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"

# Generate Encryption Key (32 bytes)
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# Generate Encryption IV (16 bytes)
node -e "console.log(require('crypto').randomBytes(16).toString('hex'))"
```

Create a new `.env` file from `.env.example` and use these newly generated values.

### 3. Remove Console.log Statements (Optional)

For production, you may want to remove debug logging:

```bash
# Backend
find /var/www/ssh-web/backend -name "*.js" -not -path "*/node_modules/*" -type f -exec sed -i '/console\.log/d' {} \;

# Frontend
find /var/www/ssh-web/frontend/src -name "*.js" -o -name "*.jsx" -type f -exec sed -i '/console\.log/d' {} \;
```

## Security Checklist

Before sharing or deploying your project:

- [ ] Removed `.env` file (or generated new secrets)
- [ ] Removed `db.json` file
- [ ] Removed `.claude` directory
- [ ] Removed `example` directory
- [ ] Created `.gitignore` file
- [ ] Verified no hardcoded passwords or secrets in code
- [ ] Reviewed all TODO/FIXME comments
- [ ] (Optional) Removed console.log statements
- [ ] Built frontend for production (`npm run build`)
- [ ] Configured HTTPS/SSL for production deployment
- [ ] Set up proper nginx/reverse proxy configuration
- [ ] Enabled firewall rules

## What Files Are Safe

These files are safe to share and should be in version control:

- `README.md`
- `.env.example`
- `.gitignore`
- All source code in `backend/` and `frontend/src/`
- `package.json` and `package-lock.json`
- Configuration files (without secrets)

## What Files Should NOT Be Shared

These files contain sensitive data and should NEVER be committed:

- `.env` (contains secrets)
- `db.json` (contains user data)
- `.claude/` (personal settings)
- `node_modules/` (can be regenerated)
- Any backup files or temp files

## Git Setup

If you plan to use Git, make sure you have a proper `.gitignore`:

```bash
# The cleanup script creates this automatically
cat .gitignore
```

Then initialize your repository:

```bash
git init
git add .
git commit -m "Initial commit - clean project"
git remote add origin <your-repo-url>
git push -u origin main
```

## Production Deployment

For production deployment:

1. Run cleanup scripts
2. Generate new secrets
3. Build frontend: `cd frontend && npm run build`
4. Configure nginx/Apache
5. Set up SSL certificates
6. Configure firewall
7. Use PM2 for process management
8. Set up monitoring and logging

See `README.md` for detailed deployment instructions.

## Verification

After cleanup, run the security audit again:

```bash
./security-audit.sh
```

You should see:
- ✓ No sensitive files found
- ✓ No hardcoded secrets
- ✓ .gitignore exists and covers sensitive files

## Need Help?

If you're unsure about what to remove or how to clean up, please:
1. Review the security audit output
2. Check the `README.md` for deployment instructions
3. Consult the `.gitignore` to see what's excluded

## Important Notes

⚠️ **Backup First**: Before running cleanup scripts, make sure you have backups of:
- Your `.env` file (to reference the configuration)
- Your `db.json` file (if you need the user data)

⚠️ **Test After Cleanup**: After cleanup, test that:
1. The application still builds: `cd frontend && npm run build`
2. The backend still starts: `cd backend && npm start`
3. All environment variables are properly configured

⚠️ **For Production**: Always use:
- HTTPS/SSL
- Strong, unique secrets
- Regular security updates
- Proper firewall configuration
- Rate limiting (already configured)
- Regular backups
