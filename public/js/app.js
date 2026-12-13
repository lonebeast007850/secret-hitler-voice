import { VoiceEngine } from './voice.js';
import { sfx } from './sfx.js';
import { SVG, PORTRAITS, getPortraitSvg } from './art.js';

const socket = io();

// ═══════════════ APP STATE ═══════════════
let entryMode = 'create';
let currentRoomCode = null;
let currentState = null;
let roleRevealed = false;
let shownOpeningRoleForGame = false;
let lastPlayedEventTs = 0;
let lastPolicyBannerTs = 0;
let policyFlashTimer = null;
let pendingExecuteTarget = null;
let activePopoverPlayerId = null;
let drawerOpen = false;
let activeDrawerTab = 'log';
let unreadChatCount = 0;
let chatMessages = [];
const speakingState = new Map(); // playerId -> { speaking, level }
const privateNotes = new Map(); // playerId -> '' | 'trust' | 'suspect' | 'fascist'

// ═══════════════ DOM REFS ═══════════════
const el = (id) => document.getElementById(id);

const connLostBanner = el('conn-lost-banner');
const policyRevealFlash = el('policy-reveal-flash');
const viewLanding = el('view-landing');
const viewRoom = el('view-room');
const tabCreate = el('tab-create');
const tabJoin = el('tab-join');
const entryForm = el('entry-form');
const inputName = el('input-name');
const joinCodeGroup = el('join-code-group');
const inputRoomCode = el('input-room-code');
const inputAutoVoice = el('input-auto-voice');
const btnEntrySubmit = el('btn-entry-submit');
const entryError = el('entry-error');

const headerRoomCode = el('header-room-code');
const btnCopyInvite = el('btn-copy-invite');
const headerRoundBadge = el('header-round-badge');
const btnOpenMatrix = el('btn-open-matrix');
const conflictDot = el('conflict-dot');
const deckDrawCount = el('deck-draw-count');
const deckDiscardCount = el('deck-discard-count');
const vetoStatusText = el('veto-status-text');
const mathFactions = el('math-factions');
const mathUnenacted = el('math-unenacted');
const btnToggleSfx = el('btn-toggle-sfx');
const btnOpenRules = el('btn-open-rules');
const btnToggleDrawer = el('btn-toggle-drawer');
const chatUnreadBadge = el('chat-unread-badge');
const btnLeaveRoom = el('btn-leave-room');

const phaseBanner = el('phase-banner');
const phaseTag = el('phase-tag');
const phaseText = el('phase-text');
const btnNudge = el('btn-nudge');

const panelLobby = el('panel-lobby');
const lobbySeatsGrid = el('lobby-seats-grid');
const lobbyRolePreview = el('lobby-role-preview');
const lobbySeatCount = el('lobby-seat-count');
const btnOpenAvatars = el('btn-open-avatars');
const lobbyInviteUrl = el('lobby-invite-url');
const btnLobbyCopy = el('btn-lobby-copy');
const hostActionsWrap = el('host-actions-wrap');
const waitingHostNote = el('waiting-host-note');
const btnStartGame = el('btn-start-game');
const btnFillBots = el('btn-fill-bots');
const btnAddBot = el('btn-add-bot');
const settingAutoMuteDead = el('setting-auto-mute-dead');
const settingLegislativeSilence = el('setting-legislative-silence');
const settingManualEndTerm = el('setting-manual-end-term');
const settingShuffleSeats = el('setting-shuffle-seats');

const panelBoard = el('panel-board');
const seatsLeft = el('seats-left');
const seatsRight = el('seats-right');
const miniLogList = el('mini-log-list');
const btnMiniMatrix = el('btn-mini-matrix');
const btnExpandLog = el('btn-expand-log');
const actionStage = el('action-stage');
const liberalCounter = el('liberal-counter');
const liberalSlots = el('liberal-slots');
const electionTrackerPips = el('election-tracker-pips');
const fascistCounter = el('fascist-counter');
const fascistTierBadge = el('fascist-tier-badge');
const fascistSlots = el('fascist-slots');
const hitlerDangerPill = el('hitler-danger-pill');

const secretDossierWrap = el('secret-dossier-wrap');
const secretDossierCard = el('secret-dossier-card');
const btnPeekRole = el('btn-peek-role');
const btnPeekRoleLabel = el('btn-peek-role-label');

// Voice console
const btnJoinVoice = el('btn-join-voice');
const voiceStatusCluster = el('voice-status-cluster');
const voiceConnDot = el('voice-conn-dot');
const voiceConnLabel = el('voice-conn-label');
const voicePeerSummary = el('voice-peer-summary');
const voiceControlsCenter = el('voice-controls-center');
const voiceControlsRight = el('voice-controls-right');
const btnMute = el('btn-mute');
const btnMuteIcon = el('btn-mute-icon');
const btnMuteLabel = el('btn-mute-label');
const localVuMeter = el('local-vu-meter');
const btnPttToggle = el('btn-ptt-toggle');
const btnPttIcon = el('btn-ptt-icon');
const btnPttModeLabel = el('btn-ptt-mode-label');
const btnPttHold = el('btn-ptt-hold');
const btnDeafen = el('btn-deafen');
const btnDeafenIcon = el('btn-deafen-icon');
const btnDeafenLabel = el('btn-deafen-label');
const selectMicDevice = el('select-mic-device');
const btnVoiceReconnect = el('btn-voice-reconnect');
const btnLeaveVoice = el('btn-leave-voice');
const forceMuteBanner = el('force-mute-banner');

// Drawer & Popovers & Modals
const sideDrawer = el('side-drawer');
const drawerTabLog = el('drawer-tab-log');
const drawerTabChat = el('drawer-tab-chat');
const btnCloseDrawer = el('btn-close-drawer');
const drawerPaneLog = el('drawer-pane-log');
const drawerPaneChat = el('drawer-pane-chat');
const logList = el('log-list');
const chatList = el('chat-list');
const chatForm = el('chat-form');
const chatInput = el('chat-input');

const peerAudioPopover = el('peer-audio-popover');
const popoverPlayerName = el('popover-player-name');
const btnClosePopover = el('btn-close-popover');
const popoverVolPct = el('popover-vol-pct');
const popoverVolRange = el('popover-vol-range');
const btnPopoverLocalMute = el('btn-popover-local-mute');

const modalRules = el('modal-rules');
const btnCloseRules = el('btn-close-rules');
const modalAvatars = el('modal-avatars');
const btnCloseAvatars = el('btn-close-avatars');
const avatarPickerGrid = el('avatar-picker-grid');
const modalRoleReveal = el('modal-role-reveal');
const roleRevealCard = el('role-reveal-card');
const modalMatrix = el('modal-matrix');
const btnCloseMatrix = el('btn-close-matrix');
const matrixTableWrap = el('matrix-table-wrap');

// Mount static SVG icons
el('landing-dove-svg').innerHTML = SVG.liberalDove;
el('landing-crest-svg').innerHTML = SVG.fascistCrest;
el('board-liberal-crest').innerHTML = SVG.liberalDove;
el('board-fascist-crest').innerHTML = SVG.fascistCrest;
el('dossier-btn-icon').innerHTML = SVG.dossier;
el('matrix-btn-icon').innerHTML = SVG.matrix;
el('nudge-btn-icon').innerHTML = SVG.bell;
el('join-voice-svg').innerHTML = SVG.micOn;
btnMuteIcon.innerHTML = SVG.micOn;
btnPttIcon.innerHTML = SVG.radio;
btnDeafenIcon.innerHTML = SVG.headphones;
btnToggleSfx.innerHTML = SVG.volume;

// ═══════════════ HELPERS ═══════════════
function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(message, type = 'info') {
  const container = el('toast-container');
  const div = document.createElement('div');
  div.className = `toast toast-${type}`;
  div.textContent = message;
  container.appendChild(div);
  setTimeout(() => {
    div.style.opacity = '0';
    div.style.transform = 'translateY(6px)';
    div.style.transition = 'opacity 0.2s ease, transform 0.2s ease';
    setTimeout(() => div.remove(), 220);
  }, 3200);
}

function getInviteUrl(code) {
  return `${window.location.origin}/?room=${encodeURIComponent(code)}`;
}

async function copyInviteLink() {
  if (!currentRoomCode) return;
  const url = getInviteUrl(currentRoomCode);
  try {
    await navigator.clipboard.writeText(url);
    showToast(`Invite link copied! Share table ${currentRoomCode} with friends.`, 'success');
  } catch {
    lobbyInviteUrl.select();
    document.execCommand('copy');
    showToast(`Copied invite link for table ${currentRoomCode}.`, 'success');
  }
}

function emitWithAck(event, payload = {}) {
  return new Promise((resolve) => {
    socket.emit(event, payload, (ack) => resolve(ack || { ok: false, error: 'No response' }));
  });
}

function saveSession(roomCode, token, name) {
  try {
    localStorage.setItem('sh_name', name);
    localStorage.setItem(`sh_session_${roomCode}`, JSON.stringify({ token, ts: Date.now() }));
  } catch {}
}

