require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: false } });
const PORT = process.env.PORT || 3000;
const PI_API_BASE = 'https://api.minepi.com/v2';

app.use(express.json({ limit: '16kb' }));

app.use((req, res, next) => {
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' https://sdk.minepi.com https://cdn.socket.io; style-src 'self' 'unsafe-inline'; connect-src 'self' https://api.minepi.com https://socialchain.app wss: ws:; frame-ancestors 'self' https://*.pinet.com https://*.minepi.com; img-src 'self' data:; object-src 'none'; base-uri 'self'"
  );
  next();
});
app.use(express.static('public'));

const verifiedTokens = new Map();
const WIN_LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6]
];

app.post('/api/auth/verify', async (req, res) => {
  const { accessToken } = req.body || {};
  if (!accessToken || typeof accessToken !== 'string') {
    return res.status(400).json({ error: 'Missing access token' });
  }
  try {
    const response = await fetch(`${PI_API_BASE}/me`, {
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    const text = await response.text();
    let data = {};
    try { data = JSON.parse(text); } catch { data = {}; }

    if (!response.ok || !data.uid || !data.username) {
      return res.status(401).json({ error: 'Pi identity verification failed' });
    }

    verifiedTokens.set(accessToken, {
      uid: data.uid,
      username: data.username,
      expiresAt: Date.now() + 1000 * 60 * 60
    });

    res.json({ uid: data.uid, username: data.username });
  } catch (error) {
    console.error('Pi verification error:', error.message);
    res.status(502).json({ error: 'Could not reach Pi Platform API' });
  }
});

const rooms = new Map();
function newCode() { return Math.random().toString(36).slice(2, 8).toUpperCase(); }
function winningLineOf(b) {
  for (const line of WIN_LINES) {
    const [a, c, d] = line;
    if (b[a] && b[a] === b[c] && b[a] === b[d]) return line;
  }
  return null;
}
function winnerOf(b) {
  const line = winningLineOf(b);
  if (line) return b[line[0]];
  return b.every(Boolean) ? 'draw' : null;
}
function publicRoom(room) {
  const winLine = winningLineOf(room.board);
  return {
    code: room.code,
    players: room.players.map(p => ({ username: p.username, mark: p.mark })),
    board: room.board,
    turn: room.turn,
    status: room.status,
    winner: room.winner,
    winLine
  };
}
function getAuthedUser(token) {
  if (!token) return null;
  const entry = verifiedTokens.get(token);
  if (!entry || entry.expiresAt < Date.now()) {
    verifiedTokens.delete(token);
    return null;
  }
  return entry;
}

io.on('connection', socket => {
  socket.on('room:create', ({ accessToken } = {}, done = () => {}) => {
    const user = getAuthedUser(accessToken);
    if (!user) return done({ error: 'Sign in with Pi first.' });

    let code;
    do { code = newCode(); } while (rooms.has(code));

    const room = {
      code,
      players: [{ id: socket.id, uid: user.uid, username: user.username, mark: 'X' }],
      board: Array(9).fill(null),
      turn: 'X',
      status: 'waiting',
      winner: null
    };
    rooms.set(code, room);
    socket.join(code);
    done({ room: publicRoom(room) });
  });

  socket.on('room:join', ({ code, accessToken } = {}, done = () => {}) => {
    const user = getAuthedUser(accessToken);
    if (!user) return done({ error: 'Sign in with Pi first.' });

    const room = rooms.get(String(code || '').toUpperCase());
    if (!room) return done({ error: 'Room not found.' });

    const existing = room.players.find(p => p.uid === user.uid);
    if (existing) {
      existing.id = socket.id;
      socket.join(room.code);
      io.to(room.code).emit('room:update', publicRoom(room));
      return done({ room: publicRoom(room), mark: existing.mark });
    }

    if (room.players.length >= 2) return done({ error: 'Room is full.' });
    room.players.push({ id: socket.id, uid: user.uid, username: user.username, mark: 'O' });
    room.status = 'playing';
    socket.join(room.code);
    io.to(room.code).emit('room:update', publicRoom(room));
    done({ room: publicRoom(room), mark: 'O' });
  });

  socket.on('game:move', ({ code, index } = {}, done = () => {}) => {
    const room = rooms.get(String(code || '').toUpperCase());
    if (!room || room.status !== 'playing') return done({ error: 'Game is not active.' });
    const player = room.players.find(p => p.id === socket.id);
    if (!player || player.mark !== room.turn || !Number.isInteger(index) || index < 0 || index > 8 || room.board[index]) {
      return done({ error: 'Invalid move.' });
    }
    room.board[index] = player.mark;
    room.winner = winnerOf(room.board);
    room.status = room.winner ? 'finished' : 'playing';
    if (!room.winner) room.turn = room.turn === 'X' ? 'O' : 'X';
    io.to(room.code).emit('room:update', publicRoom(room));
    done({ ok: true });
  });

  socket.on('room:leave', ({ code } = {}) => {
    const room = rooms.get(String(code || '').toUpperCase());
    if (!room) return;
    room.players = room.players.filter(p => p.id !== socket.id);
    if (!room.players.length) {
      rooms.delete(room.code);
    } else {
      room.players[0].mark = 'X';
      room.status = 'waiting';
      room.board = Array(9).fill(null);
      room.turn = 'X';
      room.winner = null;
      io.to(room.code).emit('room:update', publicRoom(room));
    }
    socket.leave(room.code);
  });

  socket.on('disconnect', () => {
    for (const [code, room] of rooms) {
      const before = room.players.length;
      room.players = room.players.filter(p => p.id !== socket.id);
      if (before !== room.players.length) {
        if (!room.players.length) {
          rooms.delete(code);
        } else {
          room.players[0].mark = 'X';
          room.status = 'waiting';
          room.board = Array(9).fill(null);
          room.turn = 'X';
          room.winner = null;
          io.to(code).emit('room:update', publicRoom(room));
        }
      }
    }
  });
});

server.listen(PORT, '0.0.0.0', () => console.log(`Pi Tic-Tac-Toe listening on http://localhost:${PORT}`));
