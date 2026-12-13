const crypto = require('crypto');

const PHASES = {
  LOBBY: 'LOBBY',
  NOMINATE_CHANCELLOR: 'NOMINATE_CHANCELLOR',
  VOTING: 'VOTING',
  VOTE_REVEAL: 'VOTE_REVEAL',
  LEGISLATIVE_PRESIDENT: 'LEGISLATIVE_PRESIDENT',
  LEGISLATIVE_CHANCELLOR: 'LEGISLATIVE_CHANCELLOR',
  VETO_CONFIRM: 'VETO_CONFIRM',
  EXECUTIVE_PEEK: 'EXECUTIVE_PEEK',
  EXECUTIVE_INVESTIGATE: 'EXECUTIVE_INVESTIGATE',
  EXECUTIVE_INVESTIGATE_RESULT: 'EXECUTIVE_INVESTIGATE_RESULT',
  EXECUTIVE_SPECIAL_ELECTION: 'EXECUTIVE_SPECIAL_ELECTION',
  EXECUTIVE_EXECUTE: 'EXECUTIVE_EXECUTE',
  TERM_END: 'TERM_END',
  GAME_OVER: 'GAME_OVER',
};

const VALID_PRES_CLAIMS = ['3F', '2F1L', '1F2L', '3L'];
const VALID_CHANC_CLAIMS = ['2F', '1F1L', '2L'];

const ROLE_CONFIG = {
  5: { liberals: 3, fascists: 1, hitlerKnowsFascists: true },
  6: { liberals: 4, fascists: 1, hitlerKnowsFascists: true },
  7: { liberals: 4, fascists: 2, hitlerKnowsFascists: false },
  8: { liberals: 5, fascists: 2, hitlerKnowsFascists: false },
  9: { liberals: 5, fascists: 3, hitlerKnowsFascists: false },
  10: { liberals: 6, fascists: 3, hitlerKnowsFascists: false },
};

const FASCIST_POWERS = {
  small: [null, null, 'peek', 'execute', 'execute', null],
  medium: [null, 'investigate', 'special_election', 'execute', 'execute', null],
  large: ['investigate', 'investigate', 'special_election', 'execute', 'execute', null],
};

function getBoardTier(playerCount) {
  if (playerCount <= 6) return 'small';
  if (playerCount <= 8) return 'medium';
  return 'large';
}

function secureShuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function createPolicyDeck() {
  return secureShuffle([
    ...Array(6).fill('liberal'),
    ...Array(11).fill('fascist'),
  ]);
}

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i += 1) {
    code += chars[crypto.randomInt(0, chars.length)];
  }
  return code;
}

