const http = require('http');
const { WebSocketServer } = require('ws');

// Simple in-memory room store
const rooms = {};

function getOrCreateRoom(code) {
  if (!rooms[code]) {
    rooms[code] = { players: {}, started: false, event: 'sprint', dist: 100, difficulty: 'medium' };
  }
  return rooms[code];
}

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('Silas Tippie Trackathon Server Running');
});

const wss = new WebSocketServer({ server });

wss.on('connection', (ws, req) => {
  let myId = null;
  let myRoom = null;
  let myCode = null;

  // Extract room code from URL: /room/ABCD
  const url = req.url || '';
  const match = url.match(/\/([A-Z0-9]{4})$/i);
  if (match) {
    myCode = match[1].toUpperCase();
    myRoom = getOrCreateRoom(myCode);
  }

  ws.on('message', (raw) => {
    let data;
    try { data = JSON.parse(raw); } catch { return; }
    if (!myRoom) return;

    switch (data.type) {
      case 'join': {
        myId = data.id;
        myRoom.players[myId] = {
          id: myId, name: data.name || 'Player',
          char: data.char || 'Silas Tippie', color: data.color || '#1c2b4a',
          ready: false, distance: 0, finished: false, finishTime: null, ws
        };
        broadcast(myRoom, { type: 'player_list', players: sanitizePlayers(myRoom) });
        break;
      }
      case 'ready': {
        if (myRoom.players[data.id]) myRoom.players[data.id].ready = true;
        if (data.event) myRoom.event = data.event;
        if (data.dist) myRoom.dist = data.dist;
        if (data.difficulty) myRoom.difficulty = data.difficulty;
        broadcast(myRoom, { type: 'player_list', players: sanitizePlayers(myRoom) });
        const all = Object.values(myRoom.players);
        if (all.length >= 2 && all.every(p => p.ready) && !myRoom.started) {
          myRoom.started = true;
          broadcast(myRoom, { type: 'start_countdown', event: myRoom.event, dist: myRoom.dist, difficulty: myRoom.difficulty });
        }
        break;
      }
      case 'force_start': {
        if (!myRoom.started) {
          myRoom.started = true;
          if (data.event) myRoom.event = data.event;
          if (data.dist) myRoom.dist = data.dist;
          if (data.difficulty) myRoom.difficulty = data.difficulty;
          broadcast(myRoom, { type: 'start_countdown', event: myRoom.event, dist: myRoom.dist, difficulty: myRoom.difficulty });
        }
        break;
      }
      case 'position': {
        if (myRoom.players[data.id]) {
          myRoom.players[data.id].distance = data.distance;
          myRoom.players[data.id].finished = data.finished;
          myRoom.players[data.id].finishTime = data.finishTime;
        }
        broadcastExcept(myRoom, ws, raw.toString());
        break;
      }
      case 'taunt': {
        broadcast(myRoom, data);
        break;
      }
      case 'reset': {
        Object.values(myRoom.players).forEach(p => {
          p.ready = false; p.distance = 0; p.finished = false; p.finishTime = null;
        });
        myRoom.started = false;
        broadcast(myRoom, { type: 'reset' });
        broadcast(myRoom, { type: 'player_list', players: sanitizePlayers(myRoom) });
        break;
      }
    }
  });

  ws.on('close', () => {
    if (!myRoom || !myId) return;
    const leftName = myRoom.players[myId]?.name;
    delete myRoom.players[myId];
    broadcast(myRoom, { type: 'player_left', id: myId, name: leftName });
    broadcast(myRoom, { type: 'player_list', players: sanitizePlayers(myRoom) });
    // Clean up empty rooms
    if (Object.keys(myRoom.players).length === 0) delete rooms[myCode];
  });

  ws.on('error', () => {});
});

function sanitizePlayers(room) {
  return Object.values(room.players).map(({ ws: _, ...p }) => p);
}

function broadcast(room, obj) {
  const msg = JSON.stringify(obj);
  Object.values(room.players).forEach(p => {
    if (p.ws && p.ws.readyState === 1) p.ws.send(msg);
  });
}

function broadcastExcept(room, exclude, msg) {
  Object.values(room.players).forEach(p => {
    if (p.ws && p.ws !== exclude && p.ws.readyState === 1) p.ws.send(msg);
  });
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server running on port ${PORT}`));