function loadSession(roomCode) {
  try {
    const raw = localStorage.getItem(`sh_session_${roomCode}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function updateVuMeter(level) {
  const bars = localVuMeter.querySelectorAll('span');
  const litCount = Math.round(Math.min(1, level) * bars.length);
  bars.forEach((bar, i) => {
    const isLit = i < litCount;
    bar.classList.toggle('lit', isLit && i < 4);
    bar.classList.toggle('lit-hot', isLit && i >= 4);
    bar.style.height = isLit ? `${6 + i * 2.2}px` : '4px';
  });
}

function triggerPolicyFolderFlash(banner) {
  if (!banner || banner.ts <= lastPolicyBannerTs) return;
  lastPolicyBannerTs = banner.ts;
  if (policyFlashTimer) clearTimeout(policyFlashTimer);

  const isLib = banner.policy === 'liberal';
  policyRevealFlash.innerHTML = `
    <div class="policy-folder-card">
      <div class="policy-folder-kicker">${banner.chaos ? 'CHAOS · TOP DECK ENACTED' : 'OFFICIAL DECREE ENACTED'}</div>
      <div class="policy-folder-tile ${banner.policy}">
        ${isLib ? SVG.liberalDove : SVG.fascistCrest}
        <span>${banner.policy.toUpperCase()}</span>
      </div>
      <div class="policy-folder-sub">${isLib ? 'Liberal Article Enacted' : 'Fascist Article Enacted'}</div>
    </div>
  `;
  policyRevealFlash.classList.remove('hidden');
  policyFlashTimer = setTimeout(() => {
    policyRevealFlash.classList.add('hidden');
  }, 2400);
}

// ═══════════════ VOICE ENGINE INIT ═══════════════
const voice = new VoiceEngine(socket, {
  onStatusChange: (status) => renderVoiceDock(status),
  onSpeakingUpdate: (playerId, { speaking, level }) => {
    speakingState.set(playerId, { speaking, level });
    document.querySelectorAll(`[data-seat-id="${CSS.escape(playerId)}"]`).forEach((seatEl) => {
      seatEl.classList.toggle('is-speaking', speaking);
    });
    if (currentState && playerId === currentState.viewerId) {
      updateVuMeter(level);
    }
  },
  onPeerCountChange: () => {},
  onToast: (msg, type) => showToast(msg, type),
});

async function refreshMicList() {
  const inputs = await voice.listAudioInputs();
  const prev = voice.selectedDeviceId || selectMicDevice.value;
  selectMicDevice.innerHTML = '';
  if (!inputs.length) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'Default Microphone';
    selectMicDevice.appendChild(opt);
    return;
  }
  inputs.forEach((dev) => {
    const opt = document.createElement('option');
    opt.value = dev.deviceId;
    opt.textContent = dev.label;
    if (dev.deviceId === prev) opt.selected = true;
    selectMicDevice.appendChild(opt);
  });
}

function renderVoiceDock(status) {
  if (!status.joined) {
    btnJoinVoice.classList.remove('hidden');
    voiceStatusCluster.classList.add('hidden');
    voiceControlsCenter.classList.add('hidden');
    voiceControlsRight.classList.add('hidden');
    forceMuteBanner.classList.add('hidden');
    updateVuMeter(0);
    return;
  }

  btnJoinVoice.classList.add('hidden');
  voiceStatusCluster.classList.remove('hidden');
  voiceControlsCenter.classList.remove('hidden');
  voiceControlsRight.classList.remove('hidden');

  voiceConnDot.classList.toggle('warn', !status.micAvailable || status.forceMuted);
  voiceConnLabel.textContent = status.micAvailable ? 'ON AIR · AUDIO ONLY' : 'LISTEN-ONLY MODE';
  voicePeerSummary.textContent =
    status.peerCount === 0
      ? 'Voice ready · waiting for friends'
      : `${status.connectedPeers}/${status.peerCount} voice peer${status.peerCount === 1 ? '' : 's'} connected`;

  btnMute.classList.toggle('active-danger', status.effectivelyMuted);
  if (!status.micAvailable) {
    btnMuteIcon.innerHTML = SVG.micOff;
    btnMuteLabel.textContent = 'Enable Mic';
  } else if (status.effectivelyMuted) {
    btnMuteIcon.innerHTML = SVG.micOff;
    btnMuteLabel.textContent = status.pttEnabled && !status.userMuted && !status.forceMuted ? 'PTT Idle' : 'Muted';
  } else {
    btnMuteIcon.innerHTML = SVG.micOn;
    btnMuteLabel.textContent = 'Mic On';
  }

  btnPttToggle.classList.toggle('active-gold', status.pttEnabled);
  btnPttModeLabel.textContent = status.pttEnabled ? 'PTT Mode' : 'Open Mic';
  btnPttHold.classList.toggle('hidden', !status.pttEnabled);
  btnPttHold.classList.toggle('transmitting', status.pttEnabled && status.pttActive && !status.forceMuted);

  btnDeafen.classList.toggle('active-danger', status.deafened);
  btnDeafenIcon.innerHTML = status.deafened ? SVG.headphonesOff : SVG.headphones;
  btnDeafenLabel.textContent = status.deafened ? 'Deafened' : 'Deafen';

  if (status.forceMuted && status.forceMuteReason) {
    forceMuteBanner.textContent = `Table Voice Rule Active: ${status.forceMuteReason}`;
    forceMuteBanner.classList.remove('hidden');
  } else {
    forceMuteBanner.classList.add('hidden');
  }
}

// ═══════════════ SOCKET CONNECTION RESILIENCE ═══════════════
socket.on('disconnect', () => {
  if (currentRoomCode) {
    connLostBanner.classList.remove('hidden');
  }
});

socket.on('connect', async () => {
  connLostBanner.classList.add('hidden');
  if (!currentRoomCode) return;
  const session = loadSession(currentRoomCode);
  const savedName = localStorage.getItem('sh_name') || inputName.value.trim() || 'Delegate';
  if (session?.token) {
    const res = await emitWithAck('room:join', {
      roomCode: currentRoomCode,
      name: savedName,
      token: session.token,
    });
    if (res.ok) {
      showToast('Reconnected seamlessly to your table seat.', 'success');
      if (voice.joined) {
        voice.leaveVoice(true);
        await voice.joinVoice();
      }
    }
  }
});

socket.on('game:nudged', ({ byName }) => {
  sfx.nudgeChime();
  showToast(`${byName} rang the table bell — check if it's your turn!`, 'warn');
});

// ═══════════════ LANDING & ENTRY ═══════════════
function setEntryMode(mode) {
  entryMode = mode;
  tabCreate.classList.toggle('active', mode === 'create');
  tabJoin.classList.toggle('active', mode === 'join');
  tabCreate.setAttribute('aria-selected', String(mode === 'create'));
  tabJoin.setAttribute('aria-selected', String(mode === 'join'));
  joinCodeGroup.classList.toggle('hidden', mode !== 'join');
  btnEntrySubmit.textContent = mode === 'create' ? 'Open New Cabinet Table' : 'Join Cabinet Table';
  entryError.classList.add('hidden');
}

tabCreate.addEventListener('click', () => setEntryMode('create'));
tabJoin.addEventListener('click', () => setEntryMode('join'));

entryForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  entryError.classList.add('hidden');
  const name = inputName.value.trim();
  if (!name) {
    entryError.textContent = 'Please enter your delegate name.';
    entryError.classList.remove('hidden');
    return;
  }

  btnEntrySubmit.disabled = true;
  try {
    let res;
    if (entryMode === 'create') {
      res = await emitWithAck('room:create', { name });
    } else {
      const code = inputRoomCode.value.trim().toUpperCase();
      if (!code) throw new Error('Enter the 5-letter table code.');
      const saved = loadSession(code);
      res = await emitWithAck('room:join', {
        roomCode: code,
        name,
        token: saved?.token || null,
      });
    }

    if (!res.ok) throw new Error(res.error || 'Could not enter table.');

    currentRoomCode = res.roomCode;
    saveSession(res.roomCode, res.token, name);
    voice.setSelfPlayerId(res.playerId);

    const newUrl = `${window.location.pathname}?room=${encodeURIComponent(res.roomCode)}`;
    window.history.replaceState({}, '', newUrl);

    viewLanding.classList.add('hidden');
    viewRoom.classList.remove('hidden');

    if (inputAutoVoice.checked) {
      await voice.joinVoice();
      await refreshMicList();
    }
  } catch (err) {
    entryError.textContent = err.message;
    entryError.classList.remove('hidden');
  } finally {
    btnEntrySubmit.disabled = false;
  }
});

// ═══════════════ ROOM STATE SYNC ═══════════════
socket.on('room:state', (state) => {
  const prevPhase = currentState?.phase || null;
  currentState = state;
  currentRoomCode = state.code;
  voice.setSelfPlayerId(state.viewerId);

  if (chatMessages.length === 0 && Array.isArray(state.chat)) {
    chatMessages = [...state.chat];
    renderChat();
  }

  if (state.lastActionEvent && state.lastActionEvent.ts > lastPlayedEventTs) {
    lastPlayedEventTs = state.lastActionEvent.ts;
    sfx.playEvent(state.lastActionEvent.type);
  }

  if (state.lastPolicyBanner && state.phase !== 'LOBBY') {
    triggerPolicyFolderFlash(state.lastPolicyBanner);
  }

  if (state.phase !== 'EXECUTIVE_EXECUTE') pendingExecuteTarget = null;

  if (state.phase === 'LOBBY') {
    roleRevealed = false;
    shownOpeningRoleForGame = false;
    privateNotes.clear();
    modalRoleReveal.classList.add('hidden');
  } else if (
    !shownOpeningRoleForGame &&
    state.phase !== 'GAME_OVER' &&
    state.private?.role &&
    (prevPhase === 'LOBBY' || prevPhase === null)
  ) {
    shownOpeningRoleForGame = true;
    openOpeningRoleModal(state);
  }

  voice.setForceMute(Boolean(state.private?.forceMuted), state.private?.forceMuteReason || null);
  renderRoom(state);
});

socket.on('voice:state-update', ({ playerId, voice: voicePatch }) => {
  if (!currentState) return;
  const p = currentState.players.find((pl) => pl.id === playerId);
  if (p) {
    p.voice = { ...p.voice, ...voicePatch };
    renderSeats(currentState);
  }
});

