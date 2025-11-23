// routes/auth.js
const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const User = require('../models/user');
const { auth } = require('../middleware/auth');

// Environment variables should be properly set in a .env file
const JWT_SECRET = process.env.JWT_SECRET || 'your_jwt_secret';
const JWT_EXPIRES = process.env.JWT_EXPIRES || '24h';

// Register a new user
// In your auth.js file, update the registration route
router.post('/register', async (req, res) => {
  try {
    console.log('Registration attempt:', req.body); // Log the registration data
    const { username, email, password } = req.body;

    // Check if user already exists
    const existingUser = await User.findOne({ $or: [{ email }, { username }] });
    if (existingUser) {
      console.log('User already exists:', existingUser.username);
      return res.status(400).json({ 
        success: false, 
        message: 'User with that email or username already exists' 
      });
    }

    // Create new user
    console.log('Creating new user:', username, email);
    const user = new User({
      username,
      email,
      password
    });

    await user.save();
    console.log('User saved successfully:', user._id);

    // Create token
    const token = jwt.sign({ id: user._id }, JWT_SECRET, { expiresIn: JWT_EXPIRES });

    // Set cookie
    res.cookie('token', token, { 
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      maxAge: 24 * 60 * 60 * 1000 // 1 day
    });

    res.status(201).json({
      success: true,
      message: 'User registered successfully',
      user: {
        id: user._id,
        username: user.username,
        email: user.email
      }
    });
  } catch (error) {
    console.error('Registration error details:', error.message, error.stack);
    res.status(500).json({ success: false, message: 'Server error during registration' });
  }
});
// Login user
router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body;

    // Find user
    const user = await User.findOne({ username });
    if (!user) {
      return res.status(400).json({ success: false, message: 'Invalid credentials' });
    }

    // Check password
    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(400).json({ success: false, message: 'Invalid credentials' });
    }

    // Create token
    const token = jwt.sign({ id: user._id }, JWT_SECRET, { expiresIn: JWT_EXPIRES });

    // Set cookie
    res.cookie('token', token, { 
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      maxAge: 24 * 60 * 60 * 1000 // 1 day
    });

    res.json({
      success: true,
      message: 'Login successful',
      user: {
        id: user._id,
        username: user.username,
        email: user.email,
        isAdmin: user.isAdmin
      }
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// Get current user
router.get('/me', auth, async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('-password');
    
    res.json({
      success: true,
      user: {
        id: user._id,
        username: user.username,
        email: user.email,
        isAdmin: user.isAdmin,
        connections: user.connections
      }
    });
  } catch (error) {
    console.error('Get user error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// Logout user
router.post('/logout', (req, res) => {
  try {
    // 1. Clear the JWT token cookie with all possible options
    res.clearCookie('token', { 
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      path: '/logoutBtn',
      sameSite: 'strict',
      maxAge: 0,
      expires: new Date(0)
    });
    
    // 2. Also try clearing without some options that might be causing issues
    res.clearCookie('token');
    
    // 3. Send response with cache prevention headers
    res.set({
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0',
      'Surrogate-Control': 'no-store'
    });
    
    // 4. Send successful response
    res.status(200).json({ 
      success: true, 
      message: 'Logged out successfully',
      redirectUrl: '/?logout=true',  // Add redirect URL to response
      timestamp: new Date().getTime()  // Add timestamp to prevent response caching
    });
  } catch (error) {
    console.error('Logout error:', error);
    res.status(500).json({ 
      success: false, 
      message: 'An error occurred during logout',
      redirectUrl: '/'  // Still provide redirect URL even on error
    });
  }
});
module.exports = router;