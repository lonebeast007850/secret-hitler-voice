const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const { PHASES, SecretHitlerRoom, generateRoomCode } = require('./src/gameEngine');
const { nextBotName, stepBots } = require('./src/botAI');

const PORT = Number(process.env.PORT || 3000);
const VOTE_REVEAL_MS = 3400;
const BOT_STEP_MS = 950;

const app = express();
app.set('trust proxy', 1);
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  pingInterval: 15000,
  pingTimeout: 20000,
});

app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, rooms: rooms.size, uptimeSec: Math.round(process.uptime()) });
});

app.get('/api/ice-config', (_req, res) => {
  const iceServers = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ];
  if (process.env.TURN_URL) {
    iceServers.push({
      urls: process.env.TURN_URL,
      username: process.env.TURN_USER || '',
      credential: process.env.TURN_CREDENTIAL || '',
    });
  }
  res.json({ iceServers });
});

const rooms = new Map(); // code -> { room: SecretHitlerRoom, voteTimer, botTimer, lastActiveAt, lastNudgeAt }
const socketContext = new Map(); // socket.id -> { roomCode, playerId }

function createUniqueRoom() {
  let code = generateRoomCode();
  while (rooms.has(code)) {
    code = generateRoomCode();
  }
  const entry = {
    room: new SecretHitlerRoom(code),
    voteTimer: null,
    botTimer: null,
    lastActiveAt: Date.now(),
    lastNudgeAt: 0,
  };
  rooms.set(code, entry);
  return entry;
}

function broadcastRoomState(entry) {
  entry.lastActiveAt = Date.now();
  const { room } = entry;
  for (const player of room.players) {
    if (!player.isBot && player.connected && player.socketId) {
      io.to(player.socketId).emit('room:state', room.getViewFor(player.id));
    }
  }
  scheduleAutomation(entry);
}

function scheduleAutomation(entry) {
  const { room } = entry;

  if (entry.voteTimer) {
    clearTimeout(entry.voteTimer);
    entry.voteTimer = null;
  }
  if (entry.botTimer) {
    clearTimeout(entry.botTimer);
    entry.botTimer = null;
  }

  if (room.phase === PHASES.VOTE_REVEAL) {
    entry.voteTimer = setTimeout(() => {
      entry.voteTimer = null;
      if (room.phase === PHASES.VOTE_REVEAL) {
        room.resolveVoteReveal();
        broadcastRoomState(entry);
      }
    }, VOTE_REVEAL_MS);
    return;
  }

  if (room.phase !== PHASES.LOBBY && room.phase !== PHASES.GAME_OVER) {
    const hasBots = room.players.some((p) => p.isBot);
    if (hasBots) {
      entry.botTimer = setTimeout(() => {
        entry.botTimer = null;
        try {
          if (stepBots(room)) {
            broadcastRoomState(entry);
          }
        } catch (err) {
          console.error('[BotAI] step error:', err.message);
        }
      }, BOT_STEP_MS);
    }
  }
}

function getContext(socket) {
  const ctx = socketContext.get(socket.id);
  if (!ctx) throw new Error('Not currently in a room.');
  const entry = rooms.get(ctx.roomCode);
  if (!entry) throw new Error('Room no longer exists.');
  return { entry, room: entry.room, playerId: ctx.playerId };
}

function leaveCurrentRoom(socket, intentional = false) {
  const ctx = socketContext.get(socket.id);
  if (!ctx) return;
  socketContext.delete(socket.id);
  socket.leave(ctx.roomCode);

  const entry = rooms.get(ctx.roomCode);
  if (!entry) return;
  const { room } = entry;

  // Notify voice peers immediately
  socket.to(ctx.roomCode).emit('voice:peer-left', {
    socketId: socket.id,
    playerId: ctx.playerId,
  });

  if (intentional && room.phase === PHASES.LOBBY) {
    room.removePlayer(ctx.playerId);
  } else {
    room.removePlayer(ctx.playerId);
  }

  const anyHumanLeft = room.players.some((p) => !p.isBot && p.connected);
  if (!anyHumanLeft && room.phase === PHASES.LOBBY) {
    if (entry.voteTimer) clearTimeout(entry.voteTimer);
    if (entry.botTimer) clearTimeout(entry.botTimer);
    rooms.delete(ctx.roomCode);
    return;
  }

  broadcastRoomState(entry);
}