socket.on('chat:new', (msg) => {
  chatMessages.push(msg);
  if (chatMessages.length > 120) chatMessages.shift();
  renderChat();
  if (!drawerOpen || activeDrawerTab !== 'chat') {
    unreadChatCount += 1;
    chatUnreadBadge.textContent = String(unreadChatCount);
    chatUnreadBadge.classList.remove('hidden');
  }
});

// ═══════════════ RENDERERS ═══════════════
function renderRoom(state) {
  headerRoomCode.textContent = state.code;
  lobbyInviteUrl.value = getInviteUrl(state.code);

  const isLobby = state.phase === 'LOBBY';
  headerRoundBadge.classList.toggle('hidden', isLobby);
  btnOpenMatrix.classList.toggle('hidden', isLobby);
  headerRoundBadge.textContent = `Session ${state.roundNumber}`;

  const hasConflict = (state.roundHistory || []).some((r) => r.claimConflict);
  conflictDot.classList.toggle('hidden', !hasConflict);

  panelLobby.classList.toggle('hidden', !isLobby);
  panelBoard.classList.toggle('hidden', isLobby);
  secretDossierWrap.classList.toggle('hidden', isLobby || state.phase === 'GAME_OVER');

  const headline = renderPhaseBanner(state);
  btnNudge.classList.toggle(
    'hidden',
    isLobby || state.phase === 'GAME_OVER' || state.phase === 'VOTE_REVEAL' || headline.yourTurn
  );

  renderSeats(state);

  if (isLobby) {
    renderLobby(state);
  } else {
    renderBoards(state);
    renderActionStage(state);
    renderSecretDossier(state);
    if (!modalMatrix.classList.contains('hidden')) {
      renderVoteMatrix(state);
    }
  }
  renderLogs(state.logs || []);
}

function getPhaseHeadline(state) {
  const pres = state.players.find((p) => p.id === state.presidentId);
  const cand = state.players.find((p) => p.id === state.chancellorCandidateId);
  const chanc = state.players.find((p) => p.id === state.chancellorId);
  const me = state.players.find((p) => p.id === state.viewerId);
  const isPres = Boolean(pres && me && pres.id === me.id);
  const isChanc = Boolean(chanc && me && chanc.id === me.id);

  switch (state.phase) {
    case 'LOBBY':
      return {
        tag: 'LOBBY',
        text: `${state.players.length}/10 seated — voice chat is live while everyone gathers.`,
        yourTurn: false,
      };
    case 'NOMINATE_CHANCELLOR':
      return {
        tag: state.isSpecialElection ? 'SPECIAL ELECTION' : 'NOMINATION',
        text: isPres
          ? 'Your turn — click a glowing delegate plaque to nominate them as Chancellor.'
          : `Awaiting Presidential Candidate ${pres?.name || '...'} to nominate a Chancellor.`,
        yourTurn: isPres,
      };
    case 'VOTING': {
      const myVote = state.private?.myVote;
      const aliveCount = state.players.filter((p) => p.alive).length;
      const votedCount = state.players.filter((p) => p.alive && p.hasVoted).length;
      return {
        tag: 'BALLOT OPEN',
        text: me?.alive && !myVote
          ? `Vote JA! or NEIN! for ${pres?.name} (Pres) & ${cand?.name} (Chanc) — ${votedCount}/${aliveCount} voted.`
          : `Ballot open for ${pres?.name} & ${cand?.name} (${votedCount}/${aliveCount} voted).`,
        yourTurn: Boolean(me?.alive && !myVote),
      };
    }
    case 'VOTE_REVEAL': {
      const r = state.lastVoteResult;
      return {
        tag: r?.passed ? 'ELECTED' : 'REJECTED',
        text: r
          ? `Ballot ${r.passed ? 'PASSED' : 'FAILED'} (${r.jaCount} JA – ${r.neinCount} NEIN) for ${r.presidentName} & ${r.chancellorName}.`
          : 'Tallying ballots...',
        yourTurn: false,
      };
    }
    case 'LEGISLATIVE_PRESIDENT':
      return {
        tag: 'LEGISLATIVE',
        text: isPres
          ? 'Your turn — inspect 3 policy tiles and discard 1.'
          : `President ${pres?.name} is drawing 3 policy tiles in secret...`,
        yourTurn: isPres,
      };
    case 'LEGISLATIVE_CHANCELLOR':
      return {
        tag: 'LEGISLATIVE',
        text: isChanc
          ? 'Your turn — choose 1 of the 2 policy tiles to ENACT.'
          : `Chancellor ${chanc?.name} is selecting a policy to enact...`,
        yourTurn: isChanc,
      };
    case 'VETO_CONFIRM':
      return {
        tag: 'VETO PROPOSED',
        text: isPres
          ? `Chancellor ${chanc?.name} proposed a VETO — approve or reject below.`
          : `Chancellor ${chanc?.name} proposed a Veto — awaiting President ${pres?.name}.`,
        yourTurn: isPres,
      };
    case 'EXECUTIVE_PEEK':
      return {
        tag: 'POLICY PEEK',
        text: isPres
          ? 'Executive Power — review the top 3 policy cards privately below.'
          : `President ${pres?.name} is examining the top 3 deck cards...`,
        yourTurn: isPres,
      };
    case 'EXECUTIVE_INVESTIGATE':
      return {
        tag: 'INVESTIGATE',
        text: isPres
          ? 'Executive Power — click a delegate plaque to inspect their Party Membership!'
          : `President ${pres?.name} is selecting a delegate to investigate...`,
        yourTurn: isPres,
      };
    case 'EXECUTIVE_INVESTIGATE_RESULT':
      return {
        tag: 'INVESTIGATION',
        text: isPres
          ? 'Review the confidential loyalty file below, then continue.'
          : `President ${pres?.name} is reading the loyalty dossier...`,
        yourTurn: isPres,
      };
    case 'EXECUTIVE_SPECIAL_ELECTION':
      return {
        tag: 'SPECIAL ELECTION',
        text: isPres
          ? 'Executive Power — click any living delegate plaque to pick the next President!'
          : `President ${pres?.name} is appointing a Special Election President...`,
        yourTurn: isPres,
      };
    case 'EXECUTIVE_EXECUTE':
      return {
        tag: 'EXECUTION',
        text: isPres
          ? 'Executive Power — select a delegate plaque to EXECUTE them!'
          : `President ${pres?.name} is deciding who to execute...`,
        yourTurn: isPres,
      };
    case 'TERM_END':
      return {
        tag: 'DEBATE & CLAIMS',
        text: isPres
          ? 'Log your policy claim (truth or bluff) and click END TERM when debate finishes.'
          : isChanc
            ? 'Log what policies you received — waiting for President to click END TERM.'
            : `Debate open! Waiting for President ${pres?.name} to log claims and END TERM.`,
        yourTurn: isPres || isChanc,
      };
    case 'GAME_OVER':
      return {
        tag: state.winner === 'liberal' ? 'LIBERAL VICTORY' : 'FASCIST VICTORY',
        text: state.winReason,
        yourTurn: false,
      };
    default:
      return { tag: state.phase, text: '', yourTurn: false };
  }
}

function renderPhaseBanner(state) {
  const info = getPhaseHeadline(state);
  phaseTag.textContent = info.tag;
  phaseText.textContent = info.text;
  phaseBanner.classList.toggle('your-turn', info.yourTurn);
  return info;
}

function getSeatActionLabel(phase) {
  switch (phase) {
    case 'NOMINATE_CHANCELLOR': return 'Nominate Chancellor';
    case 'EXECUTIVE_INVESTIGATE': return 'Investigate Party';
    case 'EXECUTIVE_SPECIAL_ELECTION': return 'Appoint President';
    case 'EXECUTIVE_EXECUTE': return 'Select for Execution';
    default: return 'Select';
  }
}

const NOTE_CYCLE = ['', 'trust', 'suspect', 'fascist'];
const NOTE_LABELS = { '': '?', trust: 'Trust', suspect: 'Sus', fascist: 'Fas!' };

