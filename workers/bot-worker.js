// bot-worker.js - Dedicated WhatsApp bot for one session
const { initializeWhatsApp } = require('./index.js'); // reuse your existing bot logic
const { botEvents } = require('./index.js');

const sessionId = process.argv[2];
const userId = process.argv[3];

if (!sessionId || !userId) {
  console.error('[Worker] Missing sessionId or userId');
  process.exit(1);
}

(async () => {
  try {
    console.log(`[Worker ${sessionId}] Initializing bot for user ${userId}`);

    await initializeWhatsApp(sessionId);

    // Forward logs and events to parent process
    botEvents.on('log', (data) => {
      process.send?.({ type: 'bot_log', data });
    });

    botEvents.on('qr_code', (data) => {
      const { sessionId, qrDataURL } = data;
      const connection = connections[sessionId];
      if (!connection || !connection.userId) return;
    
      const sockets = Array.from(io.sockets.sockets.values());
      sockets.forEach(socket => {
        if (socket.user && (
          socket.user.id.toString() === connection.userId || socket.user.isAdmin
        )) {
          socket.emit('qr_code', { sessionId, qrDataURL });
        }
      });
    });

    botEvents.on('connection_update', (data) => {
      process.send?.({ type: 'connection_update', data });
    });

    console.log(`[Worker ${sessionId}] Bot started successfully`);
  } catch (err) {
    console.error(`[Worker ${sessionId}] Failed to start bot:`, err.message);
    process.exit(1);
  }
})();

// Graceful shutdown on 'stop' signal from parent
process.on('message', (msg) => {
  if (msg === 'stop') {
    console.log(`[Worker ${sessionId}] Received stop signal`);
    process.exit(0);
  }
});
