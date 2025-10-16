const bcrypt = require('bcryptjs');
const db = require('./db');

class UserStore {
  async createUser(username, password) {
    await db.read();
	// Check if user already exists
	if (db.data.users.find(u => u.username === username)) {
	  throw new Error('Username already exists');
	}
	
	// Validate username
	if (username.length < 3) {
	  throw new Error('Username must be at least 3 characters');
	}
	
	// Validate password
	if (password.length < 6) {
	  throw new Error('Password must be at least 6 characters');
	}
	
	// Hash password
	const hashedPassword = await bcrypt.hash(password, 10);

    const nextId = (db.data.users.reduce((max, u) => Math.max(u.id, max), 0) || 0) + 1;
	
	// Create user
	const user = {
	  id: nextId,
	  username,
	  password: hashedPassword,
	  createdAt: new Date()
	};
	
	db.data.users.push(user);
    await db.write();
	
	// Return user without password
	return this.sanitizeUser(user);
  }
  
  async validateUser(username, password) {
    await db.read();
	const user = db.data.users.find(u => u.username === username);
	
	if (!user) {
	  throw new Error('Invalid username or password');
	}
	
	const isValid = await bcrypt.compare(password, user.password);
	
	if (!isValid) {
	  throw new Error('Invalid username or password');
	}
	
	return this.sanitizeUser(user);
  }
  
  async getUserById(id) {
    await db.read();
	const user = db.data.users.find(u => u.id === id);
	return user ? this.sanitizeUser(user) : null;
  }
  
  async getUserByUsername(username) {
    await db.read();
	const user = db.data.users.find(u => u.username === username);
	return user ? this.sanitizeUser(user) : null;
  }
  
  async getAllUsers() {
    await db.read();
	return db.data.users.map(u => this.sanitizeUser(u));
  }
  
  async deleteUser(id) {
    await db.read();
	const index = db.data.users.findIndex(u => u.id === id);
	if (index !== -1) {
	  db.data.users.splice(index, 1);
      await db.write();
	  return true;
	}
	return false;
  }
  
  // Remove password from user object
  sanitizeUser(user) {
	const { password, ...userWithoutPassword } = user;
	return userWithoutPassword;
  }
  
  async getUserCount() {
    await db.read();
	return db.data.users.length;
  }
}

// Export singleton instance
module.exports = new UserStore();