io.on('connection', (socket) => {
  socket.on('room:create', ({ name }, ack) => {
    try {
      leaveCurrentRoom(socket, true);
      const entry = createUniqueRoom();
      const { player } = entry.room.addPlayer({ name, socketId: socket.id });
      socketContext.set(socket.id, { roomCode: entry.room.code, playerId: player.id });
      socket.join(entry.room.code);

      ack?.({
        ok: true,
        roomCode: entry.room.code,
        playerId: player.id,
        token: player.token,
      });
      broadcastRoomState(entry);
    } catch (err) {
      ack?.({ ok: false, error: err.message });
    }
  });

  socket.on('room:join', ({ roomCode, name, token }, ack) => {
    try {
      const code = String(roomCode || '').trim().toUpperCase();
      const entry = rooms.get(code);
      if (!entry) {
        throw new Error(`Room "${code}" not found. Double-check the 5-letter code.`);
      }

      leaveCurrentRoom(socket, true);
      const { player, reconnected } = entry.room.addPlayer({
        name,
        socketId: socket.id,
        token: token || null,
      });

      socketContext.set(socket.id, { roomCode: entry.room.code, playerId: player.id });
      socket.join(entry.room.code);

      ack?.({
        ok: true,
        roomCode: entry.room.code,
        playerId: player.id,
        token: player.token,
        reconnected,
      });
      broadcastRoomState(entry);
    } catch (err) {
      ack?.({ ok: false, error: err.message });
    }
  });

  socket.on('room:leave', (_payload, ack) => {
    leaveCurrentRoom(socket, true);
    ack?.({ ok: true });
  });

  socket.on('lobby:add-bot', (_payload, ack) => {
    try {
      const { entry, room, playerId } = getContext(socket);
      if (playerId !== room.hostId) throw new Error('Only the host can add bots.');
      const botName = nextBotName(room.players);
      room.addPlayer({ name: botName, socketId: null, isBot: true });
      broadcastRoomState(entry);
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err.message });
    }
  });

  socket.on('lobby:fill-bots', (_payload, ack) => {
    try {
      const { entry, room, playerId } = getContext(socket);
      if (playerId !== room.hostId) throw new Error('Only the host can fill seats with bots.');
      if (room.phase !== PHASES.LOBBY) throw new Error('Can only add bots in lobby.');
      while (room.players.length < 5) {
        const botName = nextBotName(room.players);
        room.addPlayer({ name: botName, socketId: null, isBot: true });
      }
      broadcastRoomState(entry);
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err.message });
    }
  });

  socket.on('lobby:set-avatar', ({ avatarId }, ack) => {
    try {
      const { entry, room, playerId } = getContext(socket);
      room.setPlayerAvatar(playerId, avatarId);
      broadcastRoomState(entry);
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err.message });
    }
  });

  socket.on('lobby:remove-bot', ({ botId }, ack) => {
    try {
      const { entry, room, playerId } = getContext(socket);
      if (playerId !== room.hostId) throw new Error('Only the host can remove bots.');
      if (room.phase !== PHASES.LOBBY) throw new Error('Can only remove bots in lobby.');
      const target = room.getPlayer(botId);
      if (!target || !target.isBot) throw new Error('Target is not a bot.');
      room.removePlayer(botId);
      broadcastRoomState(entry);
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err.message });
    }
  });

  socket.on('lobby:settings', (partial, ack) => {
    try {
      const { entry, room, playerId } = getContext(socket);
      room.updateSettings(playerId, partial || {});
      broadcastRoomState(entry);
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err.message });
    }
  });

  socket.on('game:start', (_payload, ack) => {
    try {
      const { entry, room, playerId } = getContext(socket);
      room.startGame(playerId);
      broadcastRoomState(entry);
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err.message });
    }
  });

  socket.on('game:rematch', (_payload, ack) => {
    try {
      const { entry, room, playerId } = getContext(socket);
      room.resetToLobby(playerId);
      broadcastRoomState(entry);
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err.message });
    }
  });

  socket.on('game:nominate', ({ targetId }, ack) => {
    try {
      const { entry, room, playerId } = getContext(socket);
      room.nominateChancellor(playerId, targetId);
      broadcastRoomState(entry);
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err.message });
    }
  });

  socket.on('game:vote', ({ vote }, ack) => {
    try {
      const { entry, room, playerId } = getContext(socket);
      room.castVote(playerId, vote);
      broadcastRoomState(entry);
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err.message });
    }
  });

  socket.on('game:president-discard', ({ cardIndex }, ack) => {
    try {
      const { entry, room, playerId } = getContext(socket);
      room.presidentDiscard(playerId, Number(cardIndex));
      broadcastRoomState(entry);
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err.message });
    }
  });

  socket.on('game:chancellor-enact', ({ cardIndex }, ack) => {
    try {
      const { entry, room, playerId } = getContext(socket);
      room.chancellorEnact(playerId, Number(cardIndex));
      broadcastRoomState(entry);
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err.message });
    }
  });

  socket.on('game:propose-veto', (_payload, ack) => {
    try {
      const { entry, room, playerId } = getContext(socket);
      room.proposeVeto(playerId);
      broadcastRoomState(entry);
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err.message });
    }
  });

  socket.on('game:respond-veto', ({ approve }, ack) => {
    try {
      const { entry, room, playerId } = getContext(socket);
      room.respondVeto(playerId, Boolean(approve));
      broadcastRoomState(entry);
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err.message });
    }
  });

  socket.on('game:peek-done', (_payload, ack) => {
    try {
      const { entry, room, playerId } = getContext(socket);
      room.finishPolicyPeek(playerId);
      broadcastRoomState(entry);
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err.message });
    }
  });

  socket.on('game:investigate', ({ targetId }, ack) => {
    try {
      const { entry, room, playerId } = getContext(socket);
      room.investigatePlayer(playerId, targetId);
      broadcastRoomState(entry);
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err.message });
    }
  });

  socket.on('game:investigate-done', (_payload, ack) => {
    try {
      const { entry, room, playerId } = getContext(socket);
      room.finishInvestigation(playerId);
      broadcastRoomState(entry);
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err.message });
    }
  });

  socket.on('game:special-election', ({ targetId }, ack) => {
    try {
      const { entry, room, playerId } = getContext(socket);
      room.callSpecialElection(playerId, targetId);
      broadcastRoomState(entry);
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err.message });
    }
  });

  socket.on('game:execute', ({ targetId }, ack) => {
    try {
      const { entry, room, playerId } = getContext(socket);
      room.executePlayer(playerId, targetId);
      broadcastRoomState(entry);
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err.message });
    }
  });

  socket.on('game:claim', ({ claim }, ack) => {
    try {
      const { entry, room, playerId } = getContext(socket);
      room.submitClaim(playerId, claim);
      broadcastRoomState(entry);
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err.message });
    }
  });

  socket.on('game:end-term', (_payload, ack) => {
    try {
      const { entry, room, playerId } = getContext(socket);
      room.endTerm(playerId);
      broadcastRoomState(entry);
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err.message });
    }
  });

  socket.on('game:nudge', (_payload, ack) => {
    try {
      const { entry, room, playerId } = getContext(socket);
      const now = Date.now();
      if (now - entry.lastNudgeAt < 8000) {
        throw new Error('Wait a few seconds before nudging again.');
      }
      entry.lastNudgeAt = now;
      const sender = room.getPlayer(playerId);
      io.to(room.code).emit('game:nudged', {
        byName: sender ? sender.name : 'A delegate',
        phase: room.phase,
      });
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err.message });
    }
  });

  socket.on('chat:send', ({ text }, ack) => {
    try {
      const { entry, room, playerId } = getContext(socket);
      const msg = room.addChat(playerId, text);
      if (msg) {
        io.to(room.code).emit('chat:new', msg);
      }
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err.message });
    }
  });

  // ── WebRTC Voice Signaling (Audio-Only Mesh) ──
  socket.on('voice:join', ({ muted = false, deafened = false, micAvailable = true } = {}, ack) => {
    try {
      const { entry, room, playerId } = getContext(socket);
      room.updateVoiceState(playerId, {
        joined: true,
        muted: Boolean(muted),
        deafened: Boolean(deafened),
        micAvailable: Boolean(micAvailable),
      });

      const activePeers = room.players
        .filter((p) => !p.isBot && p.connected && p.voice.joined && p.socketId && p.socketId !== socket.id)
        .map((p) => ({
          playerId: p.id,
          socketId: p.socketId,
          name: p.name,
        }));

      const selfPlayer = room.getPlayer(playerId);
      socket.to(room.code).emit('voice:peer-joined', {
        playerId,
        socketId: socket.id,
        name: selfPlayer ? selfPlayer.name : 'Delegate',
      });

      broadcastRoomState(entry);
      ack?.({ ok: true, peers: activePeers });
    } catch (err) {
      ack?.({ ok: false, error: err.message });
    }
  });

  socket.on('voice:leave', (_payload, ack) => {
    try {
      const { entry, room, playerId } = getContext(socket);
      room.updateVoiceState(playerId, { joined: false });
      socket.to(room.code).emit('voice:peer-left', {
        socketId: socket.id,
        playerId,
      });
      broadcastRoomState(entry);
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err.message });
    }
  });

  socket.on('voice:state', (voicePatch, ack) => {
    try {
      const { room, playerId } = getContext(socket);
      const updated = room.updateVoiceState(playerId, voicePatch || {});
      if (updated) {
        io.to(room.code).emit('voice:state-update', {
          playerId,
          voice: { ...updated },
        });
      }
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err.message });
    }
  });

  socket.on('voice:signal', ({ targetSocketId, description, candidate }) => {
    try {
      const { room, playerId } = getContext(socket);
      const targetCtx = socketContext.get(targetSocketId);
      if (!targetCtx || targetCtx.roomCode !== room.code) return;

      io.to(targetSocketId).emit('voice:signal', {
        fromSocketId: socket.id,
        fromPlayerId: playerId,
        description: description || null,
        candidate: candidate || null,
      });
    } catch {
      // Ignore signaling from disconnected sockets
    }
  });

  socket.on('disconnect', () => {
    leaveCurrentRoom(socket, false);
  });
});

// Clean up stale abandoned rooms every 10 minutes
setInterval(() => {
  const cutoff = Date.now() - 45 * 60 * 1000;
  for (const [code, entry] of rooms.entries()) {
    const anyConnected = entry.room.players.some((p) => !p.isBot && p.connected);
    if (!anyConnected && entry.lastActiveAt < cutoff) {
      if (entry.voteTimer) clearTimeout(entry.voteTimer);
      if (entry.botTimer) clearTimeout(entry.botTimer);
      rooms.delete(code);
    }
  }
}, 10 * 60 * 1000);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Secret Hitler Voice Table running at http://localhost:${PORT}`);
});