function buildSeatCardHtml(p, state) {
  const isHost = state.viewerId === state.hostId;
  const isSelf = p.id === state.viewerId;
  const isLobby = state.phase === 'LOBBY';
  const isDangerSelect = state.phase === 'EXECUTIVE_EXECUTE';
  const showSecretOnSeats = state.phase === 'GAME_OVER' || roleRevealed;
  const actionLabel = getSeatActionLabel(state.phase);
  const speak = speakingState.get(p.id);
  const isSpeaking = Boolean(speak?.speaking);
  const myNote = privateNotes.get(p.id) || '';

  let micBadgeClass = 'offline';
  let micBadgeSvg = SVG.micOff;
  let voiceSubtitle = p.isBot ? 'AI Delegate' : p.connected ? 'Voice off' : 'Reconnecting...';

  if (p.isBot) {
    micBadgeClass = 'offline';
    micBadgeSvg = SVG.radio;
  } else if (p.voice.joined) {
    if (p.forceMuted) {
      micBadgeClass = 'muted';
      micBadgeSvg = SVG.micOff;
      voiceSubtitle = 'Silenced by rule';
    } else if (p.voice.deafened) {
      micBadgeClass = 'muted';
      micBadgeSvg = SVG.headphonesOff;
      voiceSubtitle = 'Deafened';
    } else if (!p.voice.micAvailable) {
      micBadgeClass = 'offline';
      micBadgeSvg = SVG.headphones;
      voiceSubtitle = 'Listen-only';
    } else if (p.voice.muted) {
      micBadgeClass = 'muted';
      micBadgeSvg = SVG.micOff;
      voiceSubtitle = 'Muted';
    } else {
      micBadgeClass = 'live';
      micBadgeSvg = SVG.micOn;
      voiceSubtitle = 'On air';
    }
  }

  const badges = [];
  if (p.isPresident) badges.push('<span class="tag tag-president">President</span>');
  if (p.isChancellor) badges.push('<span class="tag tag-chancellor">Chancellor</span>');
  if (p.isChancellorCandidate) badges.push('<span class="tag tag-nominee">Nominee</span>');
  if (p.isTermLimited && state.phase === 'NOMINATE_CHANCELLOR') badges.push('<span class="tag tag-term">Term Limited</span>');
  if (p.confirmedNotHitler && p.alive) badges.push('<span class="tag tag-cleared">Not Hitler ✓</span>');
  if (p.hasVoted) badges.push('<span class="tag tag-voted">Ballot Cast ✓</span>');
  if (p.isHost && isLobby) badges.push('<span class="tag tag-host">Host</span>');
  if (p.isBot) badges.push('<span class="tag tag-bot">Bot</span>');

  if (showSecretOnSeats) {
    if (p.visibleRole === 'hitler') badges.push('<span class="tag tag-role-hitler">HITLER</span>');
    else if (p.visibleRole === 'fascist') badges.push('<span class="tag tag-role-fascist">FASCIST</span>');
    else if (p.visibleRole === 'liberal') badges.push('<span class="tag tag-role-liberal">LIBERAL</span>');
    else if (p.visibleParty) badges.push(`<span class="tag tag-role-${p.visibleParty}">Inv: ${p.visibleParty}</span>`);
  }

  const ballotStamp = p.revealedVote
    ? `<div class="seat-ballot-stamp ${p.revealedVote.toLowerCase()}">${p.revealedVote}!</div>`
    : '';

  const deadStamp = !p.alive ? `<div class="seat-dead-stamp">EXECUTED</div>` : '';

  const canRemoveBot = isHost && isLobby && p.isBot;
  const canAudioControl = !isSelf && !p.isBot && p.voice.joined;
  const canPrivateNote = !isSelf && !isLobby && state.phase !== 'GAME_OVER';

  const cardClasses = [
    'seat-card',
    isSelf ? 'is-self' : '',
    !p.alive ? 'is-dead' : '',
    isSpeaking ? 'is-speaking' : '',
    p.selectable ? 'is-selectable' : '',
    p.selectable && isDangerSelect ? 'danger-select' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return `
    <div class="${cardClasses}" data-seat-id="${escapeHtml(p.id)}" data-selectable="${p.selectable ? '1' : '0'}">
      ${ballotStamp}
      ${deadStamp}
      <div class="seat-top">
        <div class="seat-avatar-wrap">
          <div class="seat-avatar" style="box-shadow: inset 0 0 0 2px ${escapeHtml(p.avatarColor)}44;">
            ${getPortraitSvg(p.avatarId)}
          </div>
          <span class="seat-mic-badge ${micBadgeClass}" title="${escapeHtml(voiceSubtitle)}">${micBadgeSvg}</span>
        </div>

        <div class="seat-identity">
          <span class="seat-name">${escapeHtml(p.name)}${isSelf ? ' (You)' : ''}</span>
          <div class="seat-sub">
            <span>${escapeHtml(voiceSubtitle)}</span>
            <span class="voice-eq" aria-hidden="true"><span></span><span></span><span></span><span></span></span>
          </div>
        </div>

        <div class="seat-actions-col">
          ${
            canPrivateNote
              ? `<button class="note-pill ${myNote ? `note-${myNote}` : ''}" data-cycle-note="${escapeHtml(p.id)}" title="Private suspicion note (only you see this)">${NOTE_LABELS[myNote]}</button>`
              : ''
          }
          ${
            canAudioControl
              ? `<button class="seat-peer-btn" data-peer-audio="${escapeHtml(p.id)}" title="Adjust ${escapeHtml(p.name)}'s volume">${SVG.volume}</button>`
              : canRemoveBot
                ? `<button class="seat-peer-btn" data-remove-bot="${escapeHtml(p.id)}" title="Remove AI delegate">✕</button>`
                : ''
          }
        </div>
      </div>

      ${badges.length ? `<div class="seat-badges">${badges.join('')}</div>` : ''}
      ${p.selectable ? `<div class="seat-select-cta">${escapeHtml(actionLabel)}</div>` : ''}
    </div>
  `;
}

function renderSeats(state) {
  if (state.phase === 'LOBBY') {
    lobbySeatsGrid.innerHTML = state.players.map((p) => buildSeatCardHtml(p, state)).join('');
    return;
  }

  const half = Math.ceil(state.players.length / 2);
  seatsLeft.innerHTML = state.players.slice(0, half).map((p) => buildSeatCardHtml(p, state)).join('');
  seatsRight.innerHTML = state.players.slice(half).map((p) => buildSeatCardHtml(p, state)).join('');
}

const ROLE_PREVIEW = {
  5: '5 delegates: 3 Liberals · 1 Fascist · 1 Hitler (Hitler knows Fascist) · Policy Peek board',
  6: '6 delegates: 4 Liberals · 1 Fascist · 1 Hitler (Hitler knows Fascist) · Policy Peek board',
  7: '7 delegates: 4 Liberals · 2 Fascists · 1 Hitler (blind) · Investigate + Special Election board',
  8: '8 delegates: 5 Liberals · 2 Fascists · 1 Hitler (blind) · Investigate + Special Election board',
  9: '9 delegates: 5 Liberals · 3 Fascists · 1 Hitler (blind) · Double Investigate + Special Election board',
  10: '10 delegates: 6 Liberals · 3 Fascists · 1 Hitler (blind) · Double Investigate + Special Election board',
};

function renderLobby(state) {
  const isHost = state.viewerId === state.hostId;
  const count = state.players.length;

  lobbySeatCount.textContent = `${count} / 10`;
  lobbyRolePreview.textContent =
    ROLE_PREVIEW[count] ||
    `Need ${Math.max(0, 5 - count)} more delegate${5 - count === 1 ? '' : 's'} to reach 5 · Voice chat is already live`;

  hostActionsWrap.classList.toggle('hidden', !isHost);
  waitingHostNote.classList.toggle('hidden', isHost);

  btnStartGame.disabled = count < 5 || count > 10;
  btnStartGame.textContent =
    count < 5
      ? `Open Session (Need ${5 - count} More)`
      : `Open Session with ${count} Delegates`;
  btnFillBots.disabled = count >= 5;
  btnAddBot.disabled = count >= 10;

  settingAutoMuteDead.checked = Boolean(state.settings.autoMuteDead);
  settingLegislativeSilence.checked = Boolean(state.settings.legislativeSilence);
  settingManualEndTerm.checked = Boolean(state.settings.manualEndTerm);
  settingShuffleSeats.checked = Boolean(state.settings.shuffleSeats);

  [settingAutoMuteDead, settingLegislativeSilence, settingManualEndTerm, settingShuffleSeats].forEach(
    (inp) => { inp.disabled = !isHost; }
  );
}

const POWER_META = {
  peek: { svg: SVG.powerPeek, label: 'Policy Peek' },
  investigate: { svg: SVG.powerInvestigate, label: 'Investigate' },
  special_election: { svg: SVG.powerSpecial, label: 'Special Election' },
  execute: { svg: SVG.powerExecute, label: 'Execute' },
};

function renderBoards(state) {
  liberalCounter.textContent = `${state.liberalPolicies} / 5`;
  fascistCounter.textContent = `${state.fascistPolicies} / 6`;
  deckDrawCount.textContent = String(state.drawPileCount);
  deckDiscardCount.textContent = String(state.discardPileCount);
  vetoStatusText.textContent = state.vetoUnlocked ? 'VETO UNLOCKED' : 'Veto at 5F';

  if (state.roleBreakdown) {
    const rb = state.roleBreakdown;
    mathFactions.innerHTML = `<span class="math-lib">${rb.liberals} Lib</span> · <span class="math-fas">${rb.fascists} Fas</span> · <span class="math-fas">1 Hitler</span>`;
  }
  if (state.unenactedPolicies) {
    mathUnenacted.innerHTML = `<span class="math-lib">${state.unenactedPolicies.liberal} Liberal</span> · <span class="math-fas">${state.unenactedPolicies.fascist} Fascist</span>`;
  }

  const tierLabels = {
    small: '5–6 DELEGATES BOARD',
    medium: '7–8 DELEGATES BOARD',
    large: '9–10 DELEGATES BOARD',
  };
  fascistTierBadge.textContent = tierLabels[state.boardTier] || '5–6 DELEGATES BOARD';

  let libHtml = '';
  for (let i = 1; i <= 5; i += 1) {
    const enacted = i <= state.liberalPolicies;
    const isWin = i === 5;
    libHtml += `
      <div class="policy-slot ${enacted ? 'enacted-liberal' : ''}">
        ${
          enacted
            ? `<span class="slot-svg">${SVG.liberalDove}</span><span class="slot-label">LIBERAL</span>`
            : isWin
              ? `<span class="slot-svg">${SVG.victorySeal}</span><span class="slot-label">LIBERAL WIN</span>`
              : `<span class="slot-num">${i}</span><span class="slot-label">Article ${i}</span>`
        }
      </div>
    `;
  }
  liberalSlots.innerHTML = libHtml;

  electionTrackerPips.querySelectorAll('.dial-pip').forEach((pip) => {
    const idx = Number(pip.dataset.idx);
    pip.classList.toggle('filled', idx <= state.electionTracker);
  });

  let fasHtml = '';
  for (let i = 1; i <= 6; i += 1) {
    const enacted = i <= state.fascistPolicies;
    const powerKey = state.fascistPowers[i - 1];
    const meta = powerKey ? POWER_META[powerKey] : null;
    const isWin = i === 6;
    const isVeto = i === 5;
    const danger = i >= 4;

    let innerHtml = `<span class="slot-num">${i}</span><span class="slot-label">Decree ${i}</span>`;
    if (enacted) {
      innerHtml = `<span class="slot-svg">${SVG.fascistCrest}</span><span class="slot-label">${isVeto ? 'FASCIST · VETO' : 'FASCIST'}</span>`;
    } else if (isWin) {
      innerHtml = `<span class="slot-svg">${SVG.hitlerSkull}</span><span class="slot-label">FASCIST WIN</span>`;
    } else if (meta) {
      innerHtml = `<span class="slot-svg">${meta.svg}</span><span class="slot-label">${isVeto ? `${meta.label} + Veto` : meta.label}</span>`;
    }

    fasHtml += `
      <div class="policy-slot ${enacted ? 'enacted-fascist' : ''} ${danger && !enacted ? 'danger-zone' : ''}">
        ${innerHtml}
      </div>
    `;
  }
  fascistSlots.innerHTML = fasHtml;

  hitlerDangerPill.classList.toggle('active-danger', state.hitlerDangerZone);
  hitlerDangerPill.textContent = state.hitlerDangerZone
    ? 'DANGER ZONE: HITLER CHANCELLOR = INSTANT WIN!'
    : '3+ FASCIST = HITLER CHANCELLOR WINS';
}

function renderActionStage(state) {
  const me = state.players.find((p) => p.id === state.viewerId);
  const priv = state.private || {};
  const pres = state.players.find((p) => p.id === state.presidentId);
  const cand = state.players.find((p) => p.id === state.chancellorCandidateId);

  actionStage.className = 'action-stage';

  // 1. VOTING
  if (state.phase === 'VOTING') {
    if (!me?.alive) {
      actionStage.innerHTML = `
        <h3 class="stage-title">Parliamentary Ballot in Progress</h3>
        <p class="stage-desc">You have been executed and cannot cast a ballot. Observe silently.</p>
      `;
      return;
    }
    const myVote = priv.myVote;
    actionStage.innerHTML = `
      <h3 class="stage-title">Cast Your Secret Ballot</h3>
      <p class="stage-desc">
        Elect <strong>${escapeHtml(pres?.name)}</strong> as President &amp;
        <strong>${escapeHtml(cand?.name)}</strong> as Chancellor?
        ${myVote ? `<br/><span style="color: var(--brass-bright);">Ballot locked: <strong>${myVote}!</strong> (you may switch until all vote)</span>` : ''}
      </p>
      <div class="ballot-choices">
        <button class="ballot-card ballot-ja ${myVote === 'JA' ? 'selected' : ''}" data-cast-vote="JA">
          JA! <small>Approve Ticket</small>
        </button>
        <button class="ballot-card ballot-nein ${myVote === 'NEIN' ? 'selected' : ''}" data-cast-vote="NEIN">
          NEIN! <small>Reject Ticket</small>
        </button>
      </div>
    `;
    return;
  }

  // 2. VOTE REVEAL
  if (state.phase === 'VOTE_REVEAL' && state.lastVoteResult) {
    const r = state.lastVoteResult;
    actionStage.innerHTML = `
      <h3 class="stage-title">${r.passed ? 'Government Elected!' : 'Government Rejected!'}</h3>
      <p class="stage-desc">
        <strong>${r.jaCount} JA!</strong> vs <strong>${r.neinCount} NEIN!</strong> —
        ${r.passed ? `${escapeHtml(r.presidentName)} &amp; ${escapeHtml(r.chancellorName)} enter Legislative Session.` : 'Election tracker advances...'}
      </p>
    `;
    return;
  }

  // 3. PRESIDENT DISCARD 1 OF 3
  if (state.phase === 'LEGISLATIVE_PRESIDENT' && priv.presidentHand) {
    actionStage.innerHTML = `
      <h3 class="stage-title">President's Policy Hand</h3>
      <p class="stage-desc">Choose <strong>1 policy tile to DISCARD</strong>. The remaining 2 are passed secretly to the Chancellor.</p>
      <div class="policy-cards-row">
        ${priv.presidentHand
          .map(
            (card, idx) => `
          <button class="policy-tile-btn tile-${card}" data-pres-discard="${idx}">
            <span class="tile-svg">${card === 'liberal' ? SVG.liberalDove : SVG.fascistCrest}</span>
            <span class="tile-title">${card.toUpperCase()}</span>
            <span class="tile-action">Discard</span>
          </button>`
          )
          .join('')}
      </div>
    `;
    return;
  }

  // 4. CHANCELLOR ENACT 1 OF 2 (+ OPTIONAL VETO)
  if (state.phase === 'LEGISLATIVE_CHANCELLOR' && priv.chancellorHand) {
    actionStage.innerHTML = `
      <h3 class="stage-title">Chancellor's Policy Hand</h3>
      <p class="stage-desc">Choose <strong>1 policy tile to ENACT</strong> onto the Cabinet Board. The other tile is discarded.</p>
      <div class="policy-cards-row">
        ${priv.chancellorHand
          .map(
            (card, idx) => `
          <button class="policy-tile-btn tile-${card}" data-chanc-enact="${idx}">
            <span class="tile-svg">${card === 'liberal' ? SVG.liberalDove : SVG.fascistCrest}</span>
            <span class="tile-title">${card.toUpperCase()}</span>
            <span class="tile-action">Enact Policy</span>
          </button>`
          )
          .join('')}
      </div>
      ${
        priv.canProposeVeto
          ? `<button class="btn btn-gold btn-sm" id="btn-propose-veto">Propose Veto (Discard Both)</button>`
          : ''
      }
    `;
    return;
  }

  // 5. VETO CONFIRM
  if (state.phase === 'VETO_CONFIRM' && priv.awaitingVetoResponse) {
    actionStage.innerHTML = `
      <h3 class="stage-title">Veto Requested by Chancellor</h3>
      <p class="stage-desc">Approve to discard both policies (advances Election Tracker by 1), or Reject to compel enactment.</p>
      <div class="ballot-choices">
        <button class="btn btn-gold btn-lg" data-veto-resp="true">Approve Veto</button>
        <button class="btn btn-crimson btn-lg" data-veto-resp="false">Reject Veto</button>
      </div>
    `;
    return;
  }

  // 6. POLICY PEEK
  if (state.phase === 'EXECUTIVE_PEEK' && priv.peekCards) {
    actionStage.innerHTML = `
      <h3 class="stage-title">Secret Policy Peek (Top 3 Deck Cards)</h3>
      <p class="stage-desc">Only you see these tiles from top (#1) to bottom (#3). Report honestly — or deceive the cabinet!</p>
      <div class="policy-cards-row">
        ${priv.peekCards
          .map(
            (card, idx) => `
          <div class="policy-tile-btn policy-tile-static tile-${card}">
            <span class="tile-action">Next #${idx + 1}</span>
            <span class="tile-svg">${card === 'liberal' ? SVG.liberalDove : SVG.fascistCrest}</span>
            <span class="tile-title">${card.toUpperCase()}</span>
          </div>`
          )
          .join('')}
      </div>
      <button class="btn btn-gold" id="btn-peek-done">Acknowledge &amp; Continue</button>
    `;
    return;
  }

  // 7. INVESTIGATION RESULT
  if (state.phase === 'EXECUTIVE_INVESTIGATE_RESULT' && priv.pendingInvestigation) {
    const inv = priv.pendingInvestigation;
    const isLib = inv.party === 'liberal';
    actionStage.innerHTML = `
      <h3 class="stage-title">Confidential Party Loyalty Dossier</h3>
      <p class="stage-desc">
        <strong>${escapeHtml(inv.targetName)}</strong> is a registered member of the
        <strong style="color: ${isLib ? 'var(--lib-bright)' : 'var(--fas-bright)'};">
          ${inv.party.toUpperCase()} PARTY
        </strong>.
        <br/><small>(Hitler's party membership card always reads Fascist.)</small>
      </p>
      <button class="btn btn-gold" id="btn-inv-done">Close Dossier &amp; Continue</button>
    `;
    return;
  }

  // 8. EXECUTION CONFIRMATION
  if (state.phase === 'EXECUTIVE_EXECUTE' && pendingExecuteTarget) {
    const target = state.players.find((p) => p.id === pendingExecuteTarget);
    if (target) {
      actionStage.innerHTML = `
        <h3 class="stage-title">Confirm Formal Execution</h3>
        <p class="stage-desc">
          Execute <strong>${escapeHtml(target.name)}</strong>?
          They will be permanently eliminated (and silenced if auto-mute is on). Executing Hitler wins the game for Liberals!
        </p>
        <div class="ballot-choices">
          <button class="btn btn-crimson btn-lg" id="btn-confirm-execute">Execute ${escapeHtml(target.name)}</button>
          <button class="btn btn-ghost" id="btn-cancel-execute">Cancel</button>
        </div>
      `;
      return;
    }
  }

  // 9. POST-LEGISLATIVE DEBATE & STRUCTURED CLAIMS (END TERM GATE)
  if (state.phase === 'TERM_END' && state.currentTermRecord) {
    const term = state.currentTermRecord;
    const presClaims = ['3F', '2F1L', '1F2L', '3L'];
    const chancClaims = ['2F', '1F1L', '2L'];

    actionStage.innerHTML = `
      <h3 class="stage-title">Floor Debate &amp; Policy Claims</h3>
      <p class="stage-desc">
        Discuss on voice and record claims in the <strong>Vote Matrix (H)</strong> before passing the presidency.
      </p>

      ${
        term.claimConflict
          ? `<div class="conflict-banner">CLAIM CONFLICT DETECTED — ${escapeHtml(term.presidentName)} (${term.presClaim || '?'}) vs ${escapeHtml(term.chancellorName)} (${term.chancClaim || '?'}) cannot both be true!</div>`
          : ''
      }

      <div class="claims-grid">
        <div class="claim-box">
          <div class="claim-box-title">
            <span>President: ${escapeHtml(term.presidentName)}</span>
            <span>${term.presClaim ? `Claimed ${term.presClaim}` : 'No claim yet'}</span>
          </div>
          ${
            priv.canClaimPres
              ? `<div class="claim-chips">
                  ${presClaims
                    .map(
                      (c) =>
                        `<button class="claim-chip ${term.presClaim === c ? 'active' : ''}" data-claim="${c}">${c}</button>`
                    )
                    .join('')}
                 </div>`
              : `<div class="claim-status-pill">${term.presClaim ? `Drew ${term.presClaim}` : 'Awaiting verbal/logged claim...'}</div>`
          }
        </div>

        <div class="claim-box">
          <div class="claim-box-title">
            <span>Chancellor: ${escapeHtml(term.chancellorName)}</span>
            <span>${term.chancClaim ? `Claimed ${term.chancClaim}` : 'No claim yet'}</span>
          </div>
          ${
            priv.canClaimChanc
              ? `<div class="claim-chips">
                  ${chancClaims
                    .map(
                      (c) =>
                        `<button class="claim-chip ${term.chancClaim === c ? 'active' : ''}" data-claim="${c}">${c}</button>`
                    )
                    .join('')}
                 </div>`
              : `<div class="claim-status-pill">${term.chancClaim ? `Received ${term.chancClaim}` : 'Awaiting verbal/logged claim...'}</div>`
          }
        </div>
      </div>

      ${
        priv.canEndTerm
          ? `<button class="btn btn-crimson btn-lg" id="btn-end-term">End Term &amp; Pass Presidency →</button>`
          : `<p class="muted-text" style="margin:0;">Waiting for President <strong>${escapeHtml(term.presidentName)}</strong> to click End Term...</p>`
      }
    `;
    return;
  }

  // 10. GAME OVER
  if (state.phase === 'GAME_OVER') {
    const isHost = state.viewerId === state.hostId;
    actionStage.classList.add('gameover-banner', `win-${state.winner}`);
    actionStage.innerHTML = `
      <h3 class="stage-title">${state.winner === 'liberal' ? 'LIBERALS PREVAIL!' : 'FASCISTS SEIZE POWER!'}</h3>
      <p class="stage-desc">${escapeHtml(state.winReason)}</p>
      <div class="gameover-roles-grid">
        ${state.players
          .map(
            (p) =>
              `<span class="role-chip ${p.visibleRole || ''}">${escapeHtml(p.name)} — <strong>${(p.visibleRole || '').toUpperCase()}</strong></span>`
          )
          .join('')}
      </div>
      <div class="ballot-choices">
        ${
          isHost
            ? `<button class="btn btn-gold btn-lg" id="btn-rematch">Play Again (Voice Stays Connected)</button>`
            : ''
        }
        <button class="btn btn-ghost" id="btn-gameover-matrix">Inspect Full Vote &amp; Claim Matrix</button>
      </div>
    `;
    return;
  }

  actionStage.classList.add('hidden');
}

function buildRoleInfo(priv) {
  const emblem =
    priv.role === 'hitler'
      ? SVG.hitlerSkull
      : priv.role === 'fascist'
        ? SVG.fascistCrest
        : SVG.liberalDove;

  const roleDesc =
    priv.role === 'hitler'
      ? 'Win by enacting 6 Fascist policies OR being elected Chancellor after 3+ Fascist policies.'
      : priv.role === 'fascist'
        ? 'Sow distrust, shield Hitler, enact 6 Fascist policies, or elect Hitler Chancellor after 3+ Fascist policies.'
        : 'Enact 5 Liberal policies OR uncover and assassinate Secret Hitler.';

  return { emblem, roleDesc };
}

function openOpeningRoleModal(state) {
  const priv = state.private || {};
  if (!priv.role) return;
  const { emblem, roleDesc } = buildRoleInfo(priv);

  const alliesHtml =
    priv.knownTeammates && priv.knownTeammates.length > 0
      ? `<div style="margin-top:8px; padding-top:8px; border-top:1px dashed rgba(29,21,16,0.25);">
           <strong>Your Known Fascist Allies:</strong><br/>
           ${priv.knownTeammates
             .map((t) => `${escapeHtml(t.name)} (<strong>${t.role.toUpperCase()}</strong>)`)
             .join(' · ')}
         </div>`
      : priv.role === 'hitler'
        ? `<div style="margin-top:8px; font-size:0.78rem; opacity:0.85;">In 7–10 player sessions, Fascists know you, but you do not know them.</div>`
        : '';

  roleRevealCard.innerHTML = `
    <div class="dossier-stamp-top">
      <span>TOP SECRET ASSIGNMENT</span>
      <span>EYES ONLY</span>
    </div>
    <div class="role-reveal-emblem ${priv.role}">${emblem}</div>
    <h3 class="role-reveal-title ${priv.role}">${priv.role.toUpperCase()}</h3>
    <div class="dossier-party-sub">${(priv.party || '').toUpperCase()} PARTY MEMBERSHIP</div>
    <div class="role-reveal-box">
      ${roleDesc}
      ${alliesHtml}
    </div>
    <button class="btn btn-crimson btn-lg" id="btn-seal-opening-role" style="width:100%;">
      Seal Envelope &amp; Enter Session
    </button>
  `;
  modalRoleReveal.classList.remove('hidden');
}

function renderSecretDossier(state) {
  const priv = state.private || {};
  btnPeekRoleLabel.textContent = roleRevealed ? 'Seal Envelope (R)' : 'Secret Envelope (R)';
  secretDossierCard.classList.toggle('hidden', !roleRevealed);
  if (!roleRevealed || !priv.role) return;

  const { emblem, roleDesc } = buildRoleInfo(priv);
  const teammatesHtml =
    priv.knownTeammates && priv.knownTeammates.length > 0
      ? `<div class="dossier-section">
           <strong>Known Fascist Allies:</strong><br/>
           ${priv.knownTeammates
             .map((t) => `${escapeHtml(t.name)} (<strong>${t.role.toUpperCase()}</strong>)`)
             .join('<br/>')}
         </div>`
      : priv.role === 'hitler'
        ? `<div class="dossier-section">In 7–10 player sessions, your Fascist allies know you, but you do not know them.</div>`
        : '';

  const invHtml =
    priv.investigations && priv.investigations.length > 0
      ? `<div class="dossier-section">
           <strong>Your Investigations:</strong><br/>
           ${priv.investigations
             .map((r) => `${escapeHtml(r.targetName)} → <strong>${r.party.toUpperCase()}</strong>`)
             .join('<br/>')}
         </div>`
      : '';

  secretDossierCard.innerHTML = `
    <div class="dossier-stamp-top">
      <span>TOP SECRET DOSSIER</span>
      <span>EYES ONLY</span>
    </div>
    <div class="dossier-role-hero">
      <div class="dossier-role-emblem ${priv.role}">${emblem}</div>
      <div>
        <h4 class="dossier-role-title ${priv.role}">${priv.role.toUpperCase()}</h4>
        <div class="dossier-party-sub">${(priv.party || '').toUpperCase()} PARTY</div>
      </div>
    </div>
    <div class="dossier-desc">${roleDesc}</div>
    ${teammatesHtml}
    ${invHtml}
  `;
}

function renderVoteMatrix(state) {
  const history = state.roundHistory || [];
  if (history.length === 0) {
    matrixTableWrap.innerHTML = `<div style="padding:20px; text-align:center; color:var(--ink-muted);">No ballots have completed yet. Cast the first vote to populate the Vote &amp; Claim Matrix!</div>`;
    return;
  }

  const players = state.players;
  const headerCells = players.map((p) => `<th>${escapeHtml(p.name.replace(/ \[Bot\]/i, ''))}</th>`).join('');

  const rowsHtml = [...history]
    .reverse()
    .map((r) => {
      const voteCells = players
        .map((p) => {
          const v = r.votes[p.id];
          if (!v) return `<td class="mv-muted">—</td>`;
          return `<td><span class="mv-chip ${v === 'JA' ? 'mv-ja' : 'mv-nein'}">${v}</span></td>`;
        })
        .join('');

      let outcomeBadge = `<span class="mv-muted">${escapeHtml(r.outcome)}</span>`;
      if (r.outcome === 'liberal' || r.outcome === 'chaos_liberal') {
        outcomeBadge = `<span class="mv-chip mv-lib">${r.outcome === 'chaos_liberal' ? 'CHAOS LIB' : 'LIBERAL'}</span>`;
      } else if (r.outcome === 'fascist' || r.outcome === 'chaos_fascist') {
        outcomeBadge = `<span class="mv-chip mv-fas">${r.outcome === 'chaos_fascist' ? 'CHAOS FAS' : 'FASCIST'}</span>`;
      } else if (r.outcome === 'rejected') {
        outcomeBadge = `<span class="mv-chip mv-nein">REJECTED</span>`;
      } else if (r.outcome === 'veto') {
        outcomeBadge = `<span class="mv-chip">VETOED</span>`;
      }

      const claimsCell = r.claimConflict
        ? `<span class="mv-conflict">CONFLICT (${r.presClaim || '?'} vs ${r.chancClaim || '?'})</span>`
        : r.presClaim || r.chancClaim
          ? `P: <strong>${r.presClaim || '—'}</strong> · C: <strong>${r.chancClaim || '—'}</strong>`
          : `<span class="mv-muted">—</span>`;

      return `
        <tr class="${r.claimConflict ? 'row-conflict' : ''}">
          <td><strong>#${r.round}</strong>${r.isSpecialElection ? ' ★' : ''}</td>
          <td>${escapeHtml(r.presidentName)} → ${escapeHtml(r.chancellorName)}</td>
          ${voteCells}
          <td>${outcomeBadge}</td>
          <td>${claimsCell}</td>
          <td>${r.executiveNote ? escapeHtml(r.executiveNote) : '<span class="mv-muted">—</span>'}</td>
        </tr>
      `;
    })
    .join('');

  matrixTableWrap.innerHTML = `
    <table class="matrix-table">
      <thead>
        <tr>
          <th>#</th>
          <th>Pres → Chanc</th>
          ${headerCells}
          <th>Result</th>
          <th>Claims</th>
          <th>Power</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  `;
}

function openAvatarModal() {
  if (!currentState) return;
  const me = currentState.players.find((p) => p.id === currentState.viewerId);
  const myAvatar = me ? me.avatarId : 0;

  avatarPickerGrid.innerHTML = PORTRAITS.map(
    (portrait, idx) => `
      <button class="avatar-option ${idx === myAvatar ? 'selected' : ''}" data-pick-avatar="${idx}">
        <span class="avatar-option-pic">${portrait.svg}</span>
        <span>${escapeHtml(portrait.name)}</span>
      </button>
    `
  ).join('');
  modalAvatars.classList.remove('hidden');
}

function openMatrixModal() {
  if (!currentState) return;
  renderVoteMatrix(currentState);
  modalMatrix.classList.remove('hidden');
}

function renderLogs(logs) {
  const reversed = [...logs].reverse();

  miniLogList.innerHTML = reversed
    .slice(0, 6)
    .map(
      (item) =>
        `<div class="mini-log-entry ${escapeHtml(item.type)}">${escapeHtml(item.text)}</div>`
    )
    .join('');

  logList.innerHTML = reversed
    .map((item) => {
      const time = new Date(item.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      let voteDetails = '';
      if (item.details?.votes && currentState) {
        const pairs = Object.entries(item.details.votes)
          .map(([pid, v]) => {
            const name = currentState.players.find((p) => p.id === pid)?.name || '?';
            return `${escapeHtml(name)}: <strong>${v}</strong>`;
          })
          .join(' · ');
        voteDetails = `<div style="margin-top:4px; font-size:0.74rem; opacity:0.85;">${pairs}</div>`;
      }
      return `
        <div class="log-item ${escapeHtml(item.type)}">
          <span style="opacity:0.6; font-family:'JetBrains Mono',monospace; font-size:0.72rem;">[${time}]</span>
          ${escapeHtml(item.text)}
          ${voteDetails}
        </div>
      `;
    })
    .join('');
}

function renderChat() {
  chatList.innerHTML = chatMessages
    .map(
      (m) => `
      <div class="chat-item">
        <strong>${escapeHtml(m.senderName)}${m.alive === false ? ' [Executed]' : ''}:</strong>
        <span>${escapeHtml(m.text)}</span>
      </div>`
    )
    .join('');
  chatList.scrollTop = chatList.scrollHeight;
}

// ═══════════════ EVENT DELEGATION ═══════════════
async function handleSeatContainerClick(e) {
  const noteBtn = e.target.closest('[data-cycle-note]');
  if (noteBtn) {
    e.stopPropagation();
    const pid = noteBtn.dataset.cycleNote;
    const cur = privateNotes.get(pid) || '';
    const next = NOTE_CYCLE[(NOTE_CYCLE.indexOf(cur) + 1) % NOTE_CYCLE.length];
    if (next) privateNotes.set(pid, next);
    else privateNotes.delete(pid);
    if (currentState) renderSeats(currentState);
    return;
  }

  const audioBtn = e.target.closest('[data-peer-audio]');
  if (audioBtn) {
    e.stopPropagation();
    openPeerPopover(audioBtn.dataset.peerAudio, audioBtn);
    return;
  }

  const removeBotBtn = e.target.closest('[data-remove-bot]');
  if (removeBotBtn) {
    e.stopPropagation();
    const res = await emitWithAck('lobby:remove-bot', { botId: removeBotBtn.dataset.removeBot });
    if (!res.ok) showToast(res.error, 'error');
    return;
  }

  const seatCard = e.target.closest('.seat-card');
  if (!seatCard || seatCard.dataset.selectable !== '1' || !currentState) return;
  const targetId = seatCard.dataset.seatId;

  if (currentState.phase === 'NOMINATE_CHANCELLOR') {
    const res = await emitWithAck('game:nominate', { targetId });
    if (!res.ok) showToast(res.error, 'error');
  } else if (currentState.phase === 'EXECUTIVE_INVESTIGATE') {
    const res = await emitWithAck('game:investigate', { targetId });
    if (!res.ok) showToast(res.error, 'error');
  } else if (currentState.phase === 'EXECUTIVE_SPECIAL_ELECTION') {
    const res = await emitWithAck('game:special-election', { targetId });
    if (!res.ok) showToast(res.error, 'error');
  } else if (currentState.phase === 'EXECUTIVE_EXECUTE') {
    pendingExecuteTarget = targetId;
    renderActionStage(currentState);
    actionStage.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
}

[lobbySeatsGrid, seatsLeft, seatsRight].forEach((container) => {
  container.addEventListener('click', handleSeatContainerClick);
});

actionStage.addEventListener('click', async (e) => {
  const voteBtn = e.target.closest('[data-cast-vote]');
  if (voteBtn) {
    const res = await emitWithAck('game:vote', { vote: voteBtn.dataset.castVote });
    if (!res.ok) showToast(res.error, 'error');
    return;
  }

  const presBtn = e.target.closest('[data-pres-discard]');
  if (presBtn) {
    const res = await emitWithAck('game:president-discard', { cardIndex: Number(presBtn.dataset.presDiscard) });
    if (!res.ok) showToast(res.error, 'error');
    return;
  }

  const chancBtn = e.target.closest('[data-chanc-enact]');
  if (chancBtn) {
    const res = await emitWithAck('game:chancellor-enact', { cardIndex: Number(chancBtn.dataset.chancEnact) });
    if (!res.ok) showToast(res.error, 'error');
    return;
  }

  if (e.target.closest('#btn-propose-veto')) {
    const res = await emitWithAck('game:propose-veto');
    if (!res.ok) showToast(res.error, 'error');
    return;
  }

  const vetoRespBtn = e.target.closest('[data-veto-resp]');
  if (vetoRespBtn) {
    const res = await emitWithAck('game:respond-veto', { approve: vetoRespBtn.dataset.vetoResp === 'true' });
    if (!res.ok) showToast(res.error, 'error');
    return;
  }

  if (e.target.closest('#btn-peek-done')) {
    const res = await emitWithAck('game:peek-done');
    if (!res.ok) showToast(res.error, 'error');
    return;
  }

  if (e.target.closest('#btn-inv-done')) {
    const res = await emitWithAck('game:investigate-done');
    if (!res.ok) showToast(res.error, 'error');
    return;
  }

  const claimBtn = e.target.closest('[data-claim]');
  if (claimBtn) {
    const res = await emitWithAck('game:claim', { claim: claimBtn.dataset.claim });
    if (!res.ok) showToast(res.error, 'error');
    return;
  }

  if (e.target.closest('#btn-end-term')) {
    const res = await emitWithAck('game:end-term');
    if (!res.ok) showToast(res.error, 'error');
    return;
  }

  if (e.target.closest('#btn-confirm-execute') && pendingExecuteTarget) {
    const res = await emitWithAck('game:execute', { targetId: pendingExecuteTarget });
    pendingExecuteTarget = null;
    if (!res.ok) showToast(res.error, 'error');
    return;
  }

  if (e.target.closest('#btn-cancel-execute')) {
    pendingExecuteTarget = null;
    if (currentState) renderActionStage(currentState);
    return;
  }

  if (e.target.closest('#btn-rematch')) {
    const res = await emitWithAck('game:rematch');
    if (!res.ok) showToast(res.error, 'error');
    return;
  }

  if (e.target.closest('#btn-gameover-matrix')) {
    openMatrixModal();
  }
});

// Modals & Lobby actions
btnCopyInvite.addEventListener('click', copyInviteLink);
btnLobbyCopy.addEventListener('click', copyInviteLink);
btnOpenAvatars.addEventListener('click', openAvatarModal);
btnCloseAvatars.addEventListener('click', () => modalAvatars.classList.add('hidden'));
modalAvatars.addEventListener('click', (e) => {
  if (e.target === modalAvatars) modalAvatars.classList.add('hidden');
});

avatarPickerGrid.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-pick-avatar]');
  if (!btn) return;
  const res = await emitWithAck('lobby:set-avatar', { avatarId: Number(btn.dataset.pickAvatar) });
  if (res.ok) {
    modalAvatars.classList.add('hidden');
    showToast('Portrait updated!', 'success');
  } else {
    showToast(res.error, 'error');
  }
});

