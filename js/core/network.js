/**
 * Zero-backend N-Player P2P Room Manager via PeerJS (WebRTC).
 * Uses a Host-Authoritative Star Topology:
 *   - Host maintains a Map of connections to up to 7 remote guests (2–8 total seats).
 *   - Each Guest connects only to the Host.
 *   - Host routes private per-seat messages (hidden hands/hole cards) cleanly.
 *   - Includes clientId-based seat reconnection for mobile backgrounding resilience.
 */

const ROOM_PREFIX = 'cardparlor-p2p-';
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function generateRoomCode(length = 5) {
  let code = '';
  for (let i = 0; i < length; i++) {
    code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return code;
}

function getOrCreateClientId() {
  try {
    let id = sessionStorage.getItem('cardparlor_client_id');
    if (!id) {
      id = `c_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
      sessionStorage.setItem('cardparlor_client_id', id);
    }
    return id;
  } catch {
    return `c_${Math.random().toString(36).slice(2, 10)}`;
  }
}

export class RoomNetwork {
  constructor() {
    this.clientId = getOrCreateClientId();
    this.peer = null;
    this.role = null; // 'host' | 'guest' | null
    this.roomCode = null;
    this.gameId = null;
    this.config = {};
    this.maxPlayers = 2;
    this.started = false;

    // Host-side seat roster: array of { seatIndex, clientId, name, isHost, isBot, connected }
    this.roster = [];
    // Host-side map: clientId -> DataConnection
    this.connections = new Map();
    // Guest-side single connection to host
    this.hostConn = null;
    this.mySeat = 0;

    this._heartbeatTimer = null;

    this.handlers = {
      onHostReady: () => {},
      onRosterUpdate: () => {},
      onGuestJoinedRoom: () => {},
      onMessageFromGuest: () => {},
      onMessageFromHost: () => {},
      onPeerDisconnected: () => {},
      onError: () => {},
    };
  }

  on(event, fn) {
    if (Object.prototype.hasOwnProperty.call(this.handlers, event)) {
      this.handlers[event] = fn;
    }
  }

  _checkPeerJs() {
    if (typeof window.Peer === 'undefined') {
      throw new Error(
        'Multiplayer library (PeerJS) failed to load. Check your internet connection and reload.'
      );
    }
  }

  _startHeartbeat() {
    this._stopHeartbeat();
    this._heartbeatTimer = setInterval(() => {
      if (this.role === 'host') {
        this.broadcast({ type: '__ping' });
      } else if (this.role === 'guest' && this.hostConn?.open) {
        this.hostConn.send({ type: '__ping' });
      }
    }, 15000);
  }

  _stopHeartbeat() {
    if (this._heartbeatTimer) {
      clearInterval(this._heartbeatTimer);
      this._heartbeatTimer = null;
    }
  }

  /**
   * Starts hosting an N-player table.
   */
  hostRoom({ gameId, config = {}, hostName = 'Host', maxPlayers = 2, requestedCode = null }) {
    this.destroy();
    this._checkPeerJs();

    this.role = 'host';
    this.gameId = gameId;
    this.config = { ...config };
    this.maxPlayers = maxPlayers;
    this.started = false;
    this.mySeat = 0;
    this.roomCode = (requestedCode || generateRoomCode()).toUpperCase();
    this.roster = [
      {
        seatIndex: 0,
        clientId: this.clientId,
        name: (hostName || 'Host').slice(0, 18),
        isHost: true,
        isBot: false,
        connected: true,
      },
    ];

    const peerId = `${ROOM_PREFIX}${this.roomCode}`;
    this.peer = new window.Peer(peerId, { debug: 0 });

    this.peer.on('open', () => {
      this._startHeartbeat();
      this.handlers.onHostReady(this.roomCode);
      this.handlers.onRosterUpdate(this.getPublicRoster());
    });

    this.peer.on('connection', (conn) => {
      this._handleIncomingGuest(conn);
    });

    this.peer.on('error', (err) => {
      if (err.type === 'unavailable-id') {
        this.hostRoom({
          gameId: this.gameId,
          config: this.config,
          hostName: this.roster[0]?.name || 'Host',
          maxPlayers: this.maxPlayers,
          requestedCode: generateRoomCode(),
        });
        return;
      }
      this.handlers.onError(err.message || 'Connection error.');
    });
  }

  updateHostConfig({ config, maxPlayers }) {
    if (this.role !== 'host') return;
    if (config) this.config = { ...config };
    if (typeof maxPlayers === 'number') this.maxPlayers = maxPlayers;
    this._broadcastRoomState();
  }

  _handleIncomingGuest(conn) {
    let attachedClientId = null;

    conn.on('data', (data) => {
      if (!data || !data.type) return;
      if (data.type === '__ping' || data.type === '__pong') return;

      if (data.type === 'join') {
        const guestClientId = String(data.clientId || conn.peer);
        const guestName = String(data.name || 'Player').trim().slice(0, 18) || 'Player';

        // Reconnect check if same clientId already holds a seat
        const existing = this.roster.find((p) => p.clientId === guestClientId);
        if (existing) {
          attachedClientId = guestClientId;
          this.connections.set(guestClientId, conn);
          existing.connected = true;
          existing.name = guestName;
          conn.send({
            type: '__room_welcome',
            roomCode: this.roomCode,
            gameId: this.gameId,
            config: this.config,
            maxPlayers: this.maxPlayers,
            seatIndex: existing.seatIndex,
            roster: this.getPublicRoster(),
            started: this.started,
            reconnected: true,
          });
          this._broadcastRoomState();
          this.handlers.onMessageFromGuest(existing.seatIndex, { type: '__reconnected' });
          return;
        }

        if (this.started) {
          conn.send({ type: '__room_rejected', reason: 'That game has already started.' });
          setTimeout(() => conn.close(), 150);
          return;
        }

        const humanSeats = this.roster.filter((p) => !p.isBot);
        if (humanSeats.length >= this.maxPlayers) {
          conn.send({ type: '__room_rejected', reason: `Table is full (${this.maxPlayers}/${this.maxPlayers} players).` });
          setTimeout(() => conn.close(), 150);
          return;
        }

        const seatIndex = this.roster.length;
        attachedClientId = guestClientId;
        this.connections.set(guestClientId, conn);
        this.roster.push({
          seatIndex,
          clientId: guestClientId,
          name: guestName,
          isHost: false,
          isBot: false,
          connected: true,
        });

        conn.send({
          type: '__room_welcome',
          roomCode: this.roomCode,
          gameId: this.gameId,
          config: this.config,
          maxPlayers: this.maxPlayers,
          seatIndex,
          roster: this.getPublicRoster(),
          started: this.started,
        });

        this._broadcastRoomState();
        return;
      }

      if (!attachedClientId) return;
      const member = this.roster.find((p) => p.clientId === attachedClientId);
      if (member) {
        this.handlers.onMessageFromGuest(member.seatIndex, data);
      }
    });

    conn.on('close', () => {
      if (!attachedClientId) return;
      // Only handle if this connection is still the active one for that client
      if (this.connections.get(attachedClientId) !== conn) return;
      this.connections.delete(attachedClientId);

      const member = this.roster.find((p) => p.clientId === attachedClientId);
      if (!member) return;

      if (!this.started) {
        // Remove from waiting room and re-index seats
        this.roster = this.roster
          .filter((p) => p.clientId !== attachedClientId)
          .map((p, idx) => ({ ...p, seatIndex: idx }));
        // Notify remaining guests of their updated seat indices
        this._broadcastRoomState();
      } else {
        member.connected = false;
        this._broadcastRoomState();
        this.handlers.onPeerDisconnected(member.seatIndex, member.name);
      }
    });

    conn.on('error', () => {
      // Close event handles cleanup
    });
  }

  getPublicRoster() {
    return this.roster.map((p) => ({
      seatIndex: p.seatIndex,
      name: p.name,
      isHost: p.isHost,
      isBot: p.isBot,
      connected: p.connected,
    }));
  }

  _broadcastRoomState() {
    const publicRoster = this.getPublicRoster();
    this.handlers.onRosterUpdate(publicRoster);

    for (const member of this.roster) {
      if (member.isHost || member.isBot) continue;
      const conn = this.connections.get(member.clientId);
      if (conn && conn.open) {
        conn.send({
          type: '__room_state',
          gameId: this.gameId,
          config: this.config,
          maxPlayers: this.maxPlayers,
          seatIndex: member.seatIndex,
          roster: publicRoster,
          started: this.started,
        });
      }
    }
  }

  /**
   * Finalizes seats (optionally padding with bots) when the host starts the match.
   */
  finalizeRosterForStart(targetSeatCount, botNames = []) {
    if (this.role !== 'host') return this.roster;
    this.started = true;
    const humans = this.roster.filter((p) => !p.isBot).slice(0, targetSeatCount);
    const full = humans.map((p, idx) => ({ ...p, seatIndex: idx }));
    let botNum = 0;
    while (full.length < targetSeatCount) {
      const bName = botNames[botNum] || `Bot ${botNum + 1}`;
      botNum += 1;
      full.push({
        seatIndex: full.length,
        clientId: `bot_${full.length}`,
        name: bName,
        isHost: false,
        isBot: true,
        connected: true,
      });
    }
    this.roster = full;
    this._broadcastRoomState();
    return this.roster;
  }

  /**
   * Joins an existing room by 5-letter code (works for any game!).
   */
  joinRoom(code, { name = 'Player' } = {}) {
    this.destroy();
    this._checkPeerJs();

    const clean = String(code || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    if (clean.length < 4) {
      this.handlers.onError('Please enter a valid table code.');
      return;
    }

    this.role = 'guest';
    this.roomCode = clean;
    this.peer = new window.Peer(undefined, { debug: 0 });

    this.peer.on('open', () => {
      const targetId = `${ROOM_PREFIX}${this.roomCode}`;
      const conn = this.peer.connect(targetId, { reliable: true });
      this.hostConn = conn;

      conn.on('open', () => {
        this._startHeartbeat();
        conn.send({
          type: 'join',
          name: (name || 'Player').slice(0, 18),
          clientId: this.clientId,
        });
      });

      conn.on('data', (data) => {
        if (!data || !data.type) return;
        if (data.type === '__ping') {
          if (conn.open) conn.send({ type: '__pong' });
          return;
        }
        if (data.type === '__pong') return;

        if (data.type === '__room_rejected') {
          this.handlers.onError(data.reason || 'Could not join table.');
          this.destroy();
          return;
        }

        if (data.type === '__room_welcome') {
          this.gameId = data.gameId;
          this.config = data.config || {};
          this.maxPlayers = data.maxPlayers;
          this.mySeat = data.seatIndex;
          this.roster = data.roster || [];
          this.started = Boolean(data.started);
          this.handlers.onGuestJoinedRoom({
            roomCode: this.roomCode,
            gameId: this.gameId,
            config: this.config,
            maxPlayers: this.maxPlayers,
            seatIndex: this.mySeat,
            roster: this.roster,
            started: this.started,
            reconnected: Boolean(data.reconnected),
          });
          return;
        }

        if (data.type === '__room_state') {
          this.gameId = data.gameId;
          this.config = data.config || {};
          this.maxPlayers = data.maxPlayers;
          this.mySeat = data.seatIndex;
          this.roster = data.roster || [];
          this.started = Boolean(data.started);
          this.handlers.onRosterUpdate(this.roster, {
            gameId: this.gameId,
            config: this.config,
            maxPlayers: this.maxPlayers,
            seatIndex: this.mySeat,
          });
          return;
        }

        this.handlers.onMessageFromHost(data);
      });

      conn.on('close', () => {
        if (this.role === 'guest') {
          this.handlers.onPeerDisconnected(0, 'Host');
        }
      });

      conn.on('error', (err) => {
        this.handlers.onError(err.message || 'Connection to host lost.');
      });
    });

    this.peer.on('error', (err) => {
      if (err.type === 'peer-unavailable') {
        this.handlers.onError(
          `Table "${this.roomCode}" was not found. Double-check the code or ask the host to open a new table.`
        );
        return;
      }
      this.handlers.onError(err.message || 'Could not connect to table.');
    });
  }

  /**
   * Host sends a payload to one specific seat index.
   */
  sendToSeat(seatIndex, payload) {
    if (this.role !== 'host') return;
    const member = this.roster.find((p) => p.seatIndex === seatIndex);
    if (!member || member.isHost || member.isBot) return;
    const conn = this.connections.get(member.clientId);
    if (conn && conn.open) {
      conn.send(payload);
    }
  }

  /**
   * Host broadcasts a payload to all connected remote guests.
   */
  broadcast(payload, excludeSeat = null) {
    if (this.role !== 'host') return;
    for (const member of this.roster) {
      if (member.isHost || member.isBot) continue;
      if (excludeSeat !== null && member.seatIndex === excludeSeat) continue;
      const conn = this.connections.get(member.clientId);
      if (conn && conn.open) {
        conn.send(payload);
      }
    }
  }

  /**
   * Guest sends an intent payload to the Host.
   */
  sendToHost(payload) {
    if (this.role !== 'guest') return;
    if (this.hostConn && this.hostConn.open) {
      this.hostConn.send(payload);
    }
  }

  destroy() {
    this._stopHeartbeat();
    for (const conn of this.connections.values()) {
      try {
        conn.close();
      } catch {
        // ignore
      }
    }
    this.connections.clear();
    if (this.hostConn) {
      try {
        this.hostConn.close();
      } catch {
        // ignore
      }
      this.hostConn = null;
    }
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // ignore
      }
      this.peer = null;
    }
    this.role = null;
    this.roomCode = null;
    this.started = false;
    this.roster = [];
  }
}
