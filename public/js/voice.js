/**
 * Audio-Only WebRTC Mesh Voice Engine (Zero Camera)
 * - Uses Perfect Negotiation pattern for race-free 5-10 player mesh connections
 * - Real-time Web Audio API speaking detection for every player seat
 * - Supports Open Mic, Push-to-Talk, Deafen, Per-Peer Volume/Mute, Hot Mic Switching,
 *   Listen-Only fallback, and Server Rule Force-Mute (executed / legislative silence).
 */

export class VoiceEngine {
  constructor(socket, callbacks = {}) {
    this.socket = socket;
    this.onStatusChange = callbacks.onStatusChange || (() => {});
    this.onSpeakingUpdate = callbacks.onSpeakingUpdate || (() => {});
    this.onPeerCountChange = callbacks.onPeerCountChange || (() => {});
    this.onToast = callbacks.onToast || (() => {});

    this.iceServers = [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' },
    ];

    this.joined = false;
    this.selfPlayerId = null;
    this.localStream = null;
    this.micAvailable = false;
    this.selectedDeviceId = '';

    this.userMuted = false;
    this.deafened = false;
    this.pttEnabled = false;
    this.pttActive = false;
    this.forceMuted = false;
    this.forceMuteReason = null;

    // socketId -> { pc, playerId, name, audioEl, remoteStream, analyser, dataArray, makingOffer, ignoreOffer, restartTimer, state }
    this.peers = new Map();
    // playerId -> { volume: 0..1, localMuted: boolean }
    this.peerPrefs = new Map();

    this.audioCtx = null;
    this.localAnalyser = null;
    this.localDataArray = null;
    this.localSource = null;
    this.vadInterval = null;
    this.speakingMap = new Map(); // playerId -> { speaking, level }

    this.audioContainer = document.createElement('div');
    this.audioContainer.id = 'voice-audio-sink';
    this.audioContainer.style.display = 'none';
    document.body.appendChild(this.audioContainer);

    this.bindSocketEvents();
    this.loadIceConfig();
  }

