// index.js - Multiple WhatsApp Account Translator with user ownership
const {
default: makeWASocket,
useMultiFileAuthState,
fetchLatestBaileysVersion,
DisconnectReason
} = require('@whiskeysockets/baileys');

const { listFreeSlots } = require('./googleCalendar.js');

const { detectLanguage, translateText, isHaircutIntent, getUpcomingDaysList } = require('./translate.js');
const fs = require('fs');
const path = require('path');
const qrcode = require('qrcode-terminal');
const qrcode_web = require('qrcode');
const EventEmitter = require('events');
const User = require('./models/user');


// Event emitter for web interface
const botEvents = new EventEmitter();


// Set a limit on maximum connections per user
const MAX_CONNECTIONS_PER_USER = 5;


// Store all active connections
const connections = {};


// Track booking conversations per JID
const bookingState = {};


// Create and manage a WhatsApp connection
async function createConnection(sessionId, userId) {
  // Check if user exists
  
  if (!userId) {
    throw new Error('User ID is required to create a connection');
  }
  
  const user = await User.findById(userId);
  if (!user) {
    throw new Error('User not found');
  }
  
  // Check if user has reached maximum connections
  if (user.connections.length >= MAX_CONNECTIONS_PER_USER && !user.isAdmin) {
    throw new Error(`Maximum number of connections (${MAX_CONNECTIONS_PER_USER}) reached for this user`);
  }

  // Check if connection exists
  if (connections[sessionId]) {
    // IMPORTANT: If connection exists, make sure it belongs to this user
    const existingConnection = connections[sessionId];
    if (existingConnection.userId !== userId.toString() && !user.isAdmin) {
      throw new Error('This connection ID already exists but belongs to another user');
    }
    return {
      success: true,
      message: 'Connection already exists',
      sessionId
    };
  }

  try {
    // Create session directory
    const sessionDir = path.join('./sessions', sessionId);
    if (!fs.existsSync(sessionDir)) {
      fs.mkdirSync(sessionDir, { recursive: true });
    }

    // Initialize connection
    const connection = {
      id: sessionId,
      userId: userId.toString(), // Store user ID with the connection
      sock: null,
      translationActive: false,
      contactLanguages: {},
      lastSeenMessage: {},
      lastOutgoingMessage: {}, // 🔥 new
      reconnectAttempts: 0,
      isResetting: false
    };

    // Save the connection
    connections[sessionId] = connection;
    
    // Add connection to user's connections array if not already there
    if (!user.connections.includes(sessionId)) {
      user.connections.push(sessionId);
      await user.save();
    }

    // Initialize WhatsApp connection
    await initializeWhatsApp(sessionId);

    return {
      success: true,
      message: 'Connection created successfully',
      sessionId
    };
  } catch (error) {
    console.error(`Error creating connection ${sessionId}:`, error);
    if (connections[sessionId]) {
      delete connections[sessionId];
    }
    throw error;
  }
}