modalRoleReveal.addEventListener('click', (e) => {
  if (e.target === modalRoleReveal || e.target.closest('#btn-seal-opening-role')) {
    modalRoleReveal.classList.add('hidden');
  }
});

btnOpenMatrix.addEventListener('click', openMatrixModal);
btnMiniMatrix.addEventListener('click', openMatrixModal);
btnCloseMatrix.addEventListener('click', () => modalMatrix.classList.add('hidden'));
modalMatrix.addEventListener('click', (e) => {
  if (e.target === modalMatrix) modalMatrix.classList.add('hidden');
});

btnNudge.addEventListener('click', async () => {
  const res = await emitWithAck('game:nudge');
  if (!res.ok) showToast(res.error, 'warn');
});

btnExpandLog.addEventListener('click', () => {
  setDrawerTab('log');
  setDrawerOpen(true);
});

btnStartGame.addEventListener('click', async () => {
  const res = await emitWithAck('game:start');
  if (!res.ok) showToast(res.error, 'error');
});

btnFillBots.addEventListener('click', async () => {
  const res = await emitWithAck('lobby:fill-bots');
  if (!res.ok) showToast(res.error, 'error');
});

btnAddBot.addEventListener('click', async () => {
  const res = await emitWithAck('lobby:add-bot');
  if (!res.ok) showToast(res.error, 'error');
});

