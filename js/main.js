import { GAMES, GAME_LIST, BOT_NAMES } from './games/registry.js';
import { setCardBackLabel } from './core/cards.js';
import { sound } from './core/audio.js';
import { RoomNetwork } from './core/network.js';
import { TableUI } from './core/table-ui.js';
import { FortyFiveController } from './games/forty-five/controller.js';
import { SheepsheadController } from './games/sheepshead/controller.js';
import { HoldemController } from './games/holdem/controller.js';

const ui = new TableUI();
const network = new RoomNetwork();

const dom = {
  // Home Screen
  homeScreen: document.getElementById('home-screen'),
  homePlayerName: document.getElementById('home-player-name'),
  homeGameGrid: document.getElementById('home-game-grid'),
  homeRoomCode: document.getElementById('home-room-code'),
  btnHomeJoin: document.getElementById('btn-home-join'),
  homeError: document.getElementById('home-error'),

  // Game Setup / Lobby Modal
  lobbyModal: document.getElementById('lobby-modal'),
  btnCloseLobby: document.getElementById('btn-close-lobby'),
  btnGoHome: document.getElementById('btn-go-home'),
  lobbyGameSuit: document.getElementById('lobby-game-suit'),
  lobbyGameTitle: document.getElementById('lobby-game-title'),
  lobbyGameSubtitle: document.getElementById('lobby-game-subtitle'),
  lobbyPlayerName: document.getElementById('input-player-name'),
  lobbyOptions: document.getElementById('lobby-options-container'),
  lobbySetupActions: document.getElementById('lobby-setup-actions'),
  btnPlaySolo: document.getElementById('btn-play-solo'),
  btnHostRoom: document.getElementById('btn-host-room'),
  inputRoomCode: document.getElementById('input-room-code'),
  btnJoinRoom: document.getElementById('btn-join-room'),

  // Multi-Player Waiting Room (Host & Guest)
  waitingRoom: document.getElementById('waiting-room'),
  waitingCode: document.getElementById('waiting-code'),
  waitingSubtitle: document.getElementById('waiting-subtitle'),
  waitingRoster: document.getElementById('waiting-roster'),
  waitingBotToggleWrap: document.getElementById('waiting-bot-toggle-wrap'),
  chkFillBots: document.getElementById('chk-fill-bots'),
  btnStartOnline: document.getElementById('btn-start-online'),
  btnCopyLink: document.getElementById('btn-copy-link'),
  btnCancelWaiting: document.getElementById('btn-cancel-waiting'),
  lobbyError: document.getElementById('lobby-error'),

  // Shared Controls
  btnRules: document.getElementById('btn-rules'),
  btnCloseRules: document.getElementById('btn-close-rules'),
  btnMute: document.getElementById('btn-mute'),
  muteIcon: document.getElementById('mute-icon'),
  btnLobby: document.getElementById('btn-leave'),
  btnBackLobby: document.getElementById('btn-back-lobby'),
};

const app = {
  selectedGameId: 'forty-five',
  activeGameId: null,
  controller: null,
  inActiveMatch: false,
  configs: {
    'forty-five': { ...GAMES['forty-five'].defaultConfig },
    sheepshead: { ...GAMES.sheepshead.defaultConfig },
    holdem: { ...GAMES.holdem.defaultConfig },
  },
  waitingState: null, // null | 'host' | 'guest'
};

// ============================================================================
// Player Name Persistence
// ============================================================================

function loadPlayerName() {
  try {
    return localStorage.getItem('cardparlor_player_name') || '';
  } catch {
    return '';
  }
}

function savePlayerName(name) {
  try {
    localStorage.setItem('cardparlor_player_name', name);
  } catch {
    // ignore
  }
}

function getPlayerName(fallback = 'You') {
  const val = (dom.lobbyPlayerName.value || dom.homePlayerName.value || '').trim();
  return val.slice(0, 18) || fallback;
}

