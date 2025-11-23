// baileys-wrapper.js
const {
  default: makeWASocket,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  DisconnectReason
} = require('@whiskeysockets/baileys');

const qrcode = require('qrcode');
const fs = require('fs');
const path = require('path');

// Create a simple wrapper around Baileys
class BaileysWhatsAppClient {
  constructor(eventEmitter, authFolder = './auth') {
    this.sock = null;
    this.botEvents = eventEmitter;
    this.reconnectAttempts = 0;
    this.MAX_RECONNECT_ATTEMPTS = 5;
    this.AUTH_FOLDER = authFolder;
    this.qrEmitted = false; // Track if we've already emitted a QR code
    this.qrHash = null; // Track the QR hash to detect duplicates
  }

  // Initialize and connect to WhatsApp
  async connect() {
    try {
      this.log('Initializing WhatsApp connection...', 'info');
      
      // Create auth directory if it doesn't exist
      if (!fs.existsSync(this.AUTH_FOLDER)) {
        fs.mkdirSync(this.AUTH_FOLDER, { recursive: true });
      }
      
      // Clear auth state if too many reconnect attempts
      if (this.reconnectAttempts >= this.MAX_RECONNECT_ATTEMPTS) {
        this.log('Too many reconnect attempts, clearing auth state', 'warning');
        this.clearAuthState();
        this.reconnectAttempts = 0;
      }

      // Reset QR tracking for new connection attempt
      this.qrEmitted = false;
      this.qrHash = null;

      // Initialize state with the provided auth folder
      const { state, saveCreds } = await useMultiFileAuthState(this.AUTH_FOLDER);
      const { version } = await fetchLatestBaileysVersion();
      
      this.log(`Using WA version: ${version} with auth folder: ${this.AUTH_FOLDER}`, 'info');

      // Create socket
      this.sock = makeWASocket({
        version,
        auth: state,
        printQRInTerminal: false, // Disabled to avoid terminal clutter
        browser: ['דף הבית ', 'Chrome', '10.0'],
        connectTimeoutMs: 60000,
        qrTimeout: 60000, // Increased to reduce QR code regeneration frequency
        logLevel: 'silent' // Set to 'debug' for more verbose output
      });

      // Handle credential updates
      this.sock.ev.on('creds.update', saveCreds);

      // Handle connection updates
      this.sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;
        
        if (connection) {
          this.log(`Connection status: ${connection}`, 'info');
        }

        // Handle QR code with deduplication
        if (qr) {
          // Calculate a simple hash of the QR code
          const qrShortHash = this.simpleHash(qr);
          
          // Check if this is a new QR code or if we haven't emitted one yet
          if (!this.qrEmitted || this.qrHash !== qrShortHash) {
            this.qrHash = qrShortHash;
            
            this.log(`New QR Code received (Hash: ${qrShortHash.substring(0, 8)})`, 'info');
            
            try {
              const qrDataURL = await qrcode.toDataURL(qr);
              
              // Only emit if we haven't emitted yet for this connection attempt
              if (!this.qrEmitted) {
                this.botEvents.emit('qr_code', { qrDataURL });
                this.qrEmitted = true;
                this.log('QR code generated and emitted to web interface', 'info');
              } else {
                this.log('QR code updated but not emitted (already displayed one)', 'info');
              }
            } catch (err) {
              this.log(`Failed to generate QR code: ${err.message}`, 'error');
            }
          } else {
            this.log(`Ignoring duplicate QR code (same hash)`, 'info');
          }
        }

        // Handle connection state changes
        if (connection === 'open') {
          this.reconnectAttempts = 0;
          this.log('Bot connected and running', 'success');
          this.botEvents.emit('connection_update', { status: 'connected' });
        } else if (connection === 'close') {
          this.reconnectAttempts++;
          
          // Get disconnect reason if available
          const statusCode = lastDisconnect?.error?.output?.statusCode;
          const reason = lastDisconnect?.error?.output?.payload?.error || 'unknown';
          
          this.log(`Disconnected. Status: ${statusCode}, Reason: ${reason}, Attempt: ${this.reconnectAttempts}`, 'error');
          this.botEvents.emit('connection_update', { status: 'disconnected' });
          
          // Decide whether to reconnect
          if (statusCode !== DisconnectReason.loggedOut) {
            this.log('Attempting to reconnect...', 'info');
            setTimeout(() => this.connect(), 5000);
          } else {
            this.log('Logged out from WhatsApp. Please restart and scan QR again.', 'error');
          }
        }
      });

      return true;
    } catch (error) {
      this.log(`Error connecting to WhatsApp: ${error.message}`, 'error');
      return false;
    }
  }

  // Simple hash function for QR codes
  simpleHash(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash; // Convert to 32bit integer
    }
    return hash.toString(16);
  }

  // Send a message
  async sendMessage(jid, content) {
    if (!this.sock) {
      this.log('Cannot send message: Bot is not connected', 'error');
      return false;
    }
    
    try {
      await this.sock.sendMessage(jid, content);
      return true;
    } catch (error) {
      this.log(`Error sending message: ${error.message}`, 'error');
      return false;
    }
  }

  // Disconnect and clean up
  async disconnect() {
    if (this.sock) {
      this.log('Disconnecting from WhatsApp', 'info');
      
      this.sock.ev.removeAllListeners();
      try {
        await this.sock.logout();
      } catch (error) {
        this.log(`Error during logout: ${error.message}`, 'error');
      }
      
      this.sock = null;
      this.reconnectAttempts = 0;
      return true;
    }
    
    return false;
  }

  // Clear authentication state
  clearAuthState() {
    try {
      if (fs.existsSync(this.AUTH_FOLDER)) {
        const files = fs.readdirSync(this.AUTH_FOLDER);
        for (const file of files) {
          fs.unlinkSync(path.join(this.AUTH_FOLDER, file));
        }
        this.log('Auth state cleared', 'info');
      }
    } catch (err) {
      this.log(`Failed to clear auth state: ${err.message}`, 'error');
    }
  }

  // Helper for logging
  log(message, type = 'info') {
    // Console logging
    if (type === 'error') {
      console.error(message);
    } else if (type === 'warning') {
      console.warn(message);
    } else {
      console.log(message);
    }
    
    // Emit to event system
    this.botEvents.emit('log', { message, type });
  }

  // Check if connected
  isConnected() {
    return this.sock !== null;
  }
}

module.exports = BaileysWhatsAppClient;