  async loadIceConfig() {
    try {
      const res = await fetch('/api/ice-config');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.iceServers) && data.iceServers.length) {
          this.iceServers = data.iceServers;
        }
      }
    } catch {
      // Keep default STUN servers
    }
  }

  setSelfPlayerId(playerId) {
    this.selfPlayerId = playerId;
  }

  ensureAudioContext() {
    if (!this.audioCtx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.audioCtx = new AudioCtx();
    }
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  isEffectivelyMuted() {
    if (!this.micAvailable) return true;
    if (this.forceMuted || this.deafened || this.userMuted) return true;
    if (this.pttEnabled && !this.pttActive) return true;
    return false;
  }

  applyTrackMuteState() {
    const muted = this.isEffectivelyMuted();
    if (this.localStream) {
      for (const track of this.localStream.getAudioTracks()) {
        track.enabled = !muted;
      }
    }
    if (this.joined) {
      this.socket.emit('voice:state', {
        muted,
        deafened: this.deafened,
        micAvailable: this.micAvailable,
      });
    }
    this.emitStatus();
  }

  emitStatus() {
    this.onStatusChange({
      joined: this.joined,
      micAvailable: this.micAvailable,
      userMuted: this.userMuted,
      effectivelyMuted: this.isEffectivelyMuted(),
      deafened: this.deafened,
      pttEnabled: this.pttEnabled,
      pttActive: this.pttActive,
      forceMuted: this.forceMuted,
      forceMuteReason: this.forceMuteReason,
      selectedDeviceId: this.selectedDeviceId,
      peerCount: this.peers.size,
      connectedPeers: this.getConnectedPeerCount(),
    });
  }

  getConnectedPeerCount() {
    let count = 0;
    for (const peer of this.peers.values()) {
      if (peer.pc && (peer.pc.iceConnectionState === 'connected' || peer.pc.iceConnectionState === 'completed')) {
        count += 1;
      }
    }
    return count;
  }

  async listAudioInputs() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return [];
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      return devices
        .filter((d) => d.kind === 'audioinput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `Microphone ${idx + 1}`,
        }));
    } catch {
      return [];
    }
  }

  async acquireMicrophone(deviceId = '') {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.micAvailable = false;
      this.onToast(
        'Microphone API unavailable (requires HTTPS or localhost). Joined in Listen-Only mode.',
        'warn'
      );
      return null;
    }

    const audioConstraints = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      channelCount: 1,
    };
    if (deviceId) {
      audioConstraints.deviceId = { exact: deviceId };
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: audioConstraints,
        video: false, // STRICTLY NO CAMERA
      });
      this.micAvailable = true;
      const track = stream.getAudioTracks()[0];
      if (track) {
        const settings = track.getSettings?.();
        if (settings?.deviceId) this.selectedDeviceId = settings.deviceId;
      }
      return stream;
    } catch (err) {
      this.micAvailable = false;
      const reason =
        err.name === 'NotAllowedError'
          ? 'Mic permission denied — joined in Listen-Only mode.'
          : 'No microphone detected — joined in Listen-Only mode.';
      this.onToast(reason, 'warn');
      return null;
    }
  }

  setupLocalAnalyser(stream) {
    try {
      const ctx = this.ensureAudioContext();
      if (!ctx || !stream) return;
      if (this.localSource) {
        try { this.localSource.disconnect(); } catch {}
      }
      this.localSource = ctx.createMediaStreamSource(stream);
      this.localAnalyser = ctx.createAnalyser();
      this.localAnalyser.fftSize = 256;
      this.localAnalyser.smoothingTimeConstant = 0.6;
      this.localSource.connect(this.localAnalyser);
      this.localDataArray = new Uint8Array(this.localAnalyser.fftSize);
    } catch {
      // Ignore analyser init errors
    }
  }

  async joinVoice({ listenOnly = false } = {}) {
    if (this.joined) return true;
    this.ensureAudioContext();

    if (!listenOnly) {
      this.localStream = await this.acquireMicrophone(this.selectedDeviceId);
      if (this.localStream) {
        this.setupLocalAnalyser(this.localStream);
      }
    } else {
      this.micAvailable = false;
      this.localStream = null;
    }

    this.joined = true;
    const muted = this.isEffectivelyMuted();
    if (this.localStream) {
      for (const t of this.localStream.getAudioTracks()) t.enabled = !muted;
    }

    const res = await new Promise((resolve) => {
      this.socket.emit(
        'voice:join',
        { muted, deafened: this.deafened, micAvailable: this.micAvailable },
        (ack) => resolve(ack || { ok: false })
      );
    });

    if (!res.ok) {
      this.leaveVoice(true);
      this.onToast(res.error || 'Could not join voice room.', 'error');
      return false;
    }

    this.startVadLoop();
    for (const peer of res.peers || []) {
      this.ensurePeerConnection(peer.socketId, peer.playerId, peer.name);
    }

    this.emitStatus();
    this.onToast(
      this.micAvailable ? 'Voice connected (audio only — no camera).' : 'Joined voice in Listen-Only mode.',
      'success'
    );
    return true;
  }

  leaveVoice(silent = false) {
    if (this.joined && !silent) {
      this.socket.emit('voice:leave');
    }
    this.joined = false;
    this.stopVadLoop();

    for (const socketId of [...this.peers.keys()]) {
      this.closePeer(socketId);
    }

    if (this.localStream) {
      for (const track of this.localStream.getTracks()) track.stop();
      this.localStream = null;
    }
    this.localAnalyser = null;
    this.localDataArray = null;
    this.micAvailable = false;

    if (this.selfPlayerId) {
      this.speakingMap.delete(this.selfPlayerId);
      this.onSpeakingUpdate(this.selfPlayerId, { speaking: false, level: 0 });
    }
    this.emitStatus();
  }

  async switchInputDevice(deviceId) {
    if (!this.joined) {
      this.selectedDeviceId = deviceId;
      this.emitStatus();
      return;
    }
    const newStream = await this.acquireMicrophone(deviceId);
    if (!newStream) return;

    const newTrack = newStream.getAudioTracks()[0];
    if (!newTrack) return;

    newTrack.enabled = !this.isEffectivelyMuted();
    const hadStreamBefore = Boolean(this.localStream);

    if (this.localStream) {
      for (const oldTrack of this.localStream.getTracks()) oldTrack.stop();
    }
    this.localStream = newStream;
    this.setupLocalAnalyser(newStream);

    for (const peer of this.peers.values()) {
      const audioSender = peer.pc.getSenders().find((s) => s.track && s.track.kind === 'audio');
      if (audioSender) {
        await audioSender.replaceTrack(newTrack).catch(() => {});
      } else if (!hadStreamBefore) {
        peer.pc.addTrack(newTrack, newStream);
      }
    }

    this.applyTrackMuteState();
    this.onToast('Switched microphone cleanly.', 'success');
  }

  toggleMute() {
    if (!this.joined) return;
    if (!this.micAvailable) {
      // Try acquiring mic if they were listen-only
      this.switchInputDevice(this.selectedDeviceId);
      return;
    }
    this.userMuted = !this.userMuted;
    if (!this.userMuted && this.deafened) {
      this.deafened = false;
      this.applyRemoteAudioVolumes();
    }
    this.applyTrackMuteState();
  }

  toggleDeafen() {
    if (!this.joined) return;
    this.deafened = !this.deafened;
    this.applyRemoteAudioVolumes();
    this.applyTrackMuteState();
  }

  togglePttMode() {
    this.pttEnabled = !this.pttEnabled;
    this.pttActive = false;
    this.applyTrackMuteState();
    this.onToast(
      this.pttEnabled ? 'Push-to-Talk ON (hold Space or PTT button to speak).' : 'Open Mic mode active.',
      'info'
    );
  }

  setPttPressed(pressed) {
    if (!this.pttEnabled || !this.joined) return;
    if (this.pttActive === pressed) return;
    this.pttActive = pressed;
    this.applyTrackMuteState();
  }

  setForceMute(forceMuted, reason = null) {
    if (this.forceMuted === forceMuted && this.forceMuteReason === reason) return;
    this.forceMuted = forceMuted;
    this.forceMuteReason = reason;
    if (this.joined) {
      this.applyTrackMuteState();
    } else {
      this.emitStatus();
    }
  }

  getPeerPrefs(playerId) {
    if (!this.peerPrefs.has(playerId)) {
      this.peerPrefs.set(playerId, { volume: 1.0, localMuted: false });
    }
    return this.peerPrefs.get(playerId);
  }

  setPeerVolume(playerId, volume) {
    const prefs = this.getPeerPrefs(playerId);
    prefs.volume = Math.max(0, Math.min(1, Number(volume)));
    if (prefs.volume > 0 && prefs.localMuted) prefs.localMuted = false;
    this.applyRemoteAudioVolumes();
  }

  togglePeerLocalMute(playerId) {
    const prefs = this.getPeerPrefs(playerId);
    prefs.localMuted = !prefs.localMuted;
    this.applyRemoteAudioVolumes();
    return prefs.localMuted;
  }

  applyRemoteAudioVolumes() {
    for (const peer of this.peers.values()) {
      if (!peer.audioEl) continue;
      const prefs = this.getPeerPrefs(peer.playerId);
      peer.audioEl.volume = prefs.volume;
      peer.audioEl.muted = this.deafened || prefs.localMuted;
    }
  }

  reconnectAllPeers() {
    if (!this.joined) return;
    for (const peer of this.peers.values()) {
      if (peer.pc && typeof peer.pc.restartIce === 'function') {
        peer.pc.restartIce();
      }
    }
    this.onToast('Refreshing voice connections...', 'info');
  }

  // ── WebRTC Perfect Negotiation Signaling ──

  bindSocketEvents() {
    this.socket.on('voice:peer-joined', ({ socketId, playerId, name }) => {
      if (!this.joined || socketId === this.socket.id) return;
      this.ensurePeerConnection(socketId, playerId, name);
    });

    this.socket.on('voice:peer-left', ({ socketId }) => {
      this.closePeer(socketId);
    });

    this.socket.on('voice:signal', async ({ fromSocketId, fromPlayerId, description, candidate }) => {
      if (!this.joined || fromSocketId === this.socket.id) return;
      const peer = this.ensurePeerConnection(fromSocketId, fromPlayerId, 'Delegate');
      const pc = peer.pc;
      const polite = this.isPolitePeer(fromSocketId);

      try {
        if (description) {
          const offerCollision =
            description.type === 'offer' && (peer.makingOffer || pc.signalingState !== 'stable');
          peer.ignoreOffer = !polite && offerCollision;
          if (peer.ignoreOffer) return;

          await pc.setRemoteDescription(description);
          if (description.type === 'offer') {
            await pc.setLocalDescription();
            this.socket.emit('voice:signal', {
              targetSocketId: fromSocketId,
              description: pc.localDescription,
            });
          }
        } else if (candidate) {
          try {
            await pc.addIceCandidate(candidate);
          } catch (err) {
            if (!peer.ignoreOffer) {
              console.warn('[Voice] ICE candidate error:', err.message);
            }
          }
        }
      } catch (err) {
        console.warn('[Voice] Signal error:', err.message);
      }
    });
  }

  isPolitePeer(remoteSocketId) {
    return String(this.socket.id) < String(remoteSocketId);
  }

  ensurePeerConnection(remoteSocketId, remotePlayerId, remoteName) {
    if (this.peers.has(remoteSocketId)) {
      const existing = this.peers.get(remoteSocketId);
      if (remotePlayerId) existing.playerId = remotePlayerId;
      if (remoteName) existing.name = remoteName;
      return existing;
    }

    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    const audioEl = document.createElement('audio');
    audioEl.autoplay = true;
    audioEl.playsInline = true;
    this.audioContainer.appendChild(audioEl);

    const peer = {
      socketId: remoteSocketId,
      playerId: remotePlayerId,
      name: remoteName,
      pc,
      audioEl,
      remoteStream: null,
      analyser: null,
      dataArray: null,
      makingOffer: false,
      ignoreOffer: false,
      restartTimer: null,
    };
    this.peers.set(remoteSocketId, peer);

    // Attach local audio track (or recvonly transceiver if listen-only)
    if (this.localStream && this.localStream.getAudioTracks().length > 0) {
      for (const track of this.localStream.getAudioTracks()) {
        pc.addTrack(track, this.localStream);
      }
    } else {
      pc.addTransceiver('audio', { direction: 'recvonly' });
    }

    pc.onnegotiationneeded = async () => {
      try {
        peer.makingOffer = true;
        await pc.setLocalDescription();
        this.socket.emit('voice:signal', {
          targetSocketId: remoteSocketId,
          description: pc.localDescription,
        });
      } catch (err) {
        console.warn('[Voice] Negotiation error:', err.message);
      } finally {
        peer.makingOffer = false;
      }
    };

    pc.onicecandidate = ({ candidate }) => {
      if (candidate) {
        this.socket.emit('voice:signal', {
          targetSocketId: remoteSocketId,
          candidate,
        });
      }
    };

    pc.ontrack = (event) => {
      const stream = event.streams[0] || new MediaStream([event.track]);
      peer.remoteStream = stream;
      audioEl.srcObject = stream;
      const prefs = this.getPeerPrefs(peer.playerId);
      audioEl.volume = prefs.volume;
      audioEl.muted = this.deafened || prefs.localMuted;
      audioEl.play().catch(() => {});

      // Attach non-destination AnalyserNode for real-time speaking glow
      try {
        const ctx = this.ensureAudioContext();
        if (ctx) {
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          analyser.smoothingTimeConstant = 0.6;
          src.connect(analyser);
          peer.analyser = analyser;
          peer.dataArray = new Uint8Array(analyser.fftSize);
        }
      } catch {
        // Ignore analyser errors
      }
    };

    pc.oniceconnectionstatechange = () => {
      const state = pc.iceConnectionState;
      this.emitStatus();
      this.onPeerCountChange(this.getConnectedPeerCount(), this.peers.size);

      if (peer.restartTimer) {
        clearTimeout(peer.restartTimer);
        peer.restartTimer = null;
      }

      if (state === 'failed') {
        pc.restartIce?.();
      } else if (state === 'disconnected') {
        peer.restartTimer = setTimeout(() => {
          if (pc.iceConnectionState === 'disconnected') {
            pc.restartIce?.();
          }
        }, 4000);
      }
    };

    this.emitStatus();
    this.onPeerCountChange(this.getConnectedPeerCount(), this.peers.size);
    return peer;
  }

  closePeer(remoteSocketId) {
    const peer = this.peers.get(remoteSocketId);
    if (!peer) return;
    if (peer.restartTimer) clearTimeout(peer.restartTimer);
    try { peer.pc.close(); } catch {}
    if (peer.audioEl) {
      peer.audioEl.srcObject = null;
      peer.audioEl.remove();
    }
    this.peers.delete(remoteSocketId);
    if (peer.playerId) {
      this.speakingMap.delete(peer.playerId);
      this.onSpeakingUpdate(peer.playerId, { speaking: false, level: 0 });
    }
    this.emitStatus();
    this.onPeerCountChange(this.getConnectedPeerCount(), this.peers.size);
  }

  // ── Real-Time Voice Activity Detection Loop ──

  computeRms(analyser, dataArray) {
    if (!analyser || !dataArray) return 0;
    analyser.getByteTimeDomainData(dataArray);
    let sumSq = 0;
    for (let i = 0; i < dataArray.length; i += 1) {
      const normalized = (dataArray[i] - 128) / 128;
      sumSq += normalized * normalized;
    }
    return Math.sqrt(sumSq / dataArray.length);
  }

  startVadLoop() {
    this.stopVadLoop();
    const THRESHOLD = 0.022;

    this.vadInterval = setInterval(() => {
      // Local mic level
      if (this.selfPlayerId) {
        const muted = this.isEffectivelyMuted();
        const rms = muted ? 0 : this.computeRms(this.localAnalyser, this.localDataArray);
        const level = Math.min(1, rms * 6.5);
        const speaking = !muted && rms > THRESHOLD;
        this.dispatchSpeaking(this.selfPlayerId, speaking, level);
      }

      // Remote peers
      for (const peer of this.peers.values()) {
        if (!peer.playerId) continue;
        const prefs = this.getPeerPrefs(peer.playerId);
        const silencedLocally = this.deafened || prefs.localMuted || prefs.volume === 0;
        const rms = silencedLocally ? 0 : this.computeRms(peer.analyser, peer.dataArray);
        const level = Math.min(1, rms * 6.5);
        const speaking = !silencedLocally && rms > THRESHOLD;
        this.dispatchSpeaking(peer.playerId, speaking, level);
      }
    }, 65);
  }

  dispatchSpeaking(playerId, speaking, level) {
    const prev = this.speakingMap.get(playerId);
    const roundedLevel = Math.round(level * 100) / 100;
    if (!prev || prev.speaking !== speaking || Math.abs(prev.level - roundedLevel) >= 0.08) {
      const next = { speaking, level: roundedLevel };
      this.speakingMap.set(playerId, next);
      this.onSpeakingUpdate(playerId, next);
    }
  }

  stopVadLoop() {
    if (this.vadInterval) {
      clearInterval(this.vadInterval);
      this.vadInterval = null;
    }
  }
}