function syncPlayerNameInputs(val) {
  dom.homePlayerName.value = val;
  dom.lobbyPlayerName.value = val;
  savePlayerName(val);
}

// ============================================================================
// Screen & Error Helpers
// ============================================================================

function showHomeError(msg) {
  dom.homeError.textContent = msg || '';
  dom.homeError.classList.toggle('hidden', !msg);
}

function showLobbyError(msg) {
  dom.lobbyError.textContent = msg || '';
  dom.lobbyError.classList.toggle('hidden', !msg);
}

function showHomeScreen() {
  if (app.controller) {
    app.controller.destroy();
    app.controller = null;
  }
  network.destroy();
  app.inActiveMatch = false;
  app.activeGameId = null;
  app.waitingState = null;

  dom.lobbyModal.classList.add('hidden');
  ui.hideSummary();
  ui.clearAssist();
  ui.resetScoreHistory();
  ui.dom.topHud.classList.add('hidden');
  ui.dom.tableStage.classList.add('hidden');
  dom.homeScreen.classList.remove('hidden');
  showHomeError('');
}

function showTableStage() {
  dom.homeScreen.classList.add('hidden');
  ui.dom.topHud.classList.remove('hidden');
  ui.dom.tableStage.classList.remove('hidden');
  dom.btnLobby.classList.remove('hidden');
}

// ============================================================================
// Home Screen Rendering
// ============================================================================

function renderHomeScreen() {
  dom.homeGameGrid.innerHTML = GAME_LIST.map(
    (g) => `
    <button type="button" class="game-tile game-tile-${g.accent}" data-game-id="${g.id}">
      <div class="game-tile-top">
        <span class="game-tile-suit">${g.suitIcon}</span>
        <span class="game-tile-players">${g.playersLabel}</span>
      </div>
      <h2 class="game-tile-title">${g.title}</h2>
      <p class="game-tile-tagline">${g.tagline}</p>
      <div class="game-tile-cta">
        <span>Open Table</span>
        <span aria-hidden="true">→</span>
      </div>
    </button>
  `
  ).join('');

  dom.homeGameGrid.querySelectorAll('.game-tile').forEach((tile) => {
    tile.addEventListener('click', () => {
      openGameSetup(tile.dataset.gameId);
    });
  });
}

// ============================================================================
// Game Setup & Dynamic Options Modal
// ============================================================================

function openGameSetup(gameId, { asOverlay = false } = {}) {
  app.selectedGameId = gameId;
  const meta = GAMES[gameId];
  if (!meta) return;

  dom.lobbyGameSuit.textContent = meta.suitIcon;
  dom.lobbyGameTitle.textContent = meta.title.toUpperCase();
  dom.lobbyGameSubtitle.textContent = `${meta.playersLabel} • ${meta.tagline}`;

  dom.btnCloseLobby.classList.toggle('hidden', !asOverlay || !app.inActiveMatch);
  dom.waitingRoom.classList.add('hidden');
  dom.lobbySetupActions.classList.remove('hidden');
  dom.lobbyOptions.classList.remove('hidden');
  showLobbyError('');

  renderLobbyOptions();
  dom.lobbyModal.classList.remove('hidden');
}

function closeLobbyOverlay() {
  if (!app.inActiveMatch) return;
  if (app.waitingState) {
    // Cancel pending room if opened from mid-game
    network.destroy();
    app.waitingState = null;
    dom.waitingRoom.classList.add('hidden');
    dom.lobbySetupActions.classList.remove('hidden');
    dom.lobbyOptions.classList.remove('hidden');
  }
  showLobbyError('');
  dom.lobbyModal.classList.add('hidden');
}

