const { fork } = require('child_process');
const fs = require('fs');
const path = require('path'); // ✅ Keep this only once

const botWorkers = {};
let socketIoInstance = null;

const ACTIVE_BOTS_FILE = './active-bots.json';

function persistActiveBots() {
  const activeSessions = Object.entries(botWorkers).map(([sessionId, proc]) => ({
    sessionId,
    userId: proc.userId || null
  }));
  fs.writeFileSync(ACTIVE_BOTS_FILE, JSON.stringify(activeSessions, null, 2));
}


// Attach Socket.IO
function setSocketIo(io) {
  socketIoInstance = io;
}
let botProcess = null;
// Start bot for a given sessionId and userId
function startBot(sessionId, userId) {
  if (botWorkers[sessionId]) {
    throw new Error(`Bot already running for session: ${sessionId}`);
  }

  const botPath = path.join(__dirname, '../workers/bot-worker.js');
  const botProcess = fork(botPath, [sessionId, userId]);

  botProcess.userId = userId; // store userId for auto-restart

  botProcess.on('message', (msg) => {
    if (socketIoInstance && msg.type && msg.data) {
      socketIoInstance.emit(msg.type, { sessionId, ...msg.data });
    }
  });

  botProcess.on('exit', (code, signal) => {
    console.log(`[Bot ${sessionId}] exited with code ${code}, signal ${signal}`);
    delete botWorkers[sessionId];
  
    if (socketIoInstance) {
      socketIoInstance.emit('status_update', { sessionId, active: false }); 
    }
  
    // Auto-restart if it wasn't manually stopped
    const wasKilled = botProcess.killed || signal === 'SIGTERM';
    if (code !== 0 && !wasKilled) {
      console.log(`[Bot ${sessionId}] Crashed. Restarting in 5s...`);
      setTimeout(() => startBot(sessionId, userId), 5000);
    }
  });

  botWorkers[sessionId] = botProcess;
  
  persistActiveBots(); // ✅ Save to file for reboot restoration

  console.log(`[Bot ${sessionId}] started`);

  if (socketIoInstance) {
    socketIoInstance.emit('status_update', { sessionId, active: true });
  }

  return true;
}

// Stop a specific bot
function stopBot(sessionId) {
  const proc = botWorkers[sessionId];
  if (!proc) {
    throw new Error(`No running bot for session: ${sessionId}`);
  }

  proc.send('stop'); // triggers graceful exit in bot-worker.js
  return true;
}

// Reset bot session: optionally delete auth folder or reconnect
function resetBot(sessionId) {
  stopBot(sessionId);
  // TODO: implement logic to delete session folder if needed
  return true;
}

// Get all current bots' statuses
function getBotStatus() {
  return Object.keys(botWorkers).map((sessionId) => ({
    sessionId,
    active: true
  }));
}
botProcess.on('exit', (code, signal) => {
  console.log(`[Bot ${sessionId}] exited with code ${code}, signal ${signal}`);

  // Remove from map
  delete botWorkers[sessionId];

  // Notify frontend
  if (socketIoInstance) {
    socketIoInstance.emit('status_update', { sessionId, active: false });
  }

  // 🔁 Auto-restart unless intentionally stopped
  if (code !== 0 && !botProcess.killed) {
    console.log(`[Bot ${sessionId}] Crashed — restarting in 5 seconds...`);
    setTimeout(() => startBot(sessionId, userId), 5000);
  }
});

module.exports = {
  startBot,
  stopBot,
  resetBot,
  getBotStatus,
  setSocketIo
};