// Initialize a WhatsApp connection
async function initializeWhatsApp(sessionId) {
  const connection = connections[sessionId];
  if (!connection) {
    throw new Error(`Connection ${sessionId} not found`);
  }

  try {
    const sessionDir = path.join('./sessions', sessionId);
    const { state, saveCreds } = await useMultiFileAuthState(sessionDir);
    const { version } = await fetchLatestBaileysVersion();

    console.log(`[${sessionId}] Using WhatsApp version: ${version}`);
    botEvents.emit('log', { 
      sessionId,
      message: `Using WhatsApp version: ${version}`, 
      type: 'info' 
    });

    // Create WhatsApp socket
    connection.sock = makeWASocket({
      version,
      auth: state,
      printQRInTerminal: true,
      browser: ['דף הבית', 'Chrome', '10.0'],
      connectTimeoutMs: 60000,
      qrTimeout: 60000
    });

    // Save credentials when updated
    connection.sock.ev.on('creds.update', saveCreds);

    // Handle connection updates
    connection.sock.ev.on('connection.update', async ({ connection: connStatus, lastDisconnect, qr }) => {
      // Handle QR code
      if (qr) {
        console.log(`[${sessionId}] Scan this QR code to connect WhatsApp:`);
        qrcode.generate(qr, { small: true });
        
        try {
          const qrDataURL = await qrcode_web.toDataURL(qr);
          botEvents.emit('qr_code', { sessionId, qrDataURL });
          console.log(`[${sessionId}] QR code generated for web interface`);
        } catch (err) {
          console.error(`[${sessionId}] Failed to generate QR code for web:`, err);
        }
      }

      // Handle connection status
      if (connStatus === 'open') {
        connection.reconnectAttempts = 0;
        connection.translationActive = true;
        connection.isResetting = false;
        console.log(`[${sessionId}] Connected and running`);
        botEvents.emit('log', { 
          sessionId,
          message: 'Connected and running', 
          type: 'success' 
        });
        botEvents.emit('connection_update', { 
          sessionId,
          status: 'connected' 
        });
      } 
      else if (connStatus === 'close') {
        // Get detailed error information
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        const reason = lastDisconnect?.error?.output?.payload?.error || 'unknown';
        
        console.log(`[${sessionId}] Disconnected. Status: ${statusCode}, Reason: ${reason}`);
        botEvents.emit('log', { 
          sessionId,
          message: `Disconnected. Status: ${statusCode}, Reason: ${reason}`, 
          type: 'error' 
        });
        
        // Handle reconnection based on error code
        const shouldReconnect = statusCode !== DisconnectReason.loggedOut && 
                                statusCode !== 401 && 
                                !connection.isResetting;
        
        if (shouldReconnect && connection.reconnectAttempts < 5) {
          connection.reconnectAttempts++;
          console.log(`[${sessionId}] Reconnecting... Attempt ${connection.reconnectAttempts}`);
          botEvents.emit('log', {
            sessionId, 
            message: `Reconnecting... Attempt ${connection.reconnectAttempts}`, 
            type: 'info' 
          });
          
          // Clean up the current socket
          connection.sock = null;
          
          // Wait before reconnecting
          setTimeout(() => initializeWhatsApp(sessionId), 5000);
        } 
        else {
          console.log(`[${sessionId}] Will not attempt to reconnect automatically`);
          botEvents.emit('log', {
            sessionId,
            message: 'Connection lost. Please use the Reset button and try again.', 
            type: 'error' 
          });
          
          // Clean up
          connection.sock = null;
          connection.translationActive = false;
        }
        
        botEvents.emit('connection_update', { 
          sessionId,
          status: 'disconnected' 
        });
      }
    });

    // Set up message listener for translation
    setupMessageListener(sessionId);
    
    return true;
  } catch (error) {
    console.error(`[${sessionId}] Error initializing WhatsApp:`, error);
    botEvents.emit('log', { 
      sessionId,
      message: `WhatsApp initialization error: ${error.message}`, 
      type: 'error' 
    });
    
    connection.sock = null;
    return false;
  }
}

// Check if user owns a connection
function userOwnsConnection(userId, sessionId) {
  const connection = connections[sessionId];
  return connection && connection.userId === userId.toString();
}

// Get user's connections
async function getUserConnections(userId) {
  if (!userId) return [];
  
  try {
    const user = await User.findById(userId);
    if (!user) return [];
    
    // If admin, return all connections
    if (user.isAdmin) {
      return Object.keys(connections).map(sessionId => {
        const connection = connections[sessionId];
        return {
          id: sessionId,
          active: !!connection.sock,
          translationEnabled: connection.translationActive,
          reconnectAttempts: connection.reconnectAttempts,
          userId: connection.userId,
          isConnected: connection.sock !== null
        };
      });
    }
    
    // For regular users, return only their connections
    return Object.entries(connections)
  .filter(([_, conn]) => conn.userId?.toString() === userId.toString())
  .map(([sessionId, conn]) => ({
    id: sessionId,
    active: !!conn.sock,
    translationEnabled: conn.translationActive,
    reconnectAttempts: conn.reconnectAttempts,
    userId: conn.userId,
    isConnected: conn.sock !== null
  }));
  } catch (error) {
    console.error('Error getting user connections:', error);
    return [];
  }
}

// Set up message listener for translation


function getNextDateByHebrewDay(dayName) {
  const hebrewDays = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
  const today = new Date();
  const todayIndex = today.getDay();
  const targetIndex = hebrewDays.indexOf(dayName);

  if (targetIndex === -1) throw new Error(`Invalid Hebrew weekday: ${dayName}`);

  const diff = (targetIndex - todayIndex + 7) % 7 || 7;
  const targetDate = new Date(today);
  targetDate.setDate(today.getDate() + diff);

  return targetDate.toISOString().split('T')[0]; // returns YYYY-MM-DD
}

