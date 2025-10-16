#!/bin/bash
# Security Audit Script
# Scans for common security issues and sensitive data

echo "=== SSH Web Terminal Manager - Security Audit ==="
echo ""

# Colors for output
RED='\033[0;31m'
YELLOW='\033[1;33m'
GREEN='\033[0;32m'
NC='\033[0m' # No Color

# Check for sensitive files
echo "1. Checking for sensitive files..."
SENSITIVE_FILES=0

if [ -f "/var/www/ssh-web/backend/.env" ]; then
    echo -e "  ${RED}[FOUND]${NC} .env file (contains secrets)"
    SENSITIVE_FILES=$((SENSITIVE_FILES + 1))
fi

if [ -f "/var/www/ssh-web/backend/db.json" ]; then
    echo -e "  ${RED}[FOUND]${NC} db.json (contains user data)"
    SENSITIVE_FILES=$((SENSITIVE_FILES + 1))
fi

if [ -d "/var/www/ssh-web/.claude" ]; then
    echo -e "  ${YELLOW}[FOUND]${NC} .claude directory (personal settings)"
    SENSITIVE_FILES=$((SENSITIVE_FILES + 1))
fi

if [ $SENSITIVE_FILES -eq 0 ]; then
    echo -e "  ${GREEN}[OK]${NC} No sensitive files found"
fi

echo ""

# Check for hardcoded secrets
echo "2. Checking for hardcoded secrets..."
SECRET_PATTERNS=("password.*=.*['\"]" "secret.*=.*['\"]" "api[_-]?key.*=.*['\"]" "token.*=.*['\"]")
SECRETS_FOUND=0

for pattern in "${SECRET_PATTERNS[@]}"; do
    matches=$(grep -r -i -E "$pattern" /var/www/ssh-web/backend --include="*.js" --exclude-dir=node_modules | wc -l)
    if [ $matches -gt 0 ]; then
        echo -e "  ${YELLOW}[WARNING]${NC} Found $matches potential hardcoded secrets matching: $pattern"
        SECRETS_FOUND=$((SECRETS_FOUND + matches))
    fi
done

if [ $SECRETS_FOUND -eq 0 ]; then
    echo -e "  ${GREEN}[OK]${NC} No hardcoded secrets found"
fi

echo ""

# Check for console.log statements
echo "3. Checking for console.log statements..."
BACKEND_LOGS=$(find /var/www/ssh-web/backend -name "*.js" -not -path "*/node_modules/*" -type f -exec grep -l "console\.log" {} \; | wc -l)
FRONTEND_LOGS=$(find /var/www/ssh-web/frontend/src -type f \( -name "*.js" -o -name "*.jsx" \) -exec grep -l "console\.log" {} \; | wc -l)

if [ $BACKEND_LOGS -gt 0 ]; then
    echo -e "  ${YELLOW}[WARNING]${NC} Found console.log in $BACKEND_LOGS backend files"
fi

if [ $FRONTEND_LOGS -gt 0 ]; then
    echo -e "  ${YELLOW}[WARNING]${NC} Found console.log in $FRONTEND_LOGS frontend files"
fi

if [ $BACKEND_LOGS -eq 0 ] && [ $FRONTEND_LOGS -eq 0 ]; then
    echo -e "  ${GREEN}[OK]${NC} No console.log statements found"
fi

echo ""

# Check for TODO/FIXME comments
echo "4. Checking for TODO/FIXME comments..."
TODOS=$(grep -r -i "TODO\|FIXME\|HACK\|XXX" /var/www/ssh-web/backend /var/www/ssh-web/frontend/src --include="*.js" --include="*.jsx" --exclude-dir=node_modules 2>/dev/null | wc -l)

if [ $TODOS -gt 0 ]; then
    echo -e "  ${YELLOW}[INFO]${NC} Found $TODOS TODO/FIXME comments"
else
    echo -e "  ${GREEN}[OK]${NC} No TODO/FIXME comments found"
fi

echo ""

# Check .gitignore exists
echo "5. Checking for .gitignore..."
if [ -f "/var/www/ssh-web/.gitignore" ]; then
    echo -e "  ${GREEN}[OK]${NC} .gitignore exists"

    # Check if it covers important files
    if grep -q "\.env" /var/www/ssh-web/.gitignore && grep -q "db\.json" /var/www/ssh-web/.gitignore; then
        echo -e "  ${GREEN}[OK]${NC} .gitignore covers sensitive files"
    else
        echo -e "  ${YELLOW}[WARNING]${NC} .gitignore may not cover all sensitive files"
    fi
else
    echo -e "  ${RED}[MISSING]${NC} .gitignore not found"
fi

echo ""

# Check for .env.example
echo "6. Checking for .env.example..."
if [ -f "/var/www/ssh-web/backend/.env.example" ]; then
    echo -e "  ${GREEN}[OK]${NC} .env.example exists"
else
    echo -e "  ${YELLOW}[WARNING]${NC} .env.example not found"
fi

echo ""

# Check for exposed ports
echo "7. Checking configuration..."
if [ -f "/var/www/ssh-web/backend/.env" ]; then
    PORT=$(grep "^PORT=" /var/www/ssh-web/backend/.env | cut -d'=' -f2)
    echo -e "  ${YELLOW}[INFO]${NC} Backend configured on port: $PORT"
fi

echo ""

# Summary
echo "=== Audit Summary ==="
echo ""
if [ $SENSITIVE_FILES -gt 0 ]; then
    echo -e "${YELLOW}[ACTION REQUIRED]${NC} Remove $SENSITIVE_FILES sensitive file(s) before sharing"
fi

if [ $SECRETS_FOUND -gt 0 ]; then
    echo -e "${YELLOW}[ACTION REQUIRED]${NC} Review and remove hardcoded secrets"
fi

if [ $BACKEND_LOGS -gt 0 ] || [ $FRONTEND_LOGS -gt 0 ]; then
    echo -e "${YELLOW}[RECOMMENDED]${NC} Remove console.log statements for production"
fi

echo ""
echo "To clean up the project, run: ./cleanup.sh"
echo "To remove console.log statements, run: ./remove-console-logs.sh"
echo ""