[settingAutoMuteDead, settingLegislativeSilence, settingManualEndTerm, settingShuffleSeats].forEach((input) => {
  input.addEventListener('change', async () => {
    const res = await emitWithAck('lobby:settings', {
      autoMuteDead: settingAutoMuteDead.checked,
      legislativeSilence: settingLegislativeSilence.checked,
      manualEndTerm: settingManualEndTerm.checked,
      shuffleSeats: settingShuffleSeats.checked,
    });
    if (!res.ok) showToast(res.error, 'error');
  });
});

// Secret Envelope Toggle
function toggleRoleReveal() {
  if (!currentState || currentState.phase === 'LOBBY' || currentState.phase === 'GAME_OVER') return;
  roleRevealed = !roleRevealed;
  renderSecretDossier(currentState);
  renderSeats(currentState);
}

btnPeekRole.addEventListener('click', toggleRoleReveal);

document.addEventListener('click', (e) => {
  if (roleRevealed && !secretDossierWrap.contains(e.target)) {
    roleRevealed = false;
    if (currentState) {
      renderSecretDossier(currentState);
      renderSeats(currentState);
    }
  }
});

// Header utilities
btnToggleSfx.addEventListener('click', () => {
  sfx.enabled = !sfx.enabled;
  btnToggleSfx.style.opacity = sfx.enabled ? '1' : '0.45';
  showToast(sfx.enabled ? 'Tabletop sound FX enabled.' : 'Tabletop sound FX muted.', 'info');
});

