#!/bin/bash

# SSH Terminal Manager - Authentication Test Script
# Make sure your server is running on port 7842

API_URL="http://localhost:7842/api/auth"

echo "=================================="
echo "SSH Terminal Manager - Auth Tests"
echo "=================================="
echo ""

# Test 1: Login with default admin user
echo "📝 Test 1: Login with default admin user"
echo "Username: admin, Password: admin123"
echo ""

LOGIN_RESPONSE=$(curl -s -X POST "$API_URL/login" \
  -H "Content-Type: application/json" \
  -d '{
	"username": "admin",
	"password": "admin123"
  }')

echo "$LOGIN_RESPONSE" | jq .

# Extract token for next tests
TOKEN=$(echo "$LOGIN_RESPONSE" | jq -r '.token')

if [ "$TOKEN" != "null" ] && [ -n "$TOKEN" ]; then
  echo "✅ Login successful! Token received."
else
  echo "❌ Login failed!"
  exit 1
fi

echo ""
echo "=================================="
echo ""

# Test 2: Get current user info
echo "📝 Test 2: Get current user with token"
echo ""

curl -s "$API_URL/me" \
  -H "Authorization: Bearer $TOKEN" | jq .

echo ""
echo "=================================="
echo ""

# Test 3: Register a new user
echo "📝 Test 3: Register a new user"
echo "Username: testuser, Password: test123"
echo ""

curl -s -X POST "$API_URL/register" \
  -H "Content-Type: application/json" \
  -d '{
	"username": "testuser",
	"password": "test123"
  }' | jq .

echo ""
echo "=================================="
echo ""

# Test 4: Login with new user
echo "📝 Test 4: Login with new user"
echo ""

NEW_USER_RESPONSE=$(curl -s -X POST "$API_URL/login" \
  -H "Content-Type: application/json" \
  -d '{
	"username": "testuser",
	"password": "test123"
  }')

echo "$NEW_USER_RESPONSE" | jq .

NEW_TOKEN=$(echo "$NEW_USER_RESPONSE" | jq -r '.token')

echo ""
echo "=================================="
echo ""

# Test 5: Get all users (admin only in future)
echo "📝 Test 5: Get all users"
echo ""

curl -s "$API_URL/users" \
  -H "Authorization: Bearer $TOKEN" | jq .

echo ""
echo "=================================="
echo ""

# Test 6: Try to access protected route without token
echo "📝 Test 6: Access protected route without token (should fail)"
echo ""

curl -s "$API_URL/me" | jq .

echo ""
echo "=================================="
echo ""

# Test 7: Try with invalid token
echo "📝 Test 7: Access with invalid token (should fail)"
echo ""

curl -s "$API_URL/me" \
  -H "Authorization: Bearer invalid-token-123" | jq .

echo ""
echo "=================================="
echo ""

echo "✅ All authentication tests completed!"
echo ""
echo "Your tokens:"
echo "Admin token: $TOKEN"
echo "Test user token: $NEW_TOKEN"
echo ""