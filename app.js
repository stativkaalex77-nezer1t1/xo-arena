const $ = (id) => document.getElementById(id);
let piUser = null, accessToken = null, socket = null, currentRoom = null, myMark = null, isLoggingIn = false;
let roomState = { board: Array(9).fill(null), turn: 'X', status: 'waiting', players: [], winner: null, winLine: null };

let toastTimer = null;
const toast = (message) => {
  const el = $('toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
};
function setStatus(message) { $('status').textContent = message; }

function render() {
  const winSet = new Set(roomState.winLine || []);
  document.querySelectorAll('.cell').forEach((cell, i) => {
    cell.textContent = roomState.board[i] || '';
    cell.disabled = !currentRoom || roomState.status !== 'playing' || Boolean(roomState.board[i]) || roomState.turn !== myMark;
    cell.classList.toggle('win', winSet.has(i));
  });
  $('turn-badge').textContent = roomState.status === 'finished' ? 'DONE' : (currentRoom ? `${roomState.turn} TURN` : '—');
  $('game-title').textContent = roomState.status === 'finished'
    ? (roomState.winner === 'draw' ? 'It’s a draw' : `${roomState.winner} wins!`)
    : currentRoom
      ? (roomState.status === 'waiting' ? 'Waiting for a friend' : 'Match in progress')
      : 'Your move starts here';
  $('room-code').textContent = currentRoom || '— — — — — —';
  if (roomState.status === 'playing') setStatus(roomState.turn === myMark ? 'Your turn. Make your move.' : 'Opponent’s turn.');
  if (roomState.status === 'finished') setStatus(roomState.winner === 'draw' ? 'Nobody wins this round.' : `Player ${roomState.winner} wins the round.`);
}

function connect() {
  if (socket) return socket;
  socket = io({ transports: ['websocket', 'polling'] });
  socket.on('connect', () => { $('connection').textContent = 'Connected'; });
  socket.on('disconnect', () => { $('connection').textContent = 'Offline'; });
  socket.on('room:update', (room) => {
    roomState = room;
    const me = room.players.find(p => p.username === piUser?.username);
    if (me) myMark = me.mark;
    render();
  });
  return socket;
}

async function login() {
  if (isLoggingIn) return;
  if (!window.Pi) { toast('Open this app through Pi Sandbox or Pi Browser to sign in.'); return; }
  isLoggingIn = true;
  try {
    const auth = await Pi.authenticate(['username'], (payment) => console.warn('Incomplete payment:', payment));
    accessToken = auth.accessToken;
    const response = await fetch('/api/auth/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accessToken })
    });
    const verified = await response.json();
    if (!response.ok) throw new Error(verified.error || 'Pi sign-in verification failed');
    piUser = { username: verified.username, uid: verified.uid };
    $('player-name').textContent = `@${verified.username}`;
    $('login').textContent = 'Signed in';
    $('login').disabled = true;
    connect();
    toast(`Welcome, ${verified.username}`);
  } catch (error) {
    toast(error.message || 'Pi sign-in cancelled');
  } finally {
    isLoggingIn = false;
  }
}

function requireLogin() {
  if (!piUser || !accessToken) { toast('Sign in with Pi first.'); return false; }
  return true;
}

$('login').addEventListener('click', login);
$('create-room').addEventListener('click', () => {
  if (!requireLogin()) return;
  connect().emit('room:create', { accessToken }, (result) => {
    if (!result) return toast('No response from server.');
    if (result.error) return toast(result.error);
    currentRoom = result.room.code;
    myMark = 'X';
    roomState = result.room;
    render();
    toast('Room created. Invite a friend!');
  });
});
$('join-room').addEventListener('click', () => {
  if (!requireLogin()) return;
  const code = $('join-code').value.trim().toUpperCase();
  if (!code) return toast('Enter a room code.');
  connect().emit('room:join', { code, accessToken }, (result) => {
    if (!result) return toast('No response from server.');
    if (result.error) return toast(result.error);
    currentRoom = result.room.code;
    myMark = result.mark || 'O';
    roomState = result.room;
    render();
    $('join-code').value = '';
  });
});
document.querySelectorAll('.cell').forEach(cell => cell.addEventListener('click', () => {
  if (!currentRoom || !requireLogin()) return;
  connect().emit('game:move', { code: currentRoom, index: Number(cell.dataset.index) }, (result) => {
    if (result?.error) toast(result.error);
  });
}));
$('copy-link').addEventListener('click', async () => {
  if (!currentRoom) return toast('Create or join a room first.');
  const url = new URL(location.href);
  url.searchParams.set('room', currentRoom);
  try { await navigator.clipboard.writeText(url.toString()); toast('Invite link copied.'); }
  catch { toast(`Share room code: ${currentRoom}`); }
});
$('new-game').addEventListener('click', () => {
  if (currentRoom && socket) socket.emit('room:leave', { code: currentRoom });
  currentRoom = null;
  myMark = null;
  roomState = { board: Array(9).fill(null), turn: 'X', status: 'waiting', players: [], winner: null, winLine: null };
  render();
  setStatus('Create a room or join a friend.');
});
window.addEventListener('load', () => {
  const invitedRoom = new URLSearchParams(location.search).get('room');
  if (invitedRoom) {
    $('join-code').value = invitedRoom.toUpperCase();
    setStatus(`You’ve been invited to room ${invitedRoom.toUpperCase()}. Sign in and tap Join.`);
  }
  if (window.Pi) $('connection').textContent = 'Pi SDK ready';
  render();
});