btnOpenRules.addEventListener('click', () => modalRules.classList.remove('hidden'));
btnCloseRules.addEventListener('click', () => modalRules.classList.add('hidden'));
modalRules.addEventListener('click', (e) => {
  if (e.target === modalRules) modalRules.classList.add('hidden');
});

btnLeaveRoom.addEventListener('click', async () => {
  voice.leaveVoice();
  await emitWithAck('room:leave');
  currentState = null;
  currentRoomCode = null;
  chatMessages = [];
  privateNotes.clear();
  window.history.replaceState({}, '', window.location.pathname);
  viewRoom.classList.add('hidden');
  viewLanding.classList.remove('hidden');
});

// Drawer
function setDrawerOpen(open) {
  drawerOpen = open;
  sideDrawer.classList.toggle('hidden', !open);
  if (open && activeDrawerTab === 'chat') {
    unreadChatCount = 0;
    chatUnreadBadge.classList.add('hidden');
  }
}

function setDrawerTab(tab) {
  activeDrawerTab = tab;
  drawerTabLog.classList.toggle('active', tab === 'log');
  drawerTabChat.classList.toggle('active', tab === 'chat');
  drawerPaneLog.classList.toggle('hidden', tab !== 'log');
  drawerPaneChat.classList.toggle('hidden', tab !== 'chat');
  if (tab === 'chat') {
    unreadChatCount = 0;
    chatUnreadBadge.classList.add('hidden');
    chatList.scrollTop = chatList.scrollHeight;
  }
}