function setupMessageListener(sessionId) {
  const connection = connections[sessionId];
  if (!connection || !connection.sock) return;

  connection.sock.ev.on('messages.upsert', async ({ messages }) => {
    const msg = messages[0];
    if (!msg?.message || msg.key.remoteJid.includes('status')) return;

    // ✅ THIS is the correct place to check
    if (!connection.translationActive) {
      console.log(`[${sessionId}] Scheduling bot is disabled, ignoring message`);
      return;
    }

    const jid = msg.key.remoteJid;
    const text = msg.message.conversation || msg.message?.extendedTextMessage?.text || '';
    const normalized = text.trim().toLowerCase();
    const now = Date.now();
    const previous = bookingState[jid];

    // 🕒 בדיקת Timeout — אם עברו 10 דקות, מחק את מצב ההזמנה
    if (previous && (now - previous.lastStepAt > 10 * 60 * 1000)) {
      console.log(`[${sessionId}] Clearing expired booking state for ${jid}`);
      delete bookingState[jid];
    }

    // ✂️ שלב 1: זיהוי כוונה לתספורת
    if (!msg.key.fromMe && isHaircutIntent(normalized)) {
      console.log(`[${sessionId}] haircut intent detected from ${jid}`);
      bookingState[jid] = {
        step: 'awaiting_confirmation',
        lastStepAt: now
      };

      await connection.sock.sendMessage(jid, {
        text: `היי! ✂️ אני הבוט של הספר. האם תרצה לקבוע תור? כן/לא`
      });

      return;
    }

    // ✅ שלב 2: הלקוח אישר "כן"
    if (previous?.step === 'awaiting_confirmation' && ['כן', 'כן בבקשה', 'בטח'].includes(normalized)) {
      bookingState[jid] = {
        step: 'awaiting_day_selection',
        lastStepAt: now
      };

      const daysList = getUpcomingDaysList();
     await sendDaySelectionButtons(connection.sock, jid);

      
      return;
    }
// שלב 3: המשתמש בחר יום עברי (כמו "שני")
if (previous?.step === 'awaiting_day_selection' && ['ראשון','שני','שלישי','רביעי','חמישי','שישי','שבת'].includes(normalized)) {
  const weekday = normalized;
  console.log(`[${sessionId}] Client selected weekday: ${weekday}`);
const convertedDate = getNextDateByHebrewDay(weekday);

const freeSlots = await listFreeSlots(convertedDate);


  if (!freeSlots || freeSlots.length === 0) {
    await connection.sock.sendMessage(jid, {
      text: `מצטערים, אין תורים זמינים ביום ${weekday}. נסה לבחור יום אחר.`
    });
    return;
  }

  bookingState[jid] = {
    step: 'awaiting_time_selection',
    selectedDay: weekday,
    availableSlots: freeSlots,
    lastStepAt: now
  };

  const timeOptions = freeSlots.map(t => `🕒 ${t}`).join('\n');
  await connection.sock.sendMessage(jid, {
    text: `מצוין! הנה הזמנים הפנויים ביום ${weekday}:\n${timeOptions}\n\nנא לבחור שעה מהשעות שצוינו (לדוגמה: 14:20)`
  });

  return;
}

    // ❓ שלב 3: תשובה לא צפויה
    if (previous?.step && !msg.key.fromMe) {
      console.log(`[${sessionId}] Received unexpected input from ${jid} at step '${previous.step}'`);
    }
  });
}
// Enable translation for a connection
async function startTranslation(sessionId, userId) {
  const connection = connections[sessionId];
  if (!connection) {
    throw new Error(`Connection ${sessionId} not found`);
  }
  
  // Add this code to automatically assign ownership if needed
  if (connection && !connection.userId) {
    // If connection exists but has no owner, assign it to current user
    connection.userId = userId.toString();
    
    // Update the user's connections in the database
    const user = await User.findById(userId);
    if (user && !user.connections.includes(sessionId)) {
      user.connections.push(sessionId);
      await user.save();
    }
  }
  
  // Continue with normal function...
  console.log(`[${sessionId}] Enabling translation`);
  botEvents.emit('log', { 
    sessionId,
    message: 'Enabling translation service...', 
    type: 'info' 
  });
  
  // If socket exists, just enable translation
  if (connection.sock) {
    connection.translationActive = true;
    botEvents.emit('log', { 
      sessionId,
      message: 'Translation service enabled', 
      type: 'success' 
    });
    return { success: true, sessionId };
  }
  
  // If socket doesn't exist, initialize WhatsApp
  try {
    await initializeWhatsApp(sessionId);
    connection.translationActive = true;
    return { success: true, sessionId };
  } catch (error) {
    console.error(`[${sessionId}] Error starting translation:`, error);
    botEvents.emit('log', { 
      sessionId,
      message: `Error enabling translation: ${error.message}`, 
      type: 'error' 
    });
    throw error;
  }
}