function generateId(prefix = 'p') {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

/**
 * Checks whether President claim, Chancellor claim, and enacted policy are
 * mathematically contradictory (a classic Secret Hitler "conflict"!).
 */
function detectClaimConflict(presClaim, chancClaim, outcome) {
  const allowedChancFromPres = {
    '3F': ['2F'],
    '2F1L': ['2F', '1F1L'],
    '1F2L': ['1F1L', '2L'],
    '3L': ['2L'],
  };

  if (presClaim && chancClaim) {
    const allowed = allowedChancFromPres[presClaim] || [];
    if (!allowed.includes(chancClaim)) return true;
  }
  if (outcome === 'liberal') {
    if (presClaim === '3F') return true;
    if (chancClaim === '2F') return true;
  }
  if (outcome === 'fascist') {
    if (presClaim === '3L') return true;
    if (chancClaim === '2L') return true;
  }
  return false;
}

class SecretHitlerRoom {
  constructor(code) {
    this.code = code;
    this.createdAt = Date.now();
    this.hostId = null;
    this.players = [];
    this.settings = {
      autoMuteDead: true,
      legislativeSilence: false,
      shuffleSeats: true,
      manualEndTerm: true, // Debate & Claim phase before next nomination
    };

    this.phase = PHASES.LOBBY;
    this.initialPlayerCount = 0;
    this.liberalPolicies = 0;
    this.fascistPolicies = 0;
    this.electionTracker = 0;
    this.drawPile = [];
    this.discardPile = [];

    this.regularPresidentIndex = 0;
    this.presidentIndex = 0;
    this.isSpecialElection = false;
    this.chancellorCandidateId = null;
    this.chancellorId = null;
    this.lastElectedPresidentId = null;
    this.lastElectedChancellorId = null;

    this.votes = {};
    this.lastVoteResult = null;
    this.presidentHand = [];
    this.chancellorHand = [];
    this.vetoRejectedThisTurn = false;

    this.peekCards = [];
    this.pendingInvestigation = null;
    this.investigationHistory = {};

    this.currentTermRecord = null;
    this.roundHistory = []; // Full visual Vote & Claim Matrix history
    this.lastPolicyBanner = null; // { policy: 'liberal'|'fascist', chaos: boolean, ts }

    this.winner = null;
    this.winReason = '';
    this.roundNumber = 0;
    this.logs = [];
    this.chat = [];
    this.lastActionEvent = null;
  }

  addLog(type, text, details = null) {
    const entry = { id: generateId('log'), ts: Date.now(), type, text, details };
    this.logs.push(entry);
    if (this.logs.length > 140) this.logs.shift();
    return entry;
  }

  addChat(playerId, rawText) {
    const player = this.getPlayer(playerId);
    if (!player) throw new Error('Player not found.');
    const text = String(rawText || '').trim().slice(0, 280);
    if (!text) return null;
    const msg = {
      id: generateId('msg'),
      ts: Date.now(),
      senderId: player.id,
      senderName: player.name,
      alive: player.alive,
      text,
    };
    this.chat.push(msg);
    if (this.chat.length > 120) this.chat.shift();
    return msg;
  }

  getPlayer(id) {
    return this.players.find((p) => p.id === id) || null;
  }

  getPlayerByToken(token) {
    return this.players.find((p) => p.token === token) || null;
  }

  getPlayerBySocket(socketId) {
    return this.players.find((p) => p.socketId === socketId) || null;
  }

  getAlivePlayers() {
    return this.players.filter((p) => p.alive);
  }

  getCurrentPresident() {
    return this.players[this.presidentIndex] || null;
  }

  pickUnusedAvatar() {
    const used = new Set(this.players.map((p) => p.avatarId));
    for (let i = 0; i < 12; i += 1) {
      if (!used.has(i)) return i;
    }
    return this.players.length % 12;
  }

  addPlayer({ name, socketId, token = null, isBot = false, avatarId = null }) {
    const cleanName = String(name || '').trim().slice(0, 22);
    if (!cleanName) throw new Error('Please enter a display name.');

    if (token) {
      const existing = this.getPlayerByToken(token);
      if (existing) {
        existing.socketId = socketId;
        existing.connected = true;
        if (cleanName && this.phase === PHASES.LOBBY) existing.name = cleanName;
        return { player: existing, reconnected: true };
      }
    }

    if (this.phase !== PHASES.LOBBY) {
      throw new Error('Game is already in progress. Only seated delegates can reconnect.');
    }
    if (this.players.length >= 10) {
      throw new Error('Table is full (maximum 10 delegates).');
    }

    let finalName = cleanName;
    let suffix = 2;
    while (this.players.some((p) => p.name.toLowerCase() === finalName.toLowerCase())) {
      finalName = `${cleanName.slice(0, 18)} ${suffix}`;
      suffix += 1;
    }

    const palette = [
      '#c85a32', '#347c9c', '#b8862d', '#4d8a64', '#9a4c6e',
      '#4f709c', '#b36b43', '#498b88', '#8d5b4c', '#746c9e',
    ];

    const chosenAvatar =
      Number.isInteger(avatarId) && avatarId >= 0 && avatarId < 12
        ? avatarId
        : this.pickUnusedAvatar();

    const player = {
      id: generateId(isBot ? 'bot' : 'p'),
      token: isBot ? null : generateId('tok'),
      socketId: isBot ? null : socketId,
      name: finalName,
      avatarId: chosenAvatar,
      avatarColor: palette[this.players.length % palette.length],
      isBot,
      connected: true,
      alive: true,
      role: null,
      party: null,
      investigated: false,
      confirmedNotHitler: false,
      voice: {
        joined: false,
        muted: false,
        deafened: false,
        micAvailable: !isBot,
      },
    };

    this.players.push(player);
    if (!this.hostId && !isBot) {
      this.hostId = player.id;
    }

    this.addLog('system', `${player.name} took a seat at the table.`);
    return { player, reconnected: false };
  }

  setPlayerAvatar(playerId, avatarId) {
    const player = this.getPlayer(playerId);
    if (!player) throw new Error('Player not found.');
    const id = Number(avatarId);
    if (!Number.isInteger(id) || id < 0 || id >= 12) {
      throw new Error('Invalid portrait choice.');
    }
    player.avatarId = id;
    return player.avatarId;
  }

  removePlayer(playerId) {
    const idx = this.players.findIndex((p) => p.id === playerId);
    if (idx === -1) return false;
    const player = this.players[idx];

    if (this.phase === PHASES.LOBBY) {
      this.players.splice(idx, 1);
      this.addLog('system', `${player.name} left the lobby.`);
      if (this.hostId === playerId) {
        const nextHuman = this.players.find((p) => !p.isBot);
        this.hostId = nextHuman ? nextHuman.id : null;
      }
      return true;
    }

    player.connected = false;
    player.socketId = null;
    player.voice.joined = false;
    if (this.hostId === playerId) {
      const nextConnected = this.players.find((p) => !p.isBot && p.connected);
      if (nextConnected) this.hostId = nextConnected.id;
    }
    this.addLog('system', `${player.name} disconnected (seat held for reconnect).`);
    return false;
  }

  updateSettings(requesterId, partial) {
    if (requesterId !== this.hostId) throw new Error('Only the host can change table rules.');
    if (typeof partial.autoMuteDead === 'boolean') this.settings.autoMuteDead = partial.autoMuteDead;
    if (typeof partial.legislativeSilence === 'boolean') this.settings.legislativeSilence = partial.legislativeSilence;
    if (typeof partial.shuffleSeats === 'boolean') this.settings.shuffleSeats = partial.shuffleSeats;
    if (typeof partial.manualEndTerm === 'boolean') this.settings.manualEndTerm = partial.manualEndTerm;
    return this.settings;
  }

  updateVoiceState(playerId, voicePatch) {
    const player = this.getPlayer(playerId);
    if (!player) return null;
    if (typeof voicePatch.joined === 'boolean') player.voice.joined = voicePatch.joined;
    if (typeof voicePatch.muted === 'boolean') player.voice.muted = voicePatch.muted;
    if (typeof voicePatch.deafened === 'boolean') player.voice.deafened = voicePatch.deafened;
    if (typeof voicePatch.micAvailable === 'boolean') player.voice.micAvailable = voicePatch.micAvailable;
    return player.voice;
  }

  startGame(requesterId) {
    if (requesterId !== this.hostId) throw new Error('Only the table host can open the session.');
    if (this.phase !== PHASES.LOBBY) throw new Error('Session already started.');
    if (this.players.length < 5 || this.players.length > 10) {
      throw new Error('Secret Hitler requires between 5 and 10 delegates.');
    }

    if (this.settings.shuffleSeats) {
      this.players = secureShuffle(this.players);
    }

    this.initialPlayerCount = this.players.length;
    const cfg = ROLE_CONFIG[this.initialPlayerCount];
    const roleDeck = secureShuffle([
      ...Array(cfg.liberals).fill('liberal'),
      ...Array(cfg.fascists).fill('fascist'),
      'hitler',
    ]);

    this.players.forEach((p, idx) => {
      const role = roleDeck[idx];
      p.role = role;
      p.party = role === 'liberal' ? 'liberal' : 'fascist';
      p.alive = true;
      p.investigated = false;
      p.confirmedNotHitler = false;
    });

    this.liberalPolicies = 0;
    this.fascistPolicies = 0;
    this.electionTracker = 0;
    this.drawPile = createPolicyDeck();
    this.discardPile = [];

    this.regularPresidentIndex = crypto.randomInt(0, this.players.length);
    this.presidentIndex = this.regularPresidentIndex;
    this.isSpecialElection = false;
    this.chancellorCandidateId = null;
    this.chancellorId = null;
    this.lastElectedPresidentId = null;
    this.lastElectedChancellorId = null;

    this.votes = {};
    this.lastVoteResult = null;
    this.presidentHand = [];
    this.chancellorHand = [];
    this.vetoRejectedThisTurn = false;
    this.peekCards = [];
    this.pendingInvestigation = null;
    this.investigationHistory = {};

    this.currentTermRecord = null;
    this.roundHistory = [];
    this.lastPolicyBanner = null;

    this.winner = null;
    this.winReason = '';
    this.roundNumber = 1;
    this.phase = PHASES.NOMINATE_CHANCELLOR;
    this.lastActionEvent = { type: 'game_start', ts: Date.now() };

    const pres = this.getCurrentPresident();
    this.addLog(
      'system',
      `Session opened with ${this.initialPlayerCount} delegates (${cfg.liberals} Liberals, ${cfg.fascists} Fascist${cfg.fascists > 1 ? 's' : ''}, 1 Hitler). ${pres.name} is first Presidential Candidate.`
    );
  }

  resetToLobby(requesterId) {
    if (requesterId !== this.hostId) throw new Error('Only the table host can start a rematch.');
    this.phase = PHASES.LOBBY;
    this.liberalPolicies = 0;
    this.fascistPolicies = 0;
    this.electionTracker = 0;
    this.drawPile = [];
    this.discardPile = [];
    this.chancellorCandidateId = null;
    this.chancellorId = null;
    this.lastElectedPresidentId = null;
    this.lastElectedChancellorId = null;
    this.votes = {};
    this.lastVoteResult = null;
    this.presidentHand = [];
    this.chancellorHand = [];
    this.vetoRejectedThisTurn = false;
    this.peekCards = [];
    this.pendingInvestigation = null;
    this.investigationHistory = {};
    this.currentTermRecord = null;
    this.roundHistory = [];
    this.lastPolicyBanner = null;
    this.winner = null;
    this.winReason = '';
    this.roundNumber = 0;

    this.players.forEach((p) => {
      p.alive = true;
      p.role = null;
      p.party = null;
      p.investigated = false;
      p.confirmedNotHitler = false;
    });
    this.lastActionEvent = { type: 'lobby_reset', ts: Date.now() };
    this.addLog('system', 'Returned to lobby for a rematch. Voice call remains connected!');
  }

  getEligibleChancellorIds() {
    if (this.phase !== PHASES.NOMINATE_CHANCELLOR) return [];
    const pres = this.getCurrentPresident();
    const aliveCount = this.getAlivePlayers().length;
    return this.players
      .filter((p) => {
        if (!p.alive) return false;
        if (pres && p.id === pres.id) return false;
        if (p.id === this.lastElectedChancellorId) return false;
        if (aliveCount > 5 && p.id === this.lastElectedPresidentId) return false;
        return true;
      })
      .map((p) => p.id);
  }

  getTermLimitedIds() {
    const aliveCount = this.getAlivePlayers().length;
    const ids = [];
    if (this.lastElectedChancellorId) ids.push(this.lastElectedChancellorId);
    if (aliveCount > 5 && this.lastElectedPresidentId) ids.push(this.lastElectedPresidentId);
    return ids;
  }

  nominateChancellor(presidentId, targetId) {
    if (this.phase !== PHASES.NOMINATE_CHANCELLOR) {
      throw new Error('Not currently nominating a Chancellor.');
    }
    const pres = this.getCurrentPresident();
    if (!pres || pres.id !== presidentId) {
      throw new Error('Only the current Presidential Candidate can nominate a Chancellor.');
    }
    if (!this.getEligibleChancellorIds().includes(targetId)) {
      throw new Error('Selected delegate is ineligible to be nominated.');
    }

    const candidate = this.getPlayer(targetId);
    this.chancellorCandidateId = targetId;
    this.votes = {};
    this.phase = PHASES.VOTING;
    this.lastActionEvent = { type: 'nominate', ts: Date.now() };
    this.addLog('election', `${pres.name} nominated ${candidate.name} for Chancellor.`);
  }

  castVote(playerId, vote) {
    if (this.phase !== PHASES.VOTING) throw new Error('Ballot is not currently open.');
    const player = this.getPlayer(playerId);
    if (!player || !player.alive) throw new Error('Only living delegates can vote.');
    const normalized = String(vote).toUpperCase();
    if (normalized !== 'JA' && normalized !== 'NEIN') throw new Error('Vote must be JA or NEIN.');

    this.votes[playerId] = normalized;
    const alivePlayers = this.getAlivePlayers();
    if (!alivePlayers.every((p) => Boolean(this.votes[p.id]))) {
      return { allVoted: false };
    }

    let jaCount = 0;
    let neinCount = 0;
    alivePlayers.forEach((p) => {
      if (this.votes[p.id] === 'JA') jaCount += 1;
      else neinCount += 1;
    });

    const passed = jaCount > neinCount;
    const pres = this.getCurrentPresident();
    const cand = this.getPlayer(this.chancellorCandidateId);

    this.lastVoteResult = {
      round: this.roundNumber,
      presidentId: pres.id,
      presidentName: pres.name,
      chancellorId: cand.id,
      chancellorName: cand.name,
      votes: { ...this.votes },
      jaCount,
      neinCount,
      passed,
    };

    // Start structured Vote & Claim Matrix entry for this session
    this.currentTermRecord = {
      id: generateId('term'),
      round: this.roundNumber,
      isSpecialElection: this.isSpecialElection,
      presidentId: pres.id,
      presidentName: pres.name,
      chancellorId: cand.id,
      chancellorName: cand.name,
      votes: { ...this.votes },
      jaCount,
      neinCount,
      passed,
      outcome: passed ? 'pending' : 'rejected',
      presClaim: null,
      chancClaim: null,
      claimConflict: false,
      executiveNote: null,
    };
    this.roundHistory.push(this.currentTermRecord);

    this.phase = PHASES.VOTE_REVEAL;
    this.lastActionEvent = { type: passed ? 'vote_pass' : 'vote_fail', ts: Date.now() };
    this.addLog(
      passed ? 'election_pass' : 'election_fail',
      `Ballot ${passed ? 'PASSED' : 'FAILED'} (${jaCount} JA – ${neinCount} NEIN) for ${pres.name} & ${cand.name}.`,
      { votes: { ...this.votes } }
    );
    return { allVoted: true, passed };
  }

  resolveVoteReveal() {
    if (this.phase !== PHASES.VOTE_REVEAL || !this.lastVoteResult) return;

    const { passed } = this.lastVoteResult;
    const pres = this.getCurrentPresident();
    const cand = this.getPlayer(this.chancellorCandidateId);

    if (passed) {
      this.electionTracker = 0;
      this.chancellorId = cand.id;
      this.lastElectedPresidentId = pres.id;
      this.lastElectedChancellorId = cand.id;

      if (this.fascistPolicies >= 3) {
        if (cand.role === 'hitler') {
          if (this.currentTermRecord) this.currentTermRecord.outcome = 'hitler_elected';
          this.finishGame('fascist', `${cand.name} (Hitler) was elected Chancellor with ${this.fascistPolicies} Fascist policies enacted!`);
          return;
        }
        cand.confirmedNotHitler = true;
        this.addLog('info', `Confirmed: Chancellor ${cand.name} is NOT Hitler.`);
      }

      this.ensureDrawPile(3);
      this.presidentHand = [this.drawPile.shift(), this.drawPile.shift(), this.drawPile.shift()];
      this.chancellorHand = [];
      this.vetoRejectedThisTurn = false;
      this.phase = PHASES.LEGISLATIVE_PRESIDENT;
      this.lastActionEvent = { type: 'cards_dealt', ts: Date.now() };
      this.addLog('legislative', `President ${pres.name} drew 3 policy tiles.`);
    } else {
      this.chancellorCandidateId = null;
      this.chancellorId = null;
      this.electionTracker += 1;
      if (this.electionTracker >= 3) {
        this.triggerChaos();
      } else {
        this.advancePresidency();
      }
    }
  }

  ensureDrawPile(minCards) {
    if (this.drawPile.length < minCards) {
      this.drawPile = secureShuffle([...this.drawPile, ...this.discardPile]);
      this.discardPile = [];
      this.addLog('system', `Policy deck reshuffled (${this.drawPile.length} cards in draw pile).`);
    }
  }

  triggerChaos() {
    this.ensureDrawPile(1);
    const topCard = this.drawPile.shift();
    this.electionTracker = 0;
    this.lastElectedPresidentId = null;
    this.lastElectedChancellorId = null;

    if (topCard === 'liberal') this.liberalPolicies += 1;
    else this.fascistPolicies += 1;

    if (this.currentTermRecord) {
      this.currentTermRecord.outcome = `chaos_${topCard}`;
    }
    this.lastPolicyBanner = { policy: topCard, chaos: true, ts: Date.now() };
    this.lastActionEvent = { type: `chaos_${topCard}`, ts: Date.now() };
    this.addLog(
      topCard === 'liberal' ? 'policy_liberal' : 'policy_fascist',
      `CHAOS! Three failed elections — a ${topCard.toUpperCase()} policy was enacted from the top of the deck. Term limits cleared.`
    );

    if (this.checkPolicyVictory()) return;
    this.advancePresidency();
  }

  presidentDiscard(presidentId, cardIndex) {
    if (this.phase !== PHASES.LEGISLATIVE_PRESIDENT) {
      throw new Error('Not awaiting President policy discard.');
    }
    const pres = this.getCurrentPresident();
    if (!pres || pres.id !== presidentId) {
      throw new Error('Only the President can discard from the 3-card hand.');
    }
    if (!Number.isInteger(cardIndex) || cardIndex < 0 || cardIndex >= this.presidentHand.length) {
      throw new Error('Invalid card selection.');
    }

    const [discarded] = this.presidentHand.splice(cardIndex, 1);
    this.discardPile.push(discarded);
    this.chancellorHand = [...this.presidentHand];
    this.presidentHand = [];
    this.phase = PHASES.LEGISLATIVE_CHANCELLOR;
    this.lastActionEvent = { type: 'card_pass', ts: Date.now() };

    const chanc = this.getPlayer(this.chancellorId);
    this.addLog('legislative', `President ${pres.name} discarded 1 tile and passed 2 to Chancellor ${chanc.name}.`);
  }

  chancellorEnact(chancellorId, enactIndex) {
    if (this.phase !== PHASES.LEGISLATIVE_CHANCELLOR) {
      throw new Error('Not awaiting Chancellor policy enactment.');
    }
    if (this.chancellorId !== chancellorId) {
      throw new Error('Only the elected Chancellor can enact a policy.');
    }
    if (!Number.isInteger(enactIndex) || enactIndex < 0 || enactIndex >= this.chancellorHand.length) {
      throw new Error('Invalid card selection.');
    }

    const enacted = this.chancellorHand[enactIndex];
    const discarded = this.chancellorHand[enactIndex === 0 ? 1 : 0];
    this.discardPile.push(discarded);
    this.chancellorHand = [];

    const pres = this.getCurrentPresident();
    const chanc = this.getPlayer(this.chancellorId);

    if (this.currentTermRecord) {
      this.currentTermRecord.outcome = enacted;
    }
    this.lastPolicyBanner = { policy: enacted, chaos: false, ts: Date.now() };

    if (enacted === 'liberal') {
      this.liberalPolicies += 1;
      this.lastActionEvent = { type: 'policy_liberal', ts: Date.now() };
      this.addLog('policy_liberal', `Chancellor ${chanc.name} (with President ${pres.name}) enacted a LIBERAL policy! (${this.liberalPolicies}/5)`);
      if (this.checkPolicyVictory()) return;
      this.concludeTermOrAdvance();
    } else {
      this.fascistPolicies += 1;
      this.lastActionEvent = { type: 'policy_fascist', ts: Date.now() };
      this.addLog('policy_fascist', `Chancellor ${chanc.name} (with President ${pres.name}) enacted a FASCIST policy! (${this.fascistPolicies}/6)`);
      if (this.checkPolicyVictory()) return;

      const power = this.getExecutivePowerForSlot(this.fascistPolicies);
      if (power) {
        this.activateExecutivePower(power);
      } else {
        this.concludeTermOrAdvance();
      }
    }
  }

  proposeVeto(chancellorId) {
    if (this.phase !== PHASES.LEGISLATIVE_CHANCELLOR) {
      throw new Error('Veto can only be proposed during Chancellor turn.');
    }
    if (this.chancellorId !== chancellorId) throw new Error('Only the Chancellor can propose a veto.');
    if (this.fascistPolicies < 5) throw new Error('Veto power unlocks after 5 Fascist policies.');
    if (this.vetoRejectedThisTurn) throw new Error('Veto was already rejected this session.');

    const chanc = this.getPlayer(chancellorId);
    const pres = this.getCurrentPresident();
    this.phase = PHASES.VETO_CONFIRM;
    this.lastActionEvent = { type: 'veto_propose', ts: Date.now() };
    this.addLog('legislative', `Chancellor ${chanc.name} proposed a VETO! Awaiting President ${pres.name}.`);
  }

  respondVeto(presidentId, approve) {
    if (this.phase !== PHASES.VETO_CONFIRM) throw new Error('No veto proposal is pending.');
    const pres = this.getCurrentPresident();
    if (!pres || pres.id !== presidentId) throw new Error('Only the President can respond to a veto.');

    if (approve) {
      this.discardPile.push(...this.chancellorHand);
      this.chancellorHand = [];
      this.electionTracker += 1;
      if (this.currentTermRecord) this.currentTermRecord.outcome = 'veto';
      this.lastActionEvent = { type: 'veto_approved', ts: Date.now() };
      this.addLog('legislative', `President ${pres.name} APPROVED the veto! Election Tracker moved to ${this.electionTracker}/3.`);
      if (this.electionTracker >= 3) {
        this.triggerChaos();
      } else {
        this.concludeTermOrAdvance();
      }
    } else {
      this.vetoRejectedThisTurn = true;
      this.phase = PHASES.LEGISLATIVE_CHANCELLOR;
      this.lastActionEvent = { type: 'veto_rejected', ts: Date.now() };
      this.addLog('legislative', `President ${pres.name} REJECTED the veto! Chancellor must enact a policy.`);
    }
  }

  getExecutivePowerForSlot(fascistCount) {
    const tier = getBoardTier(this.initialPlayerCount);
    return FASCIST_POWERS[tier][fascistCount - 1] || null;
  }

  activateExecutivePower(power) {
    const pres = this.getCurrentPresident();
    if (power === 'peek') {
      this.ensureDrawPile(3);
      this.peekCards = this.drawPile.slice(0, 3);
      this.phase = PHASES.EXECUTIVE_PEEK;
      this.lastActionEvent = { type: 'power_peek', ts: Date.now() };
      this.addLog('executive', `Executive Power: President ${pres.name} is peeking at the top 3 policy tiles.`);
    } else if (power === 'investigate') {
      if (this.getEligibleInvestigateIds().length === 0) {
        this.addLog('executive', 'No uninvestigated delegates remain — skipping Investigation.');
        this.concludeTermOrAdvance();
        return;
      }
      this.phase = PHASES.EXECUTIVE_INVESTIGATE;
      this.lastActionEvent = { type: 'power_investigate', ts: Date.now() };
      this.addLog('executive', `Executive Power: President ${pres.name} must investigate a delegate's loyalty.`);
    } else if (power === 'special_election') {
      this.phase = PHASES.EXECUTIVE_SPECIAL_ELECTION;
      this.lastActionEvent = { type: 'power_special', ts: Date.now() };
      this.addLog('executive', `Executive Power: President ${pres.name} must choose the next Presidential Candidate.`);
    } else if (power === 'execute') {
      this.phase = PHASES.EXECUTIVE_EXECUTE;
      this.lastActionEvent = { type: 'power_execute', ts: Date.now() };
      this.addLog('executive', `Executive Power: President ${pres.name} must EXECUTE a delegate!`);
    }
  }

  finishPolicyPeek(presidentId) {
    if (this.phase !== PHASES.EXECUTIVE_PEEK) throw new Error('Not in Policy Peek phase.');
    const pres = this.getCurrentPresident();
    if (!pres || pres.id !== presidentId) throw new Error('Only the President can conclude Policy Peek.');
    this.peekCards = [];
    if (this.currentTermRecord) this.currentTermRecord.executiveNote = 'Peeked top 3';
    this.addLog('executive', `President ${pres.name} finished peeking at the top 3 tiles.`);
    this.concludeTermOrAdvance();
  }

  getEligibleInvestigateIds() {
    const pres = this.getCurrentPresident();
    return this.players
      .filter((p) => p.alive && (!pres || p.id !== pres.id) && !p.investigated)
      .map((p) => p.id);
  }

  investigatePlayer(presidentId, targetId) {
    if (this.phase !== PHASES.EXECUTIVE_INVESTIGATE) throw new Error('Not in Investigate phase.');
    const pres = this.getCurrentPresident();
    if (!pres || pres.id !== presidentId) throw new Error('Only the President can investigate.');
    if (!this.getEligibleInvestigateIds().includes(targetId)) {
      throw new Error('Selected delegate cannot be investigated.');
    }

    const target = this.getPlayer(targetId);
    target.investigated = true;

    const record = {
      presidentId: pres.id,
      targetId: target.id,
      targetName: target.name,
      party: target.party,
    };
    this.pendingInvestigation = record;
    if (!this.investigationHistory[pres.id]) this.investigationHistory[pres.id] = [];
    this.investigationHistory[pres.id].push({
      targetId: target.id,
      targetName: target.name,
      party: target.party,
    });
    if (this.currentTermRecord) {
      this.currentTermRecord.executiveNote = `Investigated ${target.name}`;
    }

    this.phase = PHASES.EXECUTIVE_INVESTIGATE_RESULT;
    this.lastActionEvent = { type: 'investigated', ts: Date.now() };
    this.addLog('executive', `President ${pres.name} investigated ${target.name}'s party membership.`);
  }

  finishInvestigation(presidentId) {
    if (this.phase !== PHASES.EXECUTIVE_INVESTIGATE_RESULT) throw new Error('No investigation to acknowledge.');
    const pres = this.getCurrentPresident();
    if (!pres || pres.id !== presidentId) throw new Error('Only the President can finish investigation.');
    this.pendingInvestigation = null;
    this.concludeTermOrAdvance();
  }

  getEligibleSpecialElectionIds() {
    const pres = this.getCurrentPresident();
    return this.players.filter((p) => p.alive && (!pres || p.id !== pres.id)).map((p) => p.id);
  }

  callSpecialElection(presidentId, targetId) {
    if (this.phase !== PHASES.EXECUTIVE_SPECIAL_ELECTION) throw new Error('Not in Special Election phase.');
    const pres = this.getCurrentPresident();
    if (!pres || pres.id !== presidentId) throw new Error('Only the President can call a Special Election.');
    if (!this.getEligibleSpecialElectionIds().includes(targetId)) throw new Error('Invalid Special Election candidate.');

    const targetIdx = this.players.findIndex((p) => p.id === targetId);
    const target = this.players[targetIdx];
    if (this.currentTermRecord) {
      this.currentTermRecord.executiveNote = `Special Election → ${target.name}`;
    }

    this.presidentIndex = targetIdx;
    this.isSpecialElection = true;
    this.chancellorCandidateId = null;
    this.chancellorId = null;
    this.votes = {};
    this.roundNumber += 1;
    this.phase = PHASES.NOMINATE_CHANCELLOR;
    this.lastActionEvent = { type: 'special_election_called', ts: Date.now() };
    this.addLog('executive', `Special Election! President ${pres.name} appointed ${target.name} as next Presidential Candidate.`);
  }

  getEligibleExecuteIds() {
    const pres = this.getCurrentPresident();
    return this.players.filter((p) => p.alive && (!pres || p.id !== pres.id)).map((p) => p.id);
  }

  executePlayer(presidentId, targetId) {
    if (this.phase !== PHASES.EXECUTIVE_EXECUTE) throw new Error('Not in Execution phase.');
    const pres = this.getCurrentPresident();
    if (!pres || pres.id !== presidentId) throw new Error('Only the President can execute.');
    if (!this.getEligibleExecuteIds().includes(targetId)) throw new Error('Invalid execution target.');

    const target = this.getPlayer(targetId);
    target.alive = false;
    this.lastActionEvent = { type: 'execution', ts: Date.now(), targetId: target.id };
    if (this.currentTermRecord) {
      this.currentTermRecord.executiveNote = `Executed ${target.name}`;
    }

    if (target.role === 'hitler') {
      this.addLog('execution', `President ${pres.name} EXECUTED ${target.name} — IT WAS HITLER!`);
      this.finishGame('liberal', `President ${pres.name} assassinated Hitler (${target.name})!`);
      return;
    }

    this.addLog('execution', `President ${pres.name} EXECUTED ${target.name}. ${target.name} was NOT Hitler.`);
    this.concludeTermOrAdvance();
  }

  // ── Structured Policy Claims & Manual End-Term Debate Gate ──

  concludeTermOrAdvance() {
    if (this.settings.manualEndTerm && this.currentTermRecord) {
      this.phase = PHASES.TERM_END;
      return;
    }
    this.advancePresidency();
  }

  submitClaim(playerId, claim) {
    const term = this.currentTermRecord;
    if (!term) throw new Error('No active session record to attach a claim to.');
    if (
      this.phase !== PHASES.TERM_END &&
      this.phase !== PHASES.EXECUTIVE_PEEK &&
      this.phase !== PHASES.EXECUTIVE_INVESTIGATE &&
      this.phase !== PHASES.EXECUTIVE_INVESTIGATE_RESULT &&
      this.phase !== PHASES.EXECUTIVE_SPECIAL_ELECTION &&
      this.phase !== PHASES.EXECUTIVE_EXECUTE
    ) {
      throw new Error('Claims can only be logged after a policy is enacted.');
    }

    const clean = String(claim || '').toUpperCase();
    if (playerId === term.presidentId) {
      if (!VALID_PRES_CLAIMS.includes(clean)) throw new Error('Invalid President claim.');
      term.presClaim = clean;
      this.addLog('claim', `President ${term.presidentName} claimed drawing ${clean}.`);
    } else if (playerId === term.chancellorId) {
      if (!VALID_CHANC_CLAIMS.includes(clean)) throw new Error('Invalid Chancellor claim.');
      term.chancClaim = clean;
      this.addLog('claim', `Chancellor ${term.chancellorName} claimed receiving ${clean}.`);
    } else {
      throw new Error('Only the active President or Chancellor can submit policy claims.');
    }

    const wasConflict = term.claimConflict;
    term.claimConflict = detectClaimConflict(term.presClaim, term.chancClaim, term.outcome);
    if (term.claimConflict && !wasConflict) {
      this.lastActionEvent = { type: 'claim_conflict', ts: Date.now() };
      this.addLog(
        'conflict',
        `CONFLICT! ${term.presidentName} (${term.presClaim || '?'}) vs ${term.chancellorName} (${term.chancClaim || '?'}) contradict each other!`
      );
    }
    return term;
  }

  endTerm(requesterId) {
    if (this.phase !== PHASES.TERM_END) throw new Error('Not currently waiting to end term.');
    const pres = this.getCurrentPresident();
    if ((!pres || pres.id !== requesterId) && requesterId !== this.hostId) {
      throw new Error('Only the current President (or Host) can end the term.');
    }
    this.advancePresidency();
  }

  checkPolicyVictory() {
    if (this.liberalPolicies >= 5) {
      this.finishGame('liberal', 'Liberals enacted 5 Liberal policies!');
      return true;
    }
    if (this.fascistPolicies >= 6) {
      this.finishGame('fascist', 'Fascists enacted 6 Fascist policies!');
      return true;
    }
    return false;
  }

  finishGame(winner, reason) {
    this.winner = winner;
    this.winReason = reason;
    this.phase = PHASES.GAME_OVER;
    this.presidentHand = [];
    this.chancellorHand = [];
    this.peekCards = [];
    this.pendingInvestigation = null;
    this.lastActionEvent = { type: `win_${winner}`, ts: Date.now() };
    this.addLog('game_over', `${winner.toUpperCase()} VICTORY! ${reason}`);
  }

  advancePresidency() {
    const n = this.players.length;
    let nextIdx = (this.regularPresidentIndex + 1) % n;
    let attempts = 0;
    while (!this.players[nextIdx].alive && attempts < n) {
      nextIdx = (nextIdx + 1) % n;
      attempts += 1;
    }
    this.regularPresidentIndex = nextIdx;
    this.presidentIndex = nextIdx;
    this.isSpecialElection = false;
    this.chancellorCandidateId = null;
    this.chancellorId = null;
    this.votes = {};
    this.vetoRejectedThisTurn = false;
    this.roundNumber += 1;
    this.phase = PHASES.NOMINATE_CHANCELLOR;
  }

  isPlayerForceMuted(player) {
    if (this.phase === PHASES.LOBBY || this.phase === PHASES.GAME_OVER) return false;
    if (this.settings.autoMuteDead && !player.alive) return true;
    if (
      this.settings.legislativeSilence &&
      (this.phase === PHASES.LEGISLATIVE_PRESIDENT ||
        this.phase === PHASES.LEGISLATIVE_CHANCELLOR ||
        this.phase === PHASES.VETO_CONFIRM)
    ) {
      const pres = this.getCurrentPresident();
      if ((pres && pres.id === player.id) || this.chancellorId === player.id) return true;
    }
    return false;
  }

  getViewFor(viewerId) {
    const viewer = this.getPlayer(viewerId);
    const pres = this.getCurrentPresident();
    const gameOver = this.phase === PHASES.GAME_OVER;
    const cfg = ROLE_CONFIG[this.initialPlayerCount] || null;

    const viewerKnowsFascists =
      viewer &&
      (viewer.role === 'fascist' ||
        (viewer.role === 'hitler' && cfg && cfg.hitlerKnowsFascists));

    const myInvestigations = viewer ? this.investigationHistory[viewer.id] || [] : [];
    const investigatedMap = new Map(myInvestigations.map((r) => [r.targetId, r.party]));
    const termLimitedIds = this.getTermLimitedIds();

    let selectableIds = [];
    if (viewer && pres && viewer.id === pres.id) {
      if (this.phase === PHASES.NOMINATE_CHANCELLOR) selectableIds = this.getEligibleChancellorIds();
      else if (this.phase === PHASES.EXECUTIVE_INVESTIGATE) selectableIds = this.getEligibleInvestigateIds();
      else if (this.phase === PHASES.EXECUTIVE_SPECIAL_ELECTION) selectableIds = this.getEligibleSpecialElectionIds();
      else if (this.phase === PHASES.EXECUTIVE_EXECUTE) selectableIds = this.getEligibleExecuteIds();
    }

    const playersView = this.players.map((p, seatIndex) => {
      let visibleRole = null;
      let visibleParty = null;

      if (gameOver) {
        visibleRole = p.role;
        visibleParty = p.party;
      } else if (viewer && p.id === viewer.id) {
        visibleRole = p.role;
        visibleParty = p.party;
      } else if (viewerKnowsFascists && (p.role === 'fascist' || p.role === 'hitler')) {
        visibleRole = p.role;
        visibleParty = 'fascist';
      } else if (investigatedMap.has(p.id)) {
        visibleParty = investigatedMap.get(p.id);
      }

      const showVote =
        this.phase === PHASES.VOTE_REVEAL && this.lastVoteResult
          ? this.lastVoteResult.votes[p.id] || null
          : null;

      return {
        id: p.id,
        seatIndex,
        socketId: p.socketId,
        name: p.name,
        avatarId: p.avatarId,
        avatarColor: p.avatarColor,
        isBot: p.isBot,
        isHost: p.id === this.hostId,
        connected: p.connected,
        alive: p.alive,
        investigated: p.investigated,
        confirmedNotHitler: p.confirmedNotHitler,
        isPresident: pres ? p.id === pres.id && this.phase !== PHASES.LOBBY : false,
        isChancellorCandidate: p.id === this.chancellorCandidateId && (this.phase === PHASES.VOTING || this.phase === PHASES.VOTE_REVEAL),
        isChancellor: p.id === this.chancellorId && this.phase !== PHASES.LOBBY && this.phase !== PHASES.NOMINATE_CHANCELLOR && this.phase !== PHASES.VOTING,
        isTermLimited: termLimitedIds.includes(p.id),
        hasVoted: this.phase === PHASES.VOTING ? Boolean(this.votes[p.id]) : false,
        revealedVote: showVote,
        selectable: selectableIds.includes(p.id),
        visibleRole,
        visibleParty,
        forceMuted: this.isPlayerForceMuted(p),
        voice: { ...p.voice },
      };
    });

    const canClaimPres =
      Boolean(viewer && this.currentTermRecord && this.phase === PHASES.TERM_END && viewer.id === this.currentTermRecord.presidentId);
    const canClaimChanc =
      Boolean(viewer && this.currentTermRecord && this.phase === PHASES.TERM_END && viewer.id === this.currentTermRecord.chancellorId);

    const privateState = {
      role: viewer ? viewer.role : null,
      party: viewer ? viewer.party : null,
      knownTeammates: [],
      myVote: viewer && this.phase === PHASES.VOTING ? this.votes[viewer.id] || null : null,
      presidentHand:
        viewer && pres && viewer.id === pres.id && this.phase === PHASES.LEGISLATIVE_PRESIDENT
          ? [...this.presidentHand]
          : null,
      chancellorHand:
        viewer && viewer.id === this.chancellorId && this.phase === PHASES.LEGISLATIVE_CHANCELLOR
          ? [...this.chancellorHand]
          : null,
      canProposeVeto:
        viewer &&
        viewer.id === this.chancellorId &&
        this.phase === PHASES.LEGISLATIVE_CHANCELLOR &&
        this.fascistPolicies >= 5 &&
        !this.vetoRejectedThisTurn,
      awaitingVetoResponse:
        viewer && pres && viewer.id === pres.id && this.phase === PHASES.VETO_CONFIRM,
      peekCards:
        viewer && pres && viewer.id === pres.id && this.phase === PHASES.EXECUTIVE_PEEK
          ? [...this.peekCards]
          : null,
      pendingInvestigation:
        viewer &&
        this.pendingInvestigation &&
        this.pendingInvestigation.presidentId === viewer.id &&
        this.phase === PHASES.EXECUTIVE_INVESTIGATE_RESULT
          ? { ...this.pendingInvestigation }
          : null,
      investigations: myInvestigations,
      canClaimPres,
      canClaimChanc,
      canEndTerm: Boolean(viewer && this.phase === PHASES.TERM_END && ((pres && viewer.id === pres.id) || viewer.id === this.hostId)),
      forceMuted: viewer ? this.isPlayerForceMuted(viewer) : false,
      forceMuteReason:
        viewer && this.isPlayerForceMuted(viewer)
          ? !viewer.alive
            ? 'Executed delegates are silenced until game end'
            : 'Legislative silence active while selecting policies'
          : null,
    };

    if (viewer && viewerKnowsFascists && this.phase !== PHASES.LOBBY) {
      privateState.knownTeammates = this.players
        .filter((p) => p.id !== viewer.id && (p.role === 'fascist' || p.role === 'hitler'))
        .map((p) => ({ id: p.id, name: p.name, role: p.role }));
    }

    const tier = getBoardTier(this.initialPlayerCount || Math.max(5, this.players.length));

    return {
      code: this.code,
      viewerId: viewer ? viewer.id : null,
      hostId: this.hostId,
      phase: this.phase,
      roundNumber: this.roundNumber,
      settings: { ...this.settings },
      boardTier: tier,
      fascistPowers: FASCIST_POWERS[tier],
      roleBreakdown: cfg ? { liberals: cfg.liberals, fascists: cfg.fascists, hitler: 1 } : null,
      unenactedPolicies: {
        liberal: Math.max(0, 6 - this.liberalPolicies),
        fascist: Math.max(0, 11 - this.fascistPolicies),
      },
      liberalPolicies: this.liberalPolicies,
      fascistPolicies: this.fascistPolicies,
      electionTracker: this.electionTracker,
      drawPileCount: this.drawPile.length,
      discardPileCount: this.discardPile.length,
      vetoUnlocked: this.fascistPolicies >= 5,
      hitlerDangerZone: this.fascistPolicies >= 3,
      isSpecialElection: this.isSpecialElection,
      presidentId: pres ? pres.id : null,
      chancellorCandidateId: this.chancellorCandidateId,
      chancellorId: this.chancellorId,
      lastVoteResult: this.lastVoteResult,
      currentTermRecord: this.currentTermRecord ? { ...this.currentTermRecord } : null,
      roundHistory: this.roundHistory.slice(-24),
      lastPolicyBanner: this.lastPolicyBanner,
      winner: this.winner,
      winReason: this.winReason,
      players: playersView,
      private: privateState,
      logs: this.logs.slice(-50),
      chat: this.chat.slice(-50),
      lastActionEvent: this.lastActionEvent,
    };
  }
}

module.exports = {
  PHASES,
  ROLE_CONFIG,
  FASCIST_POWERS,
  SecretHitlerRoom,
  generateRoomCode,
  getBoardTier,
  detectClaimConflict,
};