function renderLobbyOptions() {
  const meta = GAMES[app.selectedGameId];
  const cfg = app.configs[app.selectedGameId];
  dom.lobbyOptions.innerHTML = '';

  const disableEdits = app.waitingState === 'guest';

  const propagateChange = (changedKey, value) => {
    renderLobbyOptions();
    if (app.inActiveMatch && app.activeGameId === app.selectedGameId && app.controller) {
      if (typeof app.controller.updateLiveConfig === 'function') {
        app.controller.updateLiveConfig(cfg);
      } else if (changedKey === 'scoreHistoryInHand') {
        ui.setAllowScoreHistoryInHand(Boolean(value));
      }
    }
    if (app.waitingState === 'host') {
      network.updateHostConfig({
        config: cfg,
        maxPlayers: meta.getTargetSeats(cfg),
      });
      renderWaitingRoomRoster(network.getPublicRoster());
    }
  };

  for (const opt of meta.options) {
    if (opt.showIf && !opt.showIf(cfg)) continue;

    if (opt.type === 'group') {
      const masterOn = cfg[opt.key] !== false;
      const groupCard = document.createElement('div');
      groupCard.className = `flair-group-card${masterOn ? '' : ' is-master-off'}`;
      groupCard.innerHTML = `
        <div class="flair-group-header">
          <div class="flair-group-title-wrap">
            <span class="flair-group-title">✦ ${opt.label}</span>
            ${opt.description ? `<span class="flair-group-desc">${opt.description}</span>` : ''}
          </div>
          <button
            type="button"
            class="flair-switch${masterOn ? ' is-on' : ''}"
            role="switch"
            aria-checked="${masterOn}"
            aria-label="Toggle all ${opt.label}"
            data-group-master="${opt.key}"
            ${disableEdits ? 'disabled' : ''}
          >
            <span class="flair-switch-track"><span class="flair-switch-thumb"></span></span>
            <span class="flair-switch-label">${masterOn ? 'All On' : 'All Off'}</span>
          </button>
        </div>
        <div class="flair-group-items${masterOn ? '' : ' is-dimmed'}">
          ${(opt.items || [])
            .map((item) => {
              const itemOn = cfg[item.key] !== false;
              const effectiveOn = masterOn && itemOn;
              return `
                <div class="flair-item-row">
                  <div class="flair-item-text">
                    <span class="flair-item-label">${item.label}</span>
                    ${item.sub ? `<span class="flair-item-sub">${item.sub}</span>` : ''}
                  </div>
                  <button
                    type="button"
                    class="flair-switch flair-switch-sm${effectiveOn ? ' is-on' : ''}"
                    role="switch"
                    aria-checked="${effectiveOn}"
                    aria-label="${item.label}"
                    data-item-key="${item.key}"
                    ${disableEdits || !masterOn ? 'disabled' : ''}
                  >
                    <span class="flair-switch-track"><span class="flair-switch-thumb"></span></span>
                    <span class="flair-switch-label">${effectiveOn ? 'On' : 'Off'}</span>
                  </button>
                </div>
              `;
            })
            .join('')}
        </div>
      `;

      const masterBtn = groupCard.querySelector('[data-group-master]');
      masterBtn.addEventListener('click', () => {
        if (disableEdits) return;
        const nextVal = !(cfg[opt.key] !== false);
        cfg[opt.key] = nextVal;
        propagateChange(opt.key, nextVal);
      });

      groupCard.querySelectorAll('[data-item-key]').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (disableEdits || cfg[opt.key] === false) return;
          const key = btn.dataset.itemKey;
          const nextVal = !(cfg[key] !== false);
          cfg[key] = nextVal;
          propagateChange(key, nextVal);
        });
      });

      dom.lobbyOptions.appendChild(groupCard);
      continue;
    }

    const row = document.createElement('div');
    row.className = 'field-row';
    const cols = opt.choices.length;
    row.innerHTML = `
      <span class="field-label">${opt.label}</span>
      <div class="segmented-control cols-${cols}" role="radiogroup" aria-label="${opt.label}">
        ${opt.choices
          .map((ch, idx) => {
            const active = String(cfg[opt.key]) === String(ch.value);
            return `
              <button
                type="button"
                class="seg-btn${active ? ' active' : ''}"
                data-opt-key="${opt.key}"
                data-choice-idx="${idx}"
                ${disableEdits ? 'disabled' : ''}
              >
                <strong>${ch.title}</strong>
                ${ch.sub ? `<span>${ch.sub}</span>` : ''}
              </button>
            `;
          })
          .join('')}
      </div>
    `;

    row.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (disableEdits) return;
        const choice = opt.choices[Number(btn.dataset.choiceIdx)];
        cfg[opt.key] = choice.value;
        propagateChange(opt.key, choice.value);
      });
    });

    dom.lobbyOptions.appendChild(row);
  }
}

