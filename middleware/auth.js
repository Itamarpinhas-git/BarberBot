// middleware/auth.js - Updated with redirection
const jwt = require('jsonwebtoken');
const User = require('../models/user');

// Environment variables should be properly set in a .env file
const JWT_SECRET = process.env.JWT_SECRET || 'your_jwt_secret';

// Middleware to verify JWT token with redirection to access denied
const auth = async (req, res, next) => {
  try {
    // Check for token in cookies
    const token = req.cookies.token;
    
    if (!token) {
      // For API requests, return JSON response
      if (req.originalUrl.startsWith('/api/')) {
        return res.status(401).json({ success: false, message: 'No authentication token, access denied' });
      }
      
      // For page requests, redirect to access denied page
      return res.redirect('/access-denied');
    }

    // Verify token
    try {
      const decoded = jwt.verify(token, JWT_SECRET);
      
      // Find user by ID
      const user = await User.findById(decoded.id);
      if (!user) {
        // Clear invalid token
        res.clearCookie('token');
        
        // For API requests, return JSON response
        if (req.originalUrl.startsWith('/api/')) {
          return res.status(401).json({ success: false, message: 'User not found, authentication invalid' });
        }
        
        // For page requests, redirect to access denied page
        return res.redirect('/access-denied');
      }

      // Add user info to request
      req.user = user;
      next();
    } catch (tokenError) {
      // Token is invalid or expired
      res.clearCookie('token');
      
      // For API requests, return JSON response
      if (req.originalUrl.startsWith('/api/')) {
        return res.status(401).json({ success: false, message: 'Token is not valid' });
      }
      
      // For page requests, redirect to access denied page
      return res.redirect('/access-denied');
    }
  } catch (error) {
    console.error('Auth middleware error:', error);
    
    // For API requests, return JSON response
    if (req.originalUrl.startsWith('/api/')) {
      return res.status(401).json({ success: false, message: 'Authentication error' });
    }
    
    // For page requests, redirect to access denied page
    return res.redirect('/access-denied');
  }
};

// Admin-only middleware
const adminOnly = (req, res, next) => {
  if (!req.user || !req.user.isAdmin) {
    // For API requests, return JSON response
    if (req.originalUrl.startsWith('/api/')) {
      return res.status(403).json({ success: false, message: 'Access denied. Admin privileges required.' });
    }
    
    // For page requests, redirect to access denied page
    return res.redirect('/access-denied');
  }
  
  next();
};

module.exports = { auth, adminOnly };