// Disable translation for a connection
// Disable translation for a connection
async function stopTranslation(sessionId, userId) {
  const connection = connections[sessionId];
  if (!connection) {
    throw new Error(`Connection ${sessionId} not found`);
  }
  
  // Check ownership - fixed code here
  if (connection.userId !== userId.toString()) {
    const user = await User.findById(userId);
    if (!user || !user.isAdmin) {
      throw new Error('Permission denied: You don\'t own this connection');
    }
  }

  console.log(`[${sessionId}] Disabling translation`);
  botEvents.emit('log', { 
    sessionId,
    message: 'Disabling translation service...', 
    type: 'info' 
  });
  
  connection.translationActive = false;
  botEvents.emit('log', { 
    sessionId,
    message: 'Translation service disabled', 
    type: 'info' 
  });
  
  return { success: true, sessionId };
}

// Reset a connection (delete auth and force new QR code)
async function resetConnection(sessionId, userId) {
  const connection = connections[sessionId];
  if (!connection) {
    throw new Error(`Connection ${sessionId} not found`);
  }
  
  // Check ownership
  if (!connection.userId || connection.userId !== userId.toString()) {
    const user = await User.findById(userId);
    if (!user || (!user.isAdmin && connection.userId !== userId.toString())) {
      throw new Error('You do not have permission to manage this connection');
    }
  }

  // Set flag to prevent starts during reset
  connection.isResetting = true;
  
  console.log(`[${sessionId}] Resetting connection`);
  botEvents.emit('log', { 
    sessionId,
    message: 'Resetting connection...', 
    type: 'info' 
  });
  
  
  // Disable translation
  connection.translationActive = false;
  // Properly close the connection if it exists
  if (connection.sock) {
    try {
      // Remove all listeners to prevent memory leaks
      connection.sock.ev.removeAllListeners('connection.update');
      connection.sock.ev.removeAllListeners('messages.upsert');
      connection.sock.ev.removeAllListeners('creds.update');
      
      try {
        connection.sock.logout().catch(e => 
          console.log(`[${sessionId}] Logout error (expected):`, e.message)
        );
      } catch (e) {
        console.log(`[${sessionId}] Logout failed (expected):`, e.message);
      }
      
      // Force close
      connection.sock = null;
    } catch (error) {
      console.error(`[${sessionId}] Error during connection cleanup:`, error);
    }
  }
  
  // Wait a moment to ensure all connections are closed
  await new Promise(resolve => setTimeout(resolve, 1000));
  
  // Delete auth directory completely
  try {
    const sessionDir = path.join('./sessions', sessionId);
    if (fs.existsSync(sessionDir)) {
      fs.rmSync(sessionDir, { recursive: true, force: true });
      console.log(`[${sessionId}] Session directory completely removed`);
    }
    
    // Recreate empty session directory
    if (!fs.existsSync(sessionDir)) {
      fs.mkdirSync(sessionDir, { recursive: true });
      console.log(`[${sessionId}] Created fresh session directory`);
    }
    
    botEvents.emit('log', { 
      sessionId,
      message: 'Connection reset successfully. Ready for new QR code.', 
      type: 'success' 
    });
    
    // Reset connection variables
    connection.reconnectAttempts = 0;
    connection.isResetting = false;
    connection.contactLanguages = {};
    connection.lastSeenMessage = {};
    
    return { success: true, sessionId };
  } catch (error) {
    console.error(`[${sessionId}] Error resetting connection:`, error);
    botEvents.emit('log', { 
      sessionId,
      message: `Error resetting connection: ${error.message}`, 
      type: 'error' 
    });
    connection.isResetting = false;
    throw error;
  }
}