btnToggleDrawer.addEventListener('click', () => setDrawerOpen(!drawerOpen));
btnCloseDrawer.addEventListener('click', () => setDrawerOpen(false));
drawerTabLog.addEventListener('click', () => setDrawerTab('log'));
drawerTabChat.addEventListener('click', () => setDrawerTab('chat'));

chatForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = chatInput.value.trim();
  if (!text) return;
  chatInput.value = '';
  const res = await emitWithAck('chat:send', { text });
  if (!res.ok) showToast(res.error, 'error');
});

// ═══════════════ PER-PLAYER AUDIO POPOVER ═══════════════
function openPeerPopover(playerId, anchorEl) {
  if (!currentState) return;
  const player = currentState.players.find((p) => p.id === playerId);
  if (!player) return;

  activePopoverPlayerId = playerId;
  const prefs = voice.getPeerPrefs(playerId);
  popoverPlayerName.textContent = player.name;
  popoverVolRange.value = String(Math.round(prefs.volume * 100));
  popoverVolPct.textContent = `${Math.round(prefs.volume * 100)}%`;
  btnPopoverLocalMute.textContent = prefs.localMuted ? 'Unmute Delegate Locally' : 'Mute Delegate Locally';

  const rect = anchorEl.getBoundingClientRect();
  const left = Math.min(window.innerWidth - 246, Math.max(12, rect.left - 180));
  const top = Math.min(window.innerHeight - 170, rect.bottom + 8);
  peerAudioPopover.style.left = `${left}px`;
  peerAudioPopover.style.top = `${top}px`;
  peerAudioPopover.classList.remove('hidden');
}

btnClosePopover.addEventListener('click', () => {
  peerAudioPopover.classList.add('hidden');
  activePopoverPlayerId = null;
});

popoverVolRange.addEventListener('input', () => {
  if (!activePopoverPlayerId) return;
  const pct = Number(popoverVolRange.value);
  popoverVolPct.textContent = `${pct}%`;
  voice.setPeerVolume(activePopoverPlayerId, pct / 100);
});

btnPopoverLocalMute.addEventListener('click', () => {
  if (!activePopoverPlayerId) return;
  const muted = voice.togglePeerLocalMute(activePopoverPlayerId);
  btnPopoverLocalMute.textContent = muted ? 'Unmute Delegate Locally' : 'Mute Delegate Locally';
});

document.addEventListener('click', (e) => {
  if (
    !peerAudioPopover.classList.contains('hidden') &&
    !peerAudioPopover.contains(e.target) &&
    !e.target.closest('[data-peer-audio]')
  ) {
    peerAudioPopover.classList.add('hidden');
    activePopoverPlayerId = null;
  }
});

// ═══════════════ VOICE CONSOLE CONTROLS & SHORTCUTS ═══════════════
btnJoinVoice.addEventListener('click', async () => {
  await voice.joinVoice();
  await refreshMicList();
});

btnMute.addEventListener('click', () => {
  voice.toggleMute();
  sfx.micClick(voice.isEffectivelyMuted());
});

btnDeafen.addEventListener('click', () => {
  voice.toggleDeafen();
  sfx.micClick(voice.deafened);
});

btnPttToggle.addEventListener('click', () => voice.togglePttMode());

const startPtt = (e) => { e.preventDefault(); voice.setPttPressed(true); };
const endPtt = (e) => { e.preventDefault(); voice.setPttPressed(false); };
btnPttHold.addEventListener('pointerdown', startPtt);
btnPttHold.addEventListener('pointerup', endPtt);
btnPttHold.addEventListener('pointerleave', endPtt);
btnPttHold.addEventListener('pointercancel', endPtt);

selectMicDevice.addEventListener('change', async () => {
  await voice.switchInputDevice(selectMicDevice.value);
  await refreshMicList();
});

btnVoiceReconnect.addEventListener('click', () => voice.reconnectAllPeers());
btnLeaveVoice.addEventListener('click', () => {
  voice.leaveVoice();
  showToast('Disconnected from voice chat.', 'info');
});

function isTypingInField(target) {
  if (!target) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

window.addEventListener('keydown', (e) => {
  if (isTypingInField(e.target) || viewRoom.classList.contains('hidden')) return;

  if (e.code === 'KeyM' && !e.repeat) {
    voice.toggleMute();
    sfx.micClick(voice.isEffectivelyMuted());
  } else if (e.code === 'KeyD' && !e.repeat) {
    voice.toggleDeafen();
    sfx.micClick(voice.deafened);
  } else if (e.code === 'KeyR' && !e.repeat) {
    toggleRoleReveal();
  } else if (e.code === 'KeyH' && !e.repeat && currentState && currentState.phase !== 'LOBBY') {
    if (modalMatrix.classList.contains('hidden')) openMatrixModal();
    else modalMatrix.classList.add('hidden');
  } else if (e.code === 'Escape') {
    modalMatrix.classList.add('hidden');
    modalRules.classList.add('hidden');
    modalAvatars.classList.add('hidden');
    modalRoleReveal.classList.add('hidden');
  } else if (e.code === 'Space' && voice.pttEnabled) {
    e.preventDefault();
    if (!e.repeat) voice.setPttPressed(true);
  }
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'Space' && voice.pttEnabled) {
    e.preventDefault();
    voice.setPttPressed(false);
  }
});

// Keep --dock-height synced cleanly via rAF
const voiceDockEl = document.querySelector('.voice-dock');
if (voiceDockEl && typeof ResizeObserver !== 'undefined') {
  let rafId = 0;
  const syncDockHeight = () => {
    cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
      const h = Math.ceil(voiceDockEl.getBoundingClientRect().height);
      if (h > 0) {
        document.documentElement.style.setProperty('--dock-height', `${h}px`);
      }
    });
  };
  new ResizeObserver(syncDockHeight).observe(voiceDockEl);
  syncDockHeight();
}

// ═══════════════ BOOTSTRAP FROM URL & LOCALSTORAGE ═══════════════
(function init() {
  const savedName = localStorage.getItem('sh_name');
  if (savedName) inputName.value = savedName;

  const params = new URLSearchParams(window.location.search);
  const urlRoom = (params.get('room') || '').trim().toUpperCase();
  if (urlRoom) {
    setEntryMode('join');
    inputRoomCode.value = urlRoom;

    const session = loadSession(urlRoom);
    if (session?.token && savedName) {
      emitWithAck('room:join', {
        roomCode: urlRoom,
        name: savedName,
        token: session.token,
      }).then((res) => {
        if (res.ok) {
          currentRoomCode = res.roomCode;
          voice.setSelfPlayerId(res.playerId);
          viewLanding.classList.add('hidden');
          viewRoom.classList.remove('hidden');
          showToast('Reconnected to your seat! Click "Join Table Voice" to re-enable mic.', 'info');
        }
      });
    }
  }
})();
