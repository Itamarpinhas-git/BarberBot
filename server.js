// server.js - Multi-account Express server with authentication
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const mongoose = require('mongoose');
const cookieParser = require('cookie-parser');
const { v4: uuidv4 } = require('uuid');
const dotenv = require('dotenv');
const userSockets = {};



// Load environment variables
dotenv.config();

// Import routes and middleware
const { auth, adminOnly } = require('./middleware/auth');
const authRoutes = require('./routes/auth');

// Import WhatsApp controller functions
const { 
  createConnection, 
  startTranslation, 
  stopTranslation, 
  resetConnection,
  deleteConnection,
  getUserConnections,
  userOwnsConnection,
  setSocketIo
} = require('./index.js');

// Create Express app
const app = express();

const server = http.createServer(app);
const io = new Server(server);

// Configure middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Track active clients
let activeClients = 0;

// Connect to MongoDB
mongoose.connect(process.env.MONGO_URI || 'mongodb://localhost:27017/whatsapp-translator', {
  useNewUrlParser: true,
  useUnifiedTopology: true
})
.then(() => console.log('MongoDB connected'))
.catch(err => console.error('MongoDB connection error:', err));

// Pass Socket.IO instance to bot controller
setSocketIo(io);

// Configure socket authentication middleware
io.use((socket, next) => {
  const token = socket.handshake.auth.token || 
                socket.handshake.headers.cookie?.split(';')
                  .find(c => c.trim().startsWith('token='))
                  ?.split('=')[1];
  
  if (!token) {
    return next(new Error('Authentication error'));
  }
  
  try {
    const jwt = require('jsonwebtoken');
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'your_jwt_secret');
    socket.user = decoded;
    next();
  } catch (err) {
    next(new Error('Authentication error'));
  }
});

// Serve static files
app.use(express.static(path.join(__dirname, 'public')));

// API routes
app.use('/api/auth', authRoutes);

// Serve login and register pages for unauthenticated requests to root
app.get('/', (req, res) => {
  // Check for logout parameter
  if (req.query.logout === 'true') {
    // Force clear the cookie again
    res.clearCookie('token', { 
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 0,
      expires: new Date(0)
    });
    
    // Set cache prevention headers
    res.set({
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0',
      'Surrogate-Control': 'no-store'
    });
    
    // Serve login page with logout message
    return res.sendFile(path.join(__dirname, 'public', 'login.html'));
  }
  
  // Regular token check
  const token = req.cookies.token;
  if (!token) {
    // No token, redirect to access-denied instead of login page
    return res.redirect('/access-denied');
  }
  
  try {
    // Verify token
    const jwt = require('jsonwebtoken');
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'your_jwt_secret');
    // Token is valid, redirect to dashboard
    return res.redirect('/dashboard');
  } catch (err) {
    // Invalid token, clear it and redirect to access-denied
    res.clearCookie('token');
    return res.redirect('/access-denied');
  }
});

app.get('/login', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

// Access denied page (unprotected)
app.get('/access-denied', (req, res) => {
  // Check if user is already authenticated
  const token = req.cookies.token;
  if (token) {
    try {
      // Verify token
      const jwt = require('jsonwebtoken');
      const decoded = jwt.verify(token, process.env.JWT_SECRET || 'your_jwt_secret');
      // If valid token, redirect to dashboard
      return res.redirect('/dashboard');
    } catch (err) {
      // Invalid token, continue to access denied page
      res.clearCookie('token');
    }
  }
  
  // Serve the access denied page
  res.sendFile(path.join(__dirname, 'public', 'access-denied.html'));
});

app.get('/register', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'Register.html'));
});

app.get('/dashboard', auth, (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Connection routes - all protected by auth middleware
app.get('/api/connections', auth, async (req, res) => {
  try {
    const connections = await getUserConnections(req.user._id);
    res.json({ 
      success: true,
      connections,
      activeClients,
      user: {
        id: req.user._id,
        username: req.user.username,
        isAdmin: req.user.isAdmin
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Modified to check for existing connections

app.post('/api/connections/create', auth, async (req, res) => {
  try {
    console.log(`[CREATE] Request by user ${req.user.username} (${req.user._id})`);

    const sessionId = req.body.sessionId || `session_${uuidv4().substring(0, 8)}`;

    // Check user connections (only for non-admins)
    if (!req.user.isAdmin) {
      const userConnections = await getUserConnections(req.user._id);
      console.log(`[CREATE] User has ${userConnections.length} existing connections`);
      
      if (userConnections.length > 0) {
        return res.status(400).json({ 
          success: false, 
          message: 'You already have an active connection. Please use or reset your existing connection.'
        });
      }
    }

    const result = await createConnection(sessionId, req.user._id);
    if (userSockets[req.user._id]) {
      userSockets[req.user._id].forEach(socketId => {
        io.to(socketId).emit('connection_created', { sessionId });
      });
    }
    return res.json({ success: true, ...result });

  } catch (error) {
    console.error('[CREATE] Error:', error.message, error.stack); 
    return res.status(500).json({ success: false, message: error.message });
  }
});
app.post('/api/connections/:sessionId/start', auth, async (req, res) => {
  try {
    const { sessionId } = req.params;
    const result = await startTranslation(sessionId, req.user._id);
    io.emit('status_update', { sessionId, active: true });
    res.json({ success: true, ...result });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

app.post('/api/connections/:sessionId/stop', auth, async (req, res) => {
  try {
    const { sessionId } = req.params;
    const result = await stopTranslation(sessionId, req.user._id);
    io.emit('status_update', { sessionId, active: false });
    res.json({ success: true, ...result });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

app.post('/api/connections/:sessionId/reset', auth, async (req, res) => {
  try {
    const { sessionId } = req.params;
    const result = await resetConnection(sessionId, req.user._id);
    io.emit('status_update', { sessionId, active: false });
    if (userSockets[req.user._id]) {
      userSockets[req.user._id].forEach(socketId => {
        io.to(socketId).emit('reset_complete', { success: true, sessionId });
      });
    }
    res.json({ success: true, ...result });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Admin-only route to delete connections
app.delete('/api/connections/:sessionId', auth, async (req, res) => {
  try {
    const { sessionId } = req.params;
    const result = await deleteConnection(sessionId, req.user._id);
    io.emit('connection_deleted', { sessionId });
    res.json({ success: true, ...result });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});
app.get('/api/connections/:sessionId/status', auth, async (req, res) => {
  try {
    const { sessionId } = req.params;
    const connection = connections[sessionId];
    
    if (!connection) {
      return res.status(404).json({ success: false, message: 'Connection not found' });
    }
    
    res.json({
      success: true,
      isConnected: connection.sock !== null,
      translationEnabled: connection.translationActive
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});
// Socket connection for real-time updates
io.on('connection', (socket) => {
  const userId = socket.user?.id;
  if (!userId) return;

  if (!userSockets[userId]) userSockets[userId] = new Set();
  userSockets[userId].add(socket.id);

  socket.on('disconnect', () => {
    userSockets[userId].delete(socket.id);
    if (userSockets[userId].size === 0) {
      delete userSockets[userId];
    }
  });
});

// Start server
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  console.log(`Dashboard available at http://localhost:${PORT}/login`);
});