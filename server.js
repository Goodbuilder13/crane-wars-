const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  pingTimeout: 10000,
  pingInterval: 5000
});

app.use(express.static(path.join(__dirname, 'public')));

// ========== STATE ==========
const rooms = new Map();
const playerRooms = new Map();
const matchQueue = [];
const playerQueue = new Map();
const BOT_TIMEOUT_ROOM = 15000;
const BOT_TIMEOUT_QUEUE = 10000;

function genCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do {
    code = '';
    for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];
  } while (rooms.has(code));
  return code;
}

function broadcastRoomState(code) {
  const room = rooms.get(code);
  if (!room) return;
  io.to(code).emit('room:state', {
    code: room.code, host: room.host, guest: room.guest, started: room.started
  });
}

function cleanupRoom(code) {
  const room = rooms.get(code);
  if (!room) return;
  if (room.botTimer) clearTimeout(room.botTimer);
  rooms.delete(code);
  console.log(`Room ${code} cleaned up. Active: ${rooms.size}`);
}

function removeFromQueue(socketId) {
  const idx = matchQueue.findIndex(e => e.socket.id === socketId);
  if (idx !== -1) {
    if (matchQueue[idx].botTimer) clearTimeout(matchQueue[idx].botTimer);
    matchQueue.splice(idx, 1);
  }
  playerQueue.delete(socketId);
}

// ========== MATCHMAKING ==========
function tryMatch(entry) {
  const other = matchQueue.find(e => e.socket.id !== entry.socket.id);
  if (!other) return false;

  removeFromQueue(entry.socket.id);
  removeFromQueue(other.socket.id);

  const code = genCode();
  const room = {
    code,
    host: { id: entry.socket.id, name: entry.name, color: entry.color, hat: entry.hat },
    guest: { id: other.socket.id, name: other.name, color: other.color, hat: other.hat },
    started: false, gameState: null, botTimer: null,
    createdAt: Date.now(), fromMatchmaking: true
  };

  rooms.set(code, room);
  playerRooms.set(entry.socket.id, code);
  playerRooms.set(other.socket.id, code);
  entry.socket.join(code);
  other.socket.join(code);

  entry.socket.emit('match:found', { code, opponent: other.name, side: 'host' });
  other.socket.emit('match:found', { code, opponent: entry.name, side: 'guest' });
  broadcastRoomState(code);

  setTimeout(() => {
    if (!room.started && rooms.has(code)) {
      room.started = true;
      room.gameState = { round: 1, wins: [0, 0], startedAt: Date.now() };
      io.to(code).emit('game:start', { host: room.host, guest: room.guest, round: 1 });
      console.log(`Match started: ${entry.name} vs ${other.name} in ${code}`);
    }
  }, 2500);

  console.log(`Matched: ${entry.name} vs ${other.name} → ${code}`);
  return true;
}

function startBotMatch(entry) {
  removeFromQueue(entry.socket.id);

  const code = genCode();
  const room = {
    code,
    host: { id: entry.socket.id, name: entry.name, color: entry.color, hat: entry.hat },
    guest: { id: 'bot', name: '🤖 Bot', color: '#44aaff', hat: '', isBot: true },
    started: false, gameState: null, botTimer: null,
    createdAt: Date.now(), fromMatchmaking: true
  };

  rooms.set(code, room);
  playerRooms.set(entry.socket.id, code);
  entry.socket.join(code);

  entry.socket.emit('match:found', { code, opponent: '🤖 Bot', side: 'host', isBot: true });
  broadcastRoomState(code);

  setTimeout(() => {
    if (!room.started && rooms.has(code)) {
      room.started = true;
      room.gameState = { round: 1, wins: [0, 0], startedAt: Date.now() };
      io.to(code).emit('game:start', { host: room.host, guest: room.guest, round: 1 });
      console.log(`Bot match for ${entry.name} in ${code}`);
    }
  }, 2000);

  console.log(`No opponent for ${entry.name} → bot match ${code}`);
}