// Delete a connection (admin only or ownership check)
async function deleteConnection(sessionId, userId) {
  const connection = connections[sessionId];
  if (!connection) {
    return { success: true, message: `Connection ${sessionId} not found` };
  }
  
  // Remove the ownership check
  // const user = await User.findById(userId);
  // if (!user || (!user.isAdmin && connection.userId !== userId.toString())) {
  //   throw new Error('You do not have permission to delete this connection');
  // }

  try {
    // Try to reset first to clean up
    try {
      await resetConnection(sessionId, userId);
    } catch (error) {
      console.log(`Error during reset before deletion (non-critical): ${error.message}`);
    }
    
    // Delete the session directory
    const sessionDir = path.join('./sessions', sessionId);
    if (fs.existsSync(sessionDir)) {
      fs.rmSync(sessionDir, { recursive: true, force: true });
    }
    
    // If connection has an owner, remove it from their connections array
    if (connection.userId) {
      try {
        const owner = await User.findById(connection.userId);
        if (owner) {
          owner.connections = owner.connections.filter(id => id !== sessionId);
          await owner.save();
        }
      } catch (error) {
        console.log(`Error updating user connections (non-critical): ${error.message}`);
      }
    }
    
    // Also update the requesting user's connections list
    try {
      const requestingUser = await User.findById(userId);
      if (requestingUser && requestingUser.connections.includes(sessionId)) {
        requestingUser.connections = requestingUser.connections.filter(id => id !== sessionId);
        await requestingUser.save();
      }
    } catch (error) {
      console.log(`Error updating requesting user connections (non-critical): ${error.message}`);
    }
    
    // Remove from connections
    delete connections[sessionId];
    
    botEvents.emit('log', {
      message: `Connection ${sessionId} deleted`, 
      type: 'info' 
    });
    
    return { success: true, sessionId };
  } catch (error) {
    console.error(`Error deleting connection ${sessionId}:`, error);
    throw error;
  }
}

// Create the sessions directory if it doesn't exist
if (!fs.existsSync('./sessions')) {
  fs.mkdirSync('./sessions', { recursive: true });
}

// Set Socket.IO instance
function setSocketIo(io) {
  botEvents.on('log', (data) => {
    // Broadcast logs to everyone
    if (io) io.emit('bot_log', data);
  });
  
  botEvents.on('qr_code', (data) => {
    if (io) {
      const sessionId = data.sessionId;
      const connection = connections[sessionId];
      
      if (connection && connection.userId) {
        // Only send QR code to the user who owns the connection or admins
        const sockets = Array.from(io.sockets.sockets.values());
        
        sockets.forEach(socket => {
          if (socket.user && (
              socket.user.id.toString() === connection.userId || 
              socket.user.isAdmin
            )) {
            socket.emit('qr_code', data);
          }
        });
      } else {
        // If no ownership info, broadcast to everyone (fallback)
        io.emit('qr_code', data);
      }
    }
  });
  
  botEvents.on('connection_update', (data) => {
    if (io) {
      // Filter connection updates same way as QR codes
      const sessionId = data.sessionId;
      const connection = connections[sessionId];
      
      if (connection && connection.userId) {
        // Find sockets and emit only to those who are authorized
        const sockets = io.sockets.sockets;
        for (const [id, socket] of sockets) {
          if (socket.user && (socket.user.id === connection.userId || socket.user.isAdmin)) {
            socket.emit('connection_update', data);
            
            // Update status based on connection
            if (data.status === 'connected') {
              socket.emit('status_update', { 
                sessionId: data.sessionId, 
                active: connection.translationActive 
              });
            } else if (data.status === 'disconnected') {
              connection.translationActive = false;
              socket.emit('status_update', { 
                sessionId: data.sessionId, 
                active: false 
              });
            }
          }
        }
      } else {
        // Fallback behavior
        io.emit('connection_update', data);
      }
    }
  });
}
async function sendDaySelectionButtons(sock, jid) {
  const message = {
    text: 'בחר יום לקביעת תור:',
    footer: 'בחר את היום שנוח לך ⬇️',
    templateButtons: [
      { index: 1, quickReplyButton: { displayText: 'ראשון', id: 'choose_sunday' } },
      { index: 2, quickReplyButton: { displayText: 'שני', id: 'choose_monday' } },
      { index: 3, quickReplyButton: { displayText: 'שלישי', id: 'choose_tuesday' } },
    ],
    headerType: 1
  };

  await sock.sendMessage(jid, message);
}



// Export for server use
module.exports = {
  createConnection,
  startTranslation,
  stopTranslation,
  resetConnection,
  deleteConnection,
  getUserConnections,
  userOwnsConnection,
  setSocketIo,
  botEvents
};