// ============================================================================
// Waiting Room (2–8 Players)
// ============================================================================

function enterWaitingRoom(role) {
  app.waitingState = role;
  dom.lobbySetupActions.classList.add('hidden');
  dom.waitingRoom.classList.remove('hidden');
  dom.waitingCode.textContent = network.roomCode || '-----';

  const isHost = role === 'host';
  dom.waitingBotToggleWrap.classList.toggle('hidden', !isHost);
  dom.btnStartOnline.classList.toggle('hidden', !isHost);
  dom.waitingSubtitle.textContent = isHost
    ? 'Share this code or invite link with friends to join your table:'
    : 'Connected! Waiting for the host to start the game…';

  // Host can still tweak rules in waiting room; guest sees them read-only
  renderLobbyOptions();
  renderWaitingRoomRoster(network.getPublicRoster());
}

function renderWaitingRoomRoster(roster) {
  if (!app.waitingState) return;
  const meta = GAMES[app.selectedGameId];
  const cfg = app.configs[app.selectedGameId];
  const targetSeats = meta.getTargetSeats(cfg);
  const fillBots = dom.chkFillBots.checked;

  const humans = roster.filter((r) => !r.isBot);
  const items = [];

  for (let i = 0; i < targetSeats; i++) {
    const human = humans[i];
    if (human) {
      items.push(`
        <div class="roster-seat is-filled">
          <span class="roster-idx">${i + 1}</span>
          <span class="roster-name">${human.name}</span>
          <span class="roster-tag ${human.isHost ? 'tag-gold' : 'tag-emerald'}">${human.isHost ? 'Host' : 'Ready'}</span>
        </div>
      `);
    } else if (fillBots && app.waitingState === 'host') {
      const botName = BOT_NAMES[i - humans.length] || `Bot ${i + 1}`;
      items.push(`
        <div class="roster-seat is-bot">
          <span class="roster-idx">${i + 1}</span>
          <span class="roster-name">${botName}</span>
          <span class="roster-tag tag-muted">AI Bot</span>
        </div>
      `);
    } else {
      items.push(`
        <div class="roster-seat is-open">
          <span class="roster-idx">${i + 1}</span>
          <span class="roster-name">Waiting for player…</span>
          <span class="roster-tag tag-muted">Open</span>
        </div>
      `);
    }
  }

  dom.waitingRoster.innerHTML = items.join('');

  if (app.waitingState === 'host') {
    const canStartWithBots = fillBots && humans.length >= 1;
    const canStartHumansOnly =
      !fillBots &&
      (app.selectedGameId === 'holdem'
        ? humans.length >= 2
        : humans.length === targetSeats);

    const ready = canStartWithBots || canStartHumansOnly;
    dom.btnStartOnline.disabled = !ready;

    if (fillBots) {
      const botsNeeded = Math.max(0, targetSeats - humans.length);
      dom.btnStartOnline.textContent =
        botsNeeded > 0
          ? `Start ${meta.title} (${humans.length} Human${humans.length > 1 ? 's' : ''} + ${botsNeeded} Bot${botsNeeded > 1 ? 's' : ''})`
          : `Start ${meta.title} (${humans.length} Players)`;
    } else {
      dom.btnStartOnline.textContent = ready
        ? `Start ${meta.title} (${humans.length} Players)`
        : `Need ${app.selectedGameId === 'holdem' ? '2+' : targetSeats} Humans (or enable Bots)`;
    }
  }
}