// ========== SOCKETS ==========
io.on('connection', (socket) => {
  console.log(`+ ${socket.id} (${io.engine.clientsCount} online)`);

  // -- Matchmaking --
  socket.on('match:queue', (data) => {
    leaveCurrentRoom(socket);
    removeFromQueue(socket.id);

    const entry = {
      socket, name: data.name || 'Player',
      color: data.color || '#ff4466', hat: data.hat || '',
      joinedAt: Date.now(), botTimer: null
    };

    matchQueue.push(entry);
    playerQueue.set(socket.id, entry);
    socket.emit('match:queued', { position: matchQueue.length });
    console.log(`${entry.name} queued (${matchQueue.length} waiting)`);

    if (!tryMatch(entry)) {
      // No match — 10s then bot
      entry.botTimer = setTimeout(() => {
        if (playerQueue.has(socket.id)) {
          if (!tryMatch(entry)) startBotMatch(entry);
        }
      }, BOT_TIMEOUT_QUEUE);
    }
  });

  socket.on('match:cancel', () => {
    removeFromQueue(socket.id);
    socket.emit('match:cancelled');
  });

  // -- Rooms --
  socket.on('room:create', (data) => {
    leaveCurrentRoom(socket);
    removeFromQueue(socket.id);

    const code = genCode();
    const room = {
      code,
      host: { id: socket.id, name: data.name || 'Player 1', color: data.color || '#ff4466', hat: data.hat || '' },
      guest: null, started: false, gameState: null, botTimer: null, createdAt: Date.now()
    };

    rooms.set(code, room);
    playerRooms.set(socket.id, code);
    socket.join(code);
    socket.emit('room:created', { code });
    broadcastRoomState(code);

    room.botTimer = setTimeout(() => {
      if (room && !room.guest && !room.started) {
        room.guest = { id: 'bot', name: '🤖 Bot', color: '#44aaff', hat: '', isBot: true };
        broadcastRoomState(code);
      }
    }, BOT_TIMEOUT_ROOM);
  });

  socket.on('room:join', (data) => {
    const code = (data.code || '').toUpperCase();
    const room = rooms.get(code);
    if (!room) return socket.emit('room:error', { message: 'Room not found' });
    if (room.guest) return socket.emit('room:error', { message: 'Room is full' });
    if (room.started) return socket.emit('room:error', { message: 'Already started' });

    leaveCurrentRoom(socket);
    removeFromQueue(socket.id);
    if (room.botTimer) { clearTimeout(room.botTimer); room.botTimer = null; }

    room.guest = { id: socket.id, name: data.name || 'Player 2', color: data.color || '#44aaff', hat: data.hat || '' };
    playerRooms.set(socket.id, code);
    socket.join(code);
    socket.emit('room:joined', { code });
    broadcastRoomState(code);
  });

  socket.on('room:start', () => {
    const code = playerRooms.get(socket.id);
    const room = rooms.get(code);
    if (!room || room.host.id !== socket.id || !room.guest) return;
    room.started = true;
    room.gameState = { round: 1, wins: [0, 0], startedAt: Date.now() };
    io.to(code).emit('game:start', { host: room.host, guest: room.guest, round: 1 });
  });

  // -- Game sync --
  socket.on('game:input', (data) => {
    const code = playerRooms.get(socket.id);
    if (code) socket.to(code).emit('game:input', { player: socket.id, ...data });
  });

  socket.on('game:state', (data) => {
    const code = playerRooms.get(socket.id);
    if (code) socket.to(code).emit('game:state', data);
  });

  socket.on('game:roundEnd', (data) => {
    const code = playerRooms.get(socket.id);
    const room = rooms.get(code);
    if (!room || !room.gameState) return;
    if (data.winner >= 0) room.gameState.wins[data.winner]++;
    room.gameState.round++;
    io.to(code).emit('game:roundResult', {
      winner: data.winner, wins: room.gameState.wins,
      round: room.gameState.round, stats: data.stats
    });
  });

  socket.on('game:matchEnd', (data) => {
    const code = playerRooms.get(socket.id);
    const room = rooms.get(code);
    if (room) { io.to(code).emit('game:matchResult', data); room.started = false; }
  });

  socket.on('chat:emote', (data) => {
    const code = playerRooms.get(socket.id);
    if (code) socket.to(code).emit('chat:emote', { player: socket.id, emote: data.emote });
  });

  socket.on('room:leave', () => leaveCurrentRoom(socket));

  socket.on('disconnect', () => {
    console.log(`- ${socket.id}`);
    removeFromQueue(socket.id);
    leaveCurrentRoom(socket);
  });

  function leaveCurrentRoom(sock) {
    const code = playerRooms.get(sock.id);
    if (!code) return;
    const room = rooms.get(code);
    playerRooms.delete(sock.id);
    sock.leave(code);
    if (!room) return;
    if (room.host.id === sock.id) {
      io.to(code).emit('room:closed', { reason: 'Host left' });
      cleanupRoom(code);
    } else if (room.guest && room.guest.id === sock.id) {
      room.guest = null; room.started = false;
      broadcastRoomState(code);
      room.botTimer = setTimeout(() => {
        if (room && !room.guest && !room.started) {
          room.guest = { id: 'bot', name: '🤖 Bot', color: '#44aaff', hat: '', isBot: true };
          broadcastRoomState(code);
        }
      }, BOT_TIMEOUT_ROOM);
    }
  }

  socket.emit('server:info', { players: io.engine.clientsCount, rooms: rooms.size, queue: matchQueue.length });
});

// Broadcast stats every 3s
setInterval(() => {
  io.emit('server:info', { players: io.engine.clientsCount, rooms: rooms.size, queue: matchQueue.length });
}, 3000);

// Cleanup stale rooms
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (now - room.createdAt > 30 * 60 * 1000) {
      io.to(code).emit('room:closed', { reason: 'Expired' });
      cleanupRoom(code);
    }
  }
}, 60000);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`🏗️ Crane Wars on :${PORT}`));
