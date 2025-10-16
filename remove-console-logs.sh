#!/bin/bash
# Remove console.log statements from source code
# This keeps structural code but removes debug logging

echo "=== Removing console.log statements ==="
echo ""

# Backend files
echo "Cleaning backend files..."
find /var/www/ssh-web/backend -name "*.js" -not -path "*/node_modules/*" -type f -exec sed -i '/console\.log/d' {} \;

# Frontend files
echo "Cleaning frontend files..."
find /var/www/ssh-web/frontend/src -name "*.js" -o -name "*.jsx" -type f -exec sed -i '/console\.log/d' {} \;

echo ""
echo "Done! All console.log statements have been removed from source files."
echo "Note: This does not affect node_modules."
echo ""
echo "Files cleaned:"
echo "  - Backend: /var/www/ssh-web/backend/**/*.js"
echo "  - Frontend: /var/www/ssh-web/frontend/src/**/*.{js,jsx}"
echo ""