// ============================================================================
// Controller Factory & Match Launch
// ============================================================================

function createController(gameId) {
  const meta = GAMES[gameId];
  setCardBackLabel(meta.backLabel);
  if (gameId === 'forty-five') return new FortyFiveController({ ui, network, gameMeta: meta });
  if (gameId === 'sheepshead') return new SheepsheadController({ ui, network, gameMeta: meta });
  if (gameId === 'holdem') return new HoldemController({ ui, network, gameMeta: meta });
  throw new Error(`Unknown game: ${gameId}`);
}

async function launchMatch({ gameId, mode, mySeat, roster, config, roomCode = null }) {
  if (app.controller) {
    app.controller.destroy();
    app.controller = null;
  }

  app.activeGameId = gameId;
  app.selectedGameId = gameId;
  app.inActiveMatch = true;
  app.waitingState = null;

  dom.lobbyModal.classList.add('hidden');
  dom.waitingRoom.classList.add('hidden');
  dom.lobbySetupActions.classList.remove('hidden');
  showTableStage();

  app.controller = createController(gameId);
  await app.controller.startMatch({
    mode,
    mySeat,
    roster,
    config,
    roomCode,
  });
}

// ============================================================================
// Network Event Wiring
// ============================================================================

network.on('onHostReady', (code) => {
  dom.waitingCode.textContent = code;
  showLobbyError('');
  enterWaitingRoom('host');
});

network.on('onRosterUpdate', (roster, meta) => {
  if (meta && app.waitingState === 'guest') {
    app.selectedGameId = meta.gameId;
    app.configs[meta.gameId] = { ...GAMES[meta.gameId].defaultConfig, ...(meta.config || {}) };
    renderLobbyOptions();
  }
  renderWaitingRoomRoster(roster);
});

network.on('onGuestJoinedRoom', (info) => {
  app.selectedGameId = info.gameId;
  app.configs[info.gameId] = { ...GAMES[info.gameId].defaultConfig, ...(info.config || {}) };
  showHomeError('');
  showLobbyError('');

  if (info.started) {
    // Reconnected directly into an active game!
    launchMatch({
      gameId: info.gameId,
      mode: 'guest',
      mySeat: info.seatIndex,
      roster: info.roster,
      config: app.configs[info.gameId],
      roomCode: info.roomCode,
    });
  } else {
    openGameSetup(info.gameId, { asOverlay: false });
    enterWaitingRoom('guest');
    renderWaitingRoomRoster(info.roster);
  }
});

network.on('onMessageFromGuest', async (fromSeat, msg) => {
  if (app.controller && typeof app.controller.handleHostMessage === 'function') {
    await app.controller.handleHostMessage(fromSeat, msg);
  }
});

network.on('onMessageFromHost', async (msg) => {
  if (msg?.type === '__start_match') {
    await launchMatch({
      gameId: msg.gameId,
      mode: 'guest',
      mySeat: network.mySeat,
      roster: msg.roster,
      config: msg.config,
      roomCode: network.roomCode,
    });
    return;
  }

  if (app.controller && typeof app.controller.handleGuestMessage === 'function') {
    await app.controller.handleGuestMessage(msg);
  }
});

network.on('onPeerDisconnected', (seatIndex, name) => {
  if (app.inActiveMatch) {
    ui.setStatus(
      network.role === 'guest'
        ? 'Disconnected from table host.'
        : `${name || `Seat ${seatIndex + 1}`} disconnected (they can rejoin with the same link).`
    );
  } else if (app.waitingState === 'guest') {
    showLobbyError('Host closed the table.');
    app.waitingState = null;
    dom.waitingRoom.classList.add('hidden');
    dom.lobbySetupActions.classList.remove('hidden');
  }
});

network.on('onError', (msg) => {
  if (!dom.homeScreen.classList.contains('hidden')) {
    showHomeError(msg);
  } else {
    showLobbyError(msg);
  }
});

// ============================================================================
// UI Event Listeners
// ============================================================================

const savedName = loadPlayerName();
if (savedName) syncPlayerNameInputs(savedName);

dom.homePlayerName.addEventListener('input', (e) => syncPlayerNameInputs(e.target.value));
dom.lobbyPlayerName.addEventListener('input', (e) => syncPlayerNameInputs(e.target.value));

// Quick Join from Home Screen (auto-detects which game the host opened!)
function attemptJoin(codeInputEl) {
  const code = codeInputEl.value.trim().toUpperCase();
  if (!code) {
    const msg = 'Enter a 5-letter table code to join.';
    if (!dom.homeScreen.classList.contains('hidden')) showHomeError(msg);
    else showLobbyError(msg);
    return;
  }
  showHomeError('');
  showLobbyError('');
  try {
    network.joinRoom(code, { name: getPlayerName('Player') });
  } catch (err) {
    const msg = err.message || 'Could not join table.';
    if (!dom.homeScreen.classList.contains('hidden')) showHomeError(msg);
    else showLobbyError(msg);
  }
}

dom.btnHomeJoin.addEventListener('click', () => attemptJoin(dom.homeRoomCode));
dom.homeRoomCode.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') attemptJoin(dom.homeRoomCode);
});

dom.btnJoinRoom.addEventListener('click', () => attemptJoin(dom.inputRoomCode));
dom.inputRoomCode.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') attemptJoin(dom.inputRoomCode);
});

// Play Solo vs Bots
dom.btnPlaySolo.addEventListener('click', async () => {
  network.destroy();
  showLobbyError('');
  const gameId = app.selectedGameId;
  const meta = GAMES[gameId];
  const cfg = { ...app.configs[gameId] };
  const targetSeats = meta.getTargetSeats(cfg);
  const myName = getPlayerName('You');

  const roster = [{ seatIndex: 0, name: myName, isHost: true, isBot: false, connected: true }];
  for (let i = 1; i < targetSeats; i++) {
    roster.push({
      seatIndex: i,
      name: BOT_NAMES[i - 1] || `Bot ${i}`,
      isHost: false,
      isBot: true,
      connected: true,
    });
  }

  await launchMatch({
    gameId,
    mode: 'solo',
    mySeat: 0,
    roster,
    config: cfg,
  });
});

// Host Online Table
dom.btnHostRoom.addEventListener('click', () => {
  showLobbyError('');
  const gameId = app.selectedGameId;
  const meta = GAMES[gameId];
  const cfg = { ...app.configs[gameId] };
  try {
    network.hostRoom({
      gameId,
      config: cfg,
      hostName: getPlayerName('Host'),
      maxPlayers: meta.getTargetSeats(cfg),
    });
  } catch (err) {
    showLobbyError(err.message);
  }
});

dom.chkFillBots.addEventListener('change', () => {
  renderWaitingRoomRoster(network.getPublicRoster());
});

// Host starts the online match for all connected seats (+ optional bots)
dom.btnStartOnline.addEventListener('click', async () => {
  if (app.waitingState !== 'host') return;
  const gameId = app.selectedGameId;
  const meta = GAMES[gameId];
  const cfg = { ...app.configs[gameId] };
  const fillBots = dom.chkFillBots.checked;
  const humansCount = network.getPublicRoster().filter((r) => !r.isBot).length;
  const targetSeats = fillBots ? meta.getTargetSeats(cfg) : humansCount;

  const finalRoster = network.finalizeRosterForStart(targetSeats, BOT_NAMES);
  const publicRoster = finalRoster.map((p) => ({
    seatIndex: p.seatIndex,
    name: p.name,
    isHost: p.isHost,
    isBot: p.isBot,
    connected: p.connected,
  }));

  network.broadcast({
    type: '__start_match',
    gameId,
    config: cfg,
    roster: publicRoster,
  });

  await launchMatch({
    gameId,
    mode: 'host',
    mySeat: 0,
    roster: publicRoster,
    config: cfg,
    roomCode: network.roomCode,
  });
});

dom.btnCopyLink.addEventListener('click', async () => {
  const url = new URL(window.location.href);
  url.searchParams.set('join', network.roomCode);
  try {
    await navigator.clipboard.writeText(url.toString());
    dom.btnCopyLink.textContent = 'Link Copied!';
    setTimeout(() => {
      dom.btnCopyLink.textContent = 'Copy Invite Link';
    }, 1800);
  } catch {
    dom.btnCopyLink.textContent = `Code: ${network.roomCode}`;
  }
});

dom.btnCancelWaiting.addEventListener('click', () => {
  network.destroy();
  app.waitingState = null;
  dom.waitingRoom.classList.add('hidden');
  dom.lobbySetupActions.classList.remove('hidden');
  renderLobbyOptions();
});

// Lobby Modal open/close & Home navigation
dom.btnLobby.addEventListener('click', () => {
  openGameSetup(app.activeGameId || app.selectedGameId, { asOverlay: true });
});

dom.btnCloseLobby.addEventListener('click', closeLobbyOverlay);

dom.btnGoHome.addEventListener('click', () => {
  if (app.inActiveMatch) {
    showHomeScreen();
  } else {
    network.destroy();
    app.waitingState = null;
    dom.lobbyModal.classList.add('hidden');
    dom.homeScreen.classList.remove('hidden');
  }
});

dom.btnBackLobby.addEventListener('click', () => {
  ui.hideSummary();
  showHomeScreen();
});

dom.lobbyModal.addEventListener('click', (e) => {
  if (e.target === dom.lobbyModal) {
    if (app.inActiveMatch) {
      closeLobbyOverlay();
    } else if (!app.waitingState) {
      dom.lobbyModal.classList.add('hidden');
    }
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (ui.scoreHistoryOpen) {
      ui.toggleScoreHistory(false);
    } else if (!ui.dom.rulesDrawer.classList.contains('hidden')) {
      ui.dom.rulesDrawer.classList.add('hidden');
    } else if (!dom.lobbyModal.classList.contains('hidden')) {
      if (app.inActiveMatch) closeLobbyOverlay();
      else if (!app.waitingState) dom.lobbyModal.classList.add('hidden');
    }
  }
});

// Assisted Play Coach Toggle, Rules Drawer & Mute
const btnAssist = document.getElementById('btn-assist');
if (btnAssist) {
  btnAssist.addEventListener('click', () => {
    ui.setAssistEnabled(!ui.assistEnabled);
    if (app.controller && typeof app.controller.refreshAssist === 'function') {
      app.controller.refreshAssist();
    }
  });
}

dom.btnRules.addEventListener('click', () => {
  ui.dom.rulesDrawer.classList.toggle('hidden');
});
dom.btnCloseRules.addEventListener('click', () => {
  ui.dom.rulesDrawer.classList.add('hidden');
});
dom.btnMute.addEventListener('click', () => {
  const muted = sound.toggleMute();
  dom.muteIcon.textContent = muted ? '🔇' : '🔊';
});

// Init Home Screen & Check ?join=CODE URL parameter
renderHomeScreen();

(function initFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const joinCode = params.get('join');
  if (joinCode) {
    const clean = joinCode.toUpperCase().slice(0, 6);
    dom.homeRoomCode.value = clean;
    dom.inputRoomCode.value = clean;
    dom.homeRoomCode.focus();
  }
})();
