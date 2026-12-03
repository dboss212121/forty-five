import {
  TARGET_SCORE,
  SUIT_META,
  createDeck,
  shuffleDeck,
  getLegalPlays,
  determineTrickWinner,
  scoreHand,
  checkRobEligibility,
  sortHand,
  getTrumpHierarchyLabels,
  cardLabel,
} from './rules.js';
import { createCardElement, setCardTrumpState } from './cards.js';
import { flyCard, getRelativeRect, wait } from './animator.js';
import { chooseAiRob, chooseAiCard } from './ai.js';
import { sound } from './audio.js';
import { PeerTableClient } from './network.js';

// ============================================================================
// DOM References
// ============================================================================

const dom = {
  modePill: document.getElementById('mode-pill'),
  hudSelfName: document.getElementById('hud-self-name'),
  hudSelfScore: document.getElementById('hud-self-score'),
  hudOppName: document.getElementById('hud-opp-name'),
  hudOppScore: document.getElementById('hud-opp-score'),
  hudTricks: document.getElementById('hud-tricks'),

  btnRules: document.getElementById('btn-rules'),
  btnMute: document.getElementById('btn-mute'),
  muteIcon: document.getElementById('mute-icon'),
  btnLeave: document.getElementById('btn-leave'),

  oppPlate: document.getElementById('opp-plate'),
  oppAvatar: document.getElementById('opp-avatar'),
  oppName: document.getElementById('opp-name'),
  oppDealerChip: document.getElementById('opp-dealer-chip'),
  oppTricksLabel: document.getElementById('opp-tricks-label'),
  oppHand: document.getElementById('opp-hand'),
  oppTrickPile: document.getElementById('opp-trick-pile'),

  selfPlate: document.getElementById('self-plate'),
  selfAvatar: document.getElementById('self-avatar'),
  selfName: document.getElementById('self-name'),
  selfDealerChip: document.getElementById('self-dealer-chip'),
  selfTricksLabel: document.getElementById('self-tricks-label'),
  selfHand: document.getElementById('self-hand'),
  selfTrickPile: document.getElementById('self-trick-pile'),

  deckStack: document.getElementById('deck-stack'),
  trumpCardSlot: document.getElementById('trump-card-slot'),
  trumpBadge: document.getElementById('trump-badge'),
  trumpBadgeSuit: document.getElementById('trump-badge-suit'),
  trumpOrderStrip: document.getElementById('trump-order-strip'),
  stripRanks: document.getElementById('strip-ranks'),

  trickSlotOpp: document.getElementById('trick-slot-opp'),
  trickSlotSelf: document.getElementById('trick-slot-self'),

  tableStatus: document.getElementById('table-status'),
  robBar: document.getElementById('rob-bar'),
  robPrompt: document.getElementById('rob-prompt'),
  btnConfirmRob: document.getElementById('btn-confirm-rob'),
  btnDeclineRob: document.getElementById('btn-decline-rob'),

  fxLayer: document.getElementById('fx-layer'),

  // Lobby
  lobbyModal: document.getElementById('lobby-modal'),
  btnCloseLobby: document.getElementById('btn-close-lobby'),
  inputPlayerName: document.getElementById('input-player-name'),
  segStandard: document.getElementById('seg-standard'),
  segAlternative: document.getElementById('seg-alternative'),
  btnPlaySolo: document.getElementById('btn-play-solo'),
  btnHostRoom: document.getElementById('btn-host-room'),
  inputRoomCode: document.getElementById('input-room-code'),
  btnJoinRoom: document.getElementById('btn-join-room'),
  hostWaiting: document.getElementById('host-waiting'),
  waitingCode: document.getElementById('waiting-code'),
  btnCopyLink: document.getElementById('btn-copy-link'),
  btnCancelHost: document.getElementById('btn-cancel-host'),
  lobbyError: document.getElementById('lobby-error'),

  // Summary
  summaryModal: document.getElementById('summary-modal'),
  summaryKicker: document.getElementById('summary-kicker'),
  summaryTitle: document.getElementById('summary-title'),
  summaryDesc: document.getElementById('summary-desc'),
  sumSelfName: document.getElementById('sum-self-name'),
  sumSelfScore: document.getElementById('sum-self-score'),
  sumOppName: document.getElementById('sum-opp-name'),
  sumOppScore: document.getElementById('sum-opp-score'),
  btnNextHand: document.getElementById('btn-next-hand'),
  btnBackLobby: document.getElementById('btn-back-lobby'),
  summaryWait: document.getElementById('summary-wait'),

  // Rules drawer
  rulesDrawer: document.getElementById('rules-drawer'),
  btnCloseRules: document.getElementById('btn-close-rules'),
};

// ============================================================================
// Game State
// ============================================================================

const peer = new PeerTableClient();

const state = {
  mode: 'lobby', // 'lobby' | 'solo' | 'host' | 'guest'
  mySeat: 0,
  scoringMode: 'standard', // 'standard' | 'alternative'
  playerNames: ['You', 'House Bot'],
  scores: [0, 0],
  dealerIndex: 0,
  handNumber: 0,

  // Active hand
  phase: 'idle', // 'idle' | 'dealing' | 'robbing' | 'playing' | 'resolving' | 'hand-end' | 'match-end'
  hands: [[], []], // In guest mode, hands[oppSeat] is array of null placeholders matching length
  turnedCard: null,
  turnedFaceDown: false,
  trumpSuit: null,
  robInfo: null, // { playerIndex, reason }
  selectedRobCardId: null,

  currentTurn: 0,
  trick: [], // [{ playerIndex, card }]
  tricksWon: [0, 0],
  busy: false, // blocks clicks during animations
};

const oppSeat = () => (state.mySeat === 0 ? 1 : 0);
const isAuthoritative = () => state.mode === 'solo' || state.mode === 'host';

// ============================================================================
// UI Helpers
// ============================================================================

function showLobbyError(msg) {
  if (!msg) {
    dom.lobbyError.classList.add('hidden');
    dom.lobbyError.textContent = '';
  } else {
    dom.lobbyError.textContent = msg;
    dom.lobbyError.classList.remove('hidden');
  }
}

function setStatus(text) {
  dom.tableStatus.textContent = text;
}

function updateHudAndPlates() {
  const me = state.mySeat;
  const opp = oppSeat();

  dom.hudSelfName.textContent = state.playerNames[me];
  dom.hudOppName.textContent = state.playerNames[opp];
  dom.hudSelfScore.textContent = String(state.scores[me]);
  dom.hudOppScore.textContent = String(state.scores[opp]);
  dom.hudTricks.textContent = `Tricks ${state.tricksWon[me]} – ${state.tricksWon[opp]}`;

  dom.selfName.textContent = state.playerNames[me];
  dom.oppName.textContent = state.playerNames[opp];
  dom.selfAvatar.textContent = (state.playerNames[me][0] || 'Y').toUpperCase();
  dom.oppAvatar.textContent = (state.playerNames[opp][0] || 'O').toUpperCase();

  dom.selfTricksLabel.textContent = `${state.tricksWon[me]} ${state.tricksWon[me] === 1 ? 'trick' : 'tricks'}`;
  dom.oppTricksLabel.textContent = `${state.tricksWon[opp]} ${state.tricksWon[opp] === 1 ? 'trick' : 'tricks'}`;

  const showDealer = state.phase !== 'idle';
  dom.selfDealerChip.classList.toggle('hidden', !showDealer || state.dealerIndex !== me);
  dom.oppDealerChip.classList.toggle('hidden', !showDealer || state.dealerIndex !== opp);

  const myTurn =
    (state.phase === 'playing' && state.currentTurn === me) ||
    (state.phase === 'robbing' && state.robInfo?.playerIndex === me);
  const oppTurn =
    (state.phase === 'playing' && state.currentTurn === opp) ||
    (state.phase === 'robbing' && state.robInfo?.playerIndex === opp);

  dom.selfPlate.classList.toggle('is-active-turn', myTurn);
  dom.oppPlate.classList.toggle('is-active-turn', oppTurn);
}

function renderTrumpInfo() {
  if (!state.trumpSuit) {
    dom.trumpBadge.classList.add('hidden');
    dom.trumpOrderStrip.classList.add('hidden');
    return;
  }

  const meta = SUIT_META[state.trumpSuit];
  dom.trumpBadge.classList.remove('hidden');
  dom.trumpBadgeSuit.textContent = meta.symbol;
  dom.trumpBadgeSuit.classList.toggle('is-red', meta.color === 'red');

  // Populate quick-peek trump order strip
  const labels = getTrumpHierarchyLabels(state.trumpSuit);
  dom.stripRanks.innerHTML = labels
    .map((lbl, idx) => {
      const isRed = lbl.includes('♥') || lbl.includes('♦');
      const top3 = idx < 3;
      return `<span class="strip-chip${top3 ? ' is-top3' : ''}${isRed ? ' is-red' : ''}">${lbl}</span>`;
    })
    .join('');
  dom.trumpOrderStrip.classList.remove('hidden');
}

function renderTurnedTrumpSlot() {
  dom.trumpCardSlot.innerHTML = '';
  if (!state.turnedCard) return;
  const el = createCardElement(state.turnedCard, {
    faceUp: !state.turnedFaceDown,
    trumpSuit: state.trumpSuit,
  });
  dom.trumpCardSlot.appendChild(el);
}

function renderTrickPiles() {
  const renderPile = (container, count) => {
    container.innerHTML = '';
    for (let i = 0; i < count; i++) {
      const stack = document.createElement('div');
      stack.className = 'trick-mini-stack';
      const angle = (i % 2 === 0 ? -1 : 1) * (4 + i * 2);
      const offsetX = i * 4;
      const offsetY = -i * 3;
      stack.style.transform = `translate(${offsetX}px, ${offsetY}px) rotate(${angle}deg)`;
      container.appendChild(stack);
    }
  };

  renderPile(dom.selfTrickPile, state.tricksWon[state.mySeat]);
  renderPile(dom.oppTrickPile, state.tricksWon[oppSeat()]);
}

function renderHands() {
  const me = state.mySeat;
  const opp = oppSeat();

  // Render Opponent Hand (face-down fan)
  const oppCards = state.hands[opp] || [];
  dom.oppHand.innerHTML = '';
  oppCards.forEach((_, idx) => {
    const el = createCardElement(null, { faceUp: false });
    const mid = (oppCards.length - 1) / 2;
    const offset = idx - mid;
    el.style.setProperty('--fan-rot', `${-offset * 4.2}deg`);
    el.style.setProperty('--fan-y', `${-Math.abs(offset) * 3}px`);
    dom.oppHand.appendChild(el);
  });

  // Render Self Hand (face-up interactive fan)
  const myCards = state.hands[me] || [];
  const leadCard = state.trick.length === 1 ? state.trick[0].card : null;
  const isMyPlayTurn = state.phase === 'playing' && state.currentTurn === me && !state.busy;
  const isMyRobTurn =
    state.phase === 'robbing' && state.robInfo?.playerIndex === me && !state.busy;

  const legalIds = new Set(
    isMyPlayTurn
      ? getLegalPlays(myCards, leadCard, state.trumpSuit).map((c) => c.id)
      : []
  );

  dom.selfHand.innerHTML = '';
  myCards.forEach((card, idx) => {
    const el = createCardElement(card, {
      faceUp: true,
      trumpSuit: state.trumpSuit,
    });
    const mid = (myCards.length - 1) / 2;
    const offset = idx - mid;
    el.style.setProperty('--fan-rot', `${offset * 5}deg`);
    el.style.setProperty('--fan-y', `${Math.abs(offset) * 5}px`);

    if (isMyPlayTurn) {
      if (legalIds.has(card.id)) {
        el.classList.add('is-playable');
        el.addEventListener('click', () => handleSelfCardClick(card, el));
      } else {
        el.classList.add('is-unplayable');
      }
    } else if (isMyRobTurn) {
      // During rob, you can discard any card except the Ace of trump you hold (if holds-ace)
      const isHeldTrumpAce =
        state.robInfo.reason === 'holds-ace' &&
        card.suit === state.trumpSuit &&
        card.rank === 'A';
      if (!isHeldTrumpAce) {
        el.classList.add('is-playable');
        if (state.selectedRobCardId === card.id) {
          el.classList.add('is-selected-rob');
        }
        el.addEventListener('click', () => {
          state.selectedRobCardId = state.selectedRobCardId === card.id ? null : card.id;
          dom.btnConfirmRob.disabled = !state.selectedRobCardId;
          renderHands();
        });
      } else {
        el.classList.add('is-unplayable');
      }
    }

    dom.selfHand.appendChild(el);
  });
}

function renderTrickSlots(winnerSeat = null) {
  const me = state.mySeat;
  const opp = oppSeat();

  dom.trickSlotSelf.innerHTML = '';
  dom.trickSlotOpp.innerHTML = '';
  dom.trickSlotSelf.classList.remove('is-winner');
  dom.trickSlotOpp.classList.remove('is-winner');

  for (const play of state.trick) {
    const slot = play.playerIndex === me ? dom.trickSlotSelf : dom.trickSlotOpp;
    const cardEl = createCardElement(play.card, {
      faceUp: true,
      trumpSuit: state.trumpSuit,
    });
    slot.appendChild(cardEl);
    if (winnerSeat !== null && play.playerIndex === winnerSeat) {
      slot.classList.add('is-winner');
    }
  }
}

function updateRobBar() {
  const isMyRob = state.phase === 'robbing' && state.robInfo?.playerIndex === state.mySeat;
  dom.robBar.classList.toggle('hidden', !isMyRob);
  if (!isMyRob) return;

  const trumpLbl = cardLabel(state.turnedCard);
  if (state.robInfo.reason === 'turned-ace') {
    dom.robPrompt.textContent = `Ace turned (${trumpLbl})! Select a card to discard and claim it, or Keep Hand.`;
    dom.btnConfirmRob.textContent = `Claim ${trumpLbl}`;
    dom.btnDeclineRob.textContent = 'Keep Hand';
  } else {
    dom.robPrompt.textContent = `You hold the Ace of ${SUIT_META[state.trumpSuit].name}! Select a card to trade for ${trumpLbl}, or Turn Down.`;
    dom.btnConfirmRob.textContent = `Rob ${trumpLbl}`;
    dom.btnDeclineRob.textContent = 'Turn Down';
  }
  dom.btnConfirmRob.disabled = !state.selectedRobCardId;
}

function clearTableVisuals() {
  dom.selfHand.innerHTML = '';
  dom.oppHand.innerHTML = '';
  dom.trumpCardSlot.innerHTML = '';
  dom.trickSlotSelf.innerHTML = '';
  dom.trickSlotOpp.innerHTML = '';
  dom.selfTrickPile.innerHTML = '';
  dom.oppTrickPile.innerHTML = '';
  dom.trumpBadge.classList.add('hidden');
  dom.trumpOrderStrip.classList.add('hidden');
  dom.robBar.classList.add('hidden');
}

// ============================================================================
// Core Flow — Authoritative (Solo & Host) + Synchronized Animations
// ============================================================================

async function startMatch({ mode, mySeat, names, scoringMode, roomCode = null }) {
  state.mode = mode;
  state.mySeat = mySeat;
  state.playerNames = names;
  state.scoringMode = scoringMode;
  state.scores = [0, 0];
  state.handNumber = 0;
  state.dealerIndex = 0;
  state.tricksWon = [0, 0];

  dom.lobbyModal.classList.add('hidden');
  dom.summaryModal.classList.add('hidden');
  dom.btnLeave.classList.remove('hidden');

  if (mode === 'solo') {
    dom.modePill.textContent = `Solo • ${scoringMode === 'standard' ? '5/10' : '5/15/25'}`;
  } else {
    dom.modePill.textContent = `Table ${roomCode} • ${scoringMode === 'standard' ? '5/10' : '5/15/25'}`;
  }

  updateHudAndPlates();

  if (isAuthoritative()) {
    await startNewHandAuthoritative();
  }
}

async function startNewHandAuthoritative() {
  state.handNumber += 1;
  if (state.handNumber > 1) {
    state.dealerIndex = state.dealerIndex === 0 ? 1 : 0;
  }

  const deck = shuffleDeck(createDeck());
  const nonDealer = state.dealerIndex === 0 ? 1 : 0;

  // Authentic Forty-Five deal: 3 cards then 2 cards clockwise starting left of dealer
  const dealt = [[], []];
  let cursor = 0;
  for (let i = 0; i < 3; i++) dealt[nonDealer].push(deck[cursor++]);
  for (let i = 0; i < 3; i++) dealt[state.dealerIndex].push(deck[cursor++]);
  for (let i = 0; i < 2; i++) dealt[nonDealer].push(deck[cursor++]);
  for (let i = 0; i < 2; i++) dealt[state.dealerIndex].push(deck[cursor++]);

  const turnedCard = deck[cursor++];
  const trumpSuit = turnedCard.suit;

  dealt[0] = sortHand(dealt[0], trumpSuit);
  dealt[1] = sortHand(dealt[1], trumpSuit);

  const robInfo = checkRobEligibility(dealt, turnedCard, state.dealerIndex);

  // Send deal event to Guest (sanitized so Guest only sees their own hand!)
  if (state.mode === 'host') {
    peer.send({
      type: 'deal',
      handNumber: state.handNumber,
      dealerIndex: state.dealerIndex,
      yourHand: dealt[1],
      oppCount: dealt[0].length,
      turnedCard,
      robInfo,
      scores: state.scores,
    });
  }

  await runDealSequence({
    hands: dealt,
    turnedCard,
    robInfo,
  });
}

async function runDealSequence({ hands, turnedCard, robInfo }) {
  state.busy = true;
  state.phase = 'dealing';
  state.hands = [[], []];
  state.turnedCard = null;
  state.turnedFaceDown = false;
  state.trumpSuit = null;
  state.robInfo = null;
  state.selectedRobCardId = null;
  state.trick = [];
  state.tricksWon = [0, 0];

  dom.summaryModal.classList.add('hidden');
  clearTableVisuals();
  updateHudAndPlates();
  setStatus(`Dealing Hand #${state.handNumber}…`);

  const deckRect = getRelativeRect(dom.deckStack, dom.fxLayer);
  const selfRect = getRelativeRect(dom.selfHand, dom.fxLayer);
  const oppRect = getRelativeRect(dom.oppHand, dom.fxLayer);
  const nonDealer = state.dealerIndex === 0 ? 1 : 0;

  // Deal order: 3 to non-dealer, 3 to dealer, 2 to non-dealer, 2 to dealer
  const packets = [
    { seat: nonDealer, count: 3 },
    { seat: state.dealerIndex, count: 3 },
    { seat: nonDealer, count: 2 },
    { seat: state.dealerIndex, count: 2 },
  ];

  const spreadStep = Math.min(34, deckRect.width * 0.42);
  const dealtCounts = [0, 0];
  for (const pkt of packets) {
    for (let i = 0; i < pkt.count; i++) {
      const seat = pkt.seat;
      const isMe = seat === state.mySeat;
      const card = hands[seat][dealtCounts[seat]++];
      const targetRect = isMe ? selfRect : oppRect;

      sound.playDeal();
      flyCard({
        fxLayer: dom.fxLayer,
        card: isMe ? card : null,
        fromRect: deckRect,
        toRect: {
          ...targetRect,
          cx: targetRect.cx + (dealtCounts[seat] - 3) * spreadStep,
        },
        startFaceUp: false,
        endFaceUp: isMe,
        duration: 300,
        arcLift: isMe ? 20 : 14,
        cardWidth: deckRect.width,
        cardHeight: deckRect.height,
        keepScale: true,
      });

      await wait(85);
      state.hands[seat].push(card);
      renderHands();
    }
    await wait(90);
  }

  await wait(240);

  // Flip the turned trump card onto the pedestal!
  const trumpSlotRect = getRelativeRect(dom.trumpCardSlot, dom.fxLayer);
  sound.playFlip();
  await flyCard({
    fxLayer: dom.fxLayer,
    card: turnedCard,
    fromRect: deckRect,
    toRect: trumpSlotRect,
    startFaceUp: false,
    endFaceUp: true,
    duration: 460,
    arcLift: 28,
    trumpSuit: turnedCard.suit,
    cardWidth: deckRect.width,
    cardHeight: deckRect.height,
    keepScale: true,
  });

  state.turnedCard = turnedCard;
  state.trumpSuit = turnedCard.suit;
  state.hands[state.mySeat] = sortHand(state.hands[state.mySeat], state.trumpSuit);

  renderTurnedTrumpSlot();
  renderTrumpInfo();
  renderHands();

  // Subtle badge update on all self cards
  dom.selfHand.querySelectorAll('.card-3d').forEach((el, idx) => {
    setCardTrumpState(el, state.hands[state.mySeat][idx], state.trumpSuit);
  });

  await wait(260);
  state.busy = false;

  // Check Robbing the Trump phase
  if (robInfo) {
    state.phase = 'robbing';
    state.robInfo = robInfo;
    updateHudAndPlates();
    updateRobBar();
    renderHands();

    if (robInfo.playerIndex === state.mySeat) {
      setStatus(`Trump is ${SUIT_META[state.trumpSuit].name} — Rob or Turn Down?`);
    } else {
      setStatus(`${state.playerNames[robInfo.playerIndex]} may rob the trump…`);
      if (state.mode === 'solo') {
        await wait(850);
        const decision = chooseAiRob(state.hands[1], state.turnedCard, state.trumpSuit);
        await resolveRobAuthoritative(1, decision);
      }
    }
  } else {
    beginPlayingPhase();
  }
}

function beginPlayingPhase() {
  state.phase = 'playing';
  state.robInfo = null;
  state.selectedRobCardId = null;
  state.currentTurn = state.dealerIndex === 0 ? 1 : 0; // Non-dealer leads first
  updateRobBar();
  updateHudAndPlates();
  renderHands();

  if (state.currentTurn === state.mySeat) {
    setStatus(`Trump is ${SUIT_META[state.trumpSuit].name} ${SUIT_META[state.trumpSuit].symbol} — Your lead!`);
  } else {
    setStatus(`Trump is ${SUIT_META[state.trumpSuit].name} ${SUIT_META[state.trumpSuit].symbol} — ${state.playerNames[state.currentTurn]}'s lead`);
    if (state.mode === 'solo') {
      scheduleAiPlay();
    }
  }
}

async function resolveRobAuthoritative(playerIndex, decision) {
  if (state.phase !== 'robbing' || !state.robInfo || state.robInfo.playerIndex !== playerIndex) {
    return;
  }

  let newHandForGuest = null;
  if (decision.action === 'rob') {
    const hand = state.hands[playerIndex];
    const idx = hand.findIndex((c) => c.id === decision.discardId);
    if (idx === -1) return;
    hand.splice(idx, 1);
    hand.push(state.turnedCard);
    state.hands[playerIndex] = sortHand(hand, state.trumpSuit);
    if (playerIndex === 1) {
      newHandForGuest = state.hands[1];
    }
  }

  if (state.mode === 'host') {
    peer.send({
      type: 'rob-result',
      playerIndex,
      action: decision.action,
      yourHand: newHandForGuest,
    });
  }

  await animateRobOutcome(playerIndex, decision.action);
  beginPlayingPhase();
}

async function animateRobOutcome(playerIndex, action) {
  state.busy = true;
  dom.robBar.classList.add('hidden');

  const isMe = playerIndex === state.mySeat;
  const trumpRect = getRelativeRect(dom.trumpCardSlot, dom.fxLayer);
  const deckRect = getRelativeRect(dom.deckStack, dom.fxLayer);
  const handRect = getRelativeRect(isMe ? dom.selfHand : dom.oppHand, dom.fxLayer);

  if (action === 'rob') {
    sound.playRob();
    setStatus(`${state.playerNames[playerIndex]} robbed ${cardLabel(state.turnedCard)}!`);

    // Discard flies face-down to deck, turned card flies into robber's hand
    const takenCard = state.turnedCard;
    state.turnedCard = null;
    renderTurnedTrumpSlot();

    await Promise.all([
      flyCard({
        fxLayer: dom.fxLayer,
        card: null,
        fromRect: handRect,
        toRect: deckRect,
        startFaceUp: false,
        endFaceUp: false,
        duration: 420,
        arcLift: 24,
        cardWidth: deckRect.width,
        cardHeight: deckRect.height,
        keepScale: true,
      }),
      flyCard({
        fxLayer: dom.fxLayer,
        card: takenCard,
        fromRect: trumpRect,
        toRect: handRect,
        startFaceUp: true,
        endFaceUp: isMe,
        duration: 460,
        arcLift: 30,
        trumpSuit: state.trumpSuit,
        cardWidth: trumpRect.width,
        cardHeight: trumpRect.height,
        keepScale: true,
      }),
    ]);
  } else {
    sound.playFlip();
    setStatus(`${state.playerNames[playerIndex]} turned down the trump.`);
    state.turnedFaceDown = true;
    const cardEl = dom.trumpCardSlot.querySelector('.card-3d');
    if (cardEl) {
      cardEl.classList.add('is-facedown');
    }
    await wait(520);
  }

  renderHands();
  await wait(240);
  state.busy = false;
}

// ============================================================================
// Card Play & Trick Resolution
// ============================================================================

async function handleSelfCardClick(card, cardEl) {
  if (state.busy || state.phase !== 'playing' || state.currentTurn !== state.mySeat) return;

  const fromRect = getRelativeRect(cardEl, dom.fxLayer);

  if (isAuthoritative()) {
    await executeCardPlayAuthoritative(state.mySeat, card.id, fromRect);
  } else {
    // Guest sends play intent to Host
    state.busy = true;
    peer.send({ type: 'play-card', cardId: card.id });
  }
}

async function executeCardPlayAuthoritative(playerIndex, cardId, customFromRect = null) {
  if (state.phase !== 'playing' || state.currentTurn !== playerIndex) return;

  const hand = state.hands[playerIndex];
  const cardIdx = hand.findIndex((c) => c.id === cardId);
  if (cardIdx === -1) return;

  const card = hand[cardIdx];
  const leadCard = state.trick.length === 1 ? state.trick[0].card : null;
  const legal = getLegalPlays(hand, leadCard, state.trumpSuit);
  if (!legal.some((c) => c.id === card.id)) return;

  // Remove card from authoritative hand
  hand.splice(cardIdx, 1);

  if (state.mode === 'host') {
    peer.send({
      type: 'card-played',
      playerIndex,
      card,
    });
  }

  await animateCardPlayed(playerIndex, card, customFromRect);

  if (state.trick.length === 2) {
    await resolveTrickAuthoritative();
  } else {
    state.currentTurn = playerIndex === 0 ? 1 : 0;
    updateHudAndPlates();
    renderHands();

    if (state.currentTurn === state.mySeat) {
      setStatus(`Your turn to follow ${cardLabel(card)}`);
    } else {
      setStatus(`Waiting for ${state.playerNames[state.currentTurn]}…`);
      if (state.mode === 'solo') {
        scheduleAiPlay();
      }
    }
  }
}

async function animateCardPlayed(playerIndex, card, customFromRect = null) {
  state.busy = true;
  const isMe = playerIndex === state.mySeat;

  // Determine source rect before updating hand DOM
  let fromRect = customFromRect;
  if (!fromRect) {
    if (isMe) {
      const el = dom.selfHand.querySelector(`[data-card-id="${card.id}"]`);
      fromRect = getRelativeRect(el || dom.selfHand, dom.fxLayer);
    } else {
      const oppCards = dom.oppHand.querySelectorAll('.card-3d');
      const midCard = oppCards[Math.floor(oppCards.length / 2)] || dom.oppHand;
      fromRect = getRelativeRect(midCard, dom.fxLayer);
    }
  }

  const targetSlot = isMe ? dom.trickSlotSelf : dom.trickSlotOpp;
  const toRect = getRelativeRect(targetSlot, dom.fxLayer);

  // Re-render hands immediately so card leaves the fan
  renderHands();

  sound.playCard();
  await flyCard({
    fxLayer: dom.fxLayer,
    card,
    fromRect,
    toRect,
    startFaceUp: isMe,
    endFaceUp: true,
    duration: 380,
    startRot: isMe ? -3 : 6,
    endRot: isMe ? 4 : -5,
    arcLift: 28,
    trumpSuit: state.trumpSuit,
  });

  state.trick.push({ playerIndex, card });
  renderTrickSlots();
  state.busy = false;
}

async function resolveTrickAuthoritative() {
  state.phase = 'resolving';
  state.busy = true;
  const winnerSeat = determineTrickWinner(state.trick, state.trumpSuit);
  state.tricksWon[winnerSeat] += 1;

  const isHandOver = state.tricksWon[0] + state.tricksWon[1] === 5;
  let handResult = null;
  let matchWinner = null;

  if (isHandOver) {
    handResult = scoreHand(state.tricksWon, state.scoringMode);
    state.scores[handResult.winnerIndex] += handResult.points;
    if (state.scores[handResult.winnerIndex] >= TARGET_SCORE) {
      matchWinner = handResult.winnerIndex;
    }
  }

  if (state.mode === 'host') {
    peer.send({
      type: 'trick-resolved',
      winnerSeat,
      tricksWon: state.tricksWon,
      handResult,
      scores: state.scores,
      matchWinner,
    });
  }

  await animateTrickSweep(winnerSeat);

  if (isHandOver) {
    showHandSummary(handResult, matchWinner);
  } else {
    state.phase = 'playing';
    state.currentTurn = winnerSeat;
    state.busy = false;
    updateHudAndPlates();
    renderHands();

    if (winnerSeat === state.mySeat) {
      setStatus('You lead the next trick!');
    } else {
      setStatus(`${state.playerNames[winnerSeat]} leads next…`);
      if (state.mode === 'solo') {
        scheduleAiPlay();
      }
    }
  }
}

async function animateTrickSweep(winnerSeat) {
  state.busy = true;
  renderTrickSlots(winnerSeat);
  sound.playWinTrick(winnerSeat === state.mySeat);

  setStatus(
    winnerSeat === state.mySeat
      ? 'You won the trick!'
      : `${state.playerNames[winnerSeat]} won the trick`
  );

  await wait(820);

  const pileEl = winnerSeat === state.mySeat ? dom.selfTrickPile : dom.oppTrickPile;
  const toRect = getRelativeRect(pileEl, dom.fxLayer);
  const selfSlotRect = getRelativeRect(dom.trickSlotSelf, dom.fxLayer);
  const oppSlotRect = getRelativeRect(dom.trickSlotOpp, dom.fxLayer);

  const trickCopy = state.trick.slice();
  state.trick = [];
  renderTrickSlots();

  sound.playSweep();
  await Promise.all(
    trickCopy.map((play) => {
      const isMe = play.playerIndex === state.mySeat;
      return flyCard({
        fxLayer: dom.fxLayer,
        card: play.card,
        fromRect: isMe ? selfSlotRect : oppSlotRect,
        toRect,
        startFaceUp: true,
        endFaceUp: false,
        duration: 420,
        arcLift: 16,
        trumpSuit: state.trumpSuit,
      });
    })
  );

  renderTrickPiles();
  updateHudAndPlates();
}

function showHandSummary(handResult, matchWinner) {
  state.phase = matchWinner !== null ? 'match-end' : 'hand-end';
  state.busy = false;
  updateHudAndPlates();

  const me = state.mySeat;
  const opp = oppSeat();

  dom.sumSelfName.textContent = state.playerNames[me];
  dom.sumOppName.textContent = state.playerNames[opp];
  dom.sumSelfScore.textContent = String(state.scores[me]);
  dom.sumOppScore.textContent = String(state.scores[opp]);

  if (matchWinner !== null) {
    sound.playVictory();
    dom.summaryKicker.textContent = 'GAME TO 45 COMPLETE';
    dom.summaryTitle.textContent =
      matchWinner === me ? 'Victory! You Reached 45' : `${state.playerNames[matchWinner]} Wins the Match`;
    dom.summaryDesc.textContent = `${state.playerNames[handResult.winnerIndex]} took ${handResult.winTricks} tricks (+${handResult.points} pts)`;
    dom.btnNextHand.textContent = 'Play Rematch';
    dom.btnBackLobby.classList.remove('hidden');
  } else {
    dom.summaryKicker.textContent = `HAND #${state.handNumber} COMPLETE`;
    dom.summaryTitle.textContent =
      handResult.winnerIndex === me
        ? 'You Won the Hand'
        : `${state.playerNames[handResult.winnerIndex]} Won the Hand`;
    dom.summaryDesc.textContent = `${handResult.winTricks} tricks taken • +${handResult.points} points`;
    dom.btnNextHand.textContent = 'Deal Next Hand';
    dom.btnBackLobby.classList.add('hidden');
  }

  const isGuest = state.mode === 'guest';
  dom.btnNextHand.classList.toggle('hidden', isGuest);
  dom.summaryWait.classList.toggle('hidden', !isGuest);
  dom.summaryWait.textContent =
    matchWinner !== null
      ? 'Waiting for host to start a rematch…'
      : 'Waiting for host to deal the next hand…';

  dom.summaryModal.classList.remove('hidden');
}

function scheduleAiPlay() {
  setTimeout(async () => {
    if (state.mode !== 'solo' || state.phase !== 'playing' || state.currentTurn !== 1) return;
    const leadCard = state.trick.length === 1 ? state.trick[0].card : null;
    const card = chooseAiCard(state.hands[1], leadCard, state.trumpSuit);
    if (card) {
      await executeCardPlayAuthoritative(1, card.id);
    }
  }, 680);
}

// ============================================================================
// PeerJS Online Multiplayer Wiring
// ============================================================================

peer.on('onReady', (code) => {
  dom.waitingCode.textContent = code;
  dom.hostWaiting.classList.remove('hidden');
  showLobbyError('');
});

peer.on('onConnected', () => {
  if (peer.role === 'guest') {
    const myName = dom.inputPlayerName.value.trim() || 'Player 2';
    peer.send({ type: 'hello', name: myName });
  }
});

peer.on('onMessage', async (msg) => {
  if (!msg || !msg.type) return;

  // Host receives from Guest
  if (peer.role === 'host') {
    if (msg.type === 'hello') {
      const hostName = dom.inputPlayerName.value.trim() || 'Player 1';
      const guestName = (msg.name || 'Player 2').slice(0, 18);
      dom.hostWaiting.classList.add('hidden');
      peer.send({
        type: 'welcome',
        names: [hostName, guestName],
        scoringMode: state.scoringMode,
        roomCode: peer.roomCode,
      });
      await startMatch({
        mode: 'host',
        mySeat: 0,
        names: [hostName, guestName],
        scoringMode: state.scoringMode,
        roomCode: peer.roomCode,
      });
    } else if (msg.type === 'rob-action') {
      await resolveRobAuthoritative(1, msg.decision);
    } else if (msg.type === 'play-card') {
      await executeCardPlayAuthoritative(1, msg.cardId);
    }
    return;
  }

  // Guest receives from Host
  if (peer.role === 'guest') {
    if (msg.type === 'welcome') {
      await startMatch({
        mode: 'guest',
        mySeat: 1,
        names: msg.names,
        scoringMode: msg.scoringMode,
        roomCode: msg.roomCode,
      });
    } else if (msg.type === 'deal') {
      state.handNumber = msg.handNumber;
      state.dealerIndex = msg.dealerIndex;
      state.scores = msg.scores;
      const placeholderOpp = Array.from({ length: msg.oppCount }, () => null);
      await runDealSequence({
        hands: [placeholderOpp, msg.yourHand],
        turnedCard: msg.turnedCard,
        robInfo: msg.robInfo,
      });
    } else if (msg.type === 'rob-result') {
      if (msg.yourHand) {
        state.hands[1] = msg.yourHand;
      }
      await animateRobOutcome(msg.playerIndex, msg.action);
      beginPlayingPhase();
    } else if (msg.type === 'card-played') {
      // Remove card from appropriate hand
      if (msg.playerIndex === 1) {
        const idx = state.hands[1].findIndex((c) => c.id === msg.card.id);
        if (idx !== -1) state.hands[1].splice(idx, 1);
      } else {
        state.hands[0].pop();
      }
      await animateCardPlayed(msg.playerIndex, msg.card);
      if (state.trick.length === 1) {
        state.currentTurn = msg.playerIndex === 0 ? 1 : 0;
        updateHudAndPlates();
        renderHands();
        setStatus(
          state.currentTurn === state.mySeat
            ? `Your turn to follow ${cardLabel(msg.card)}`
            : `Waiting for ${state.playerNames[state.currentTurn]}…`
        );
      }
    } else if (msg.type === 'trick-resolved') {
      state.tricksWon = msg.tricksWon;
      state.scores = msg.scores;
      await animateTrickSweep(msg.winnerSeat);
      if (msg.handResult) {
        showHandSummary(msg.handResult, msg.matchWinner);
      } else {
        state.phase = 'playing';
        state.currentTurn = msg.winnerSeat;
        state.busy = false;
        updateHudAndPlates();
        renderHands();
        setStatus(
          msg.winnerSeat === state.mySeat
            ? 'You lead the next trick!'
            : `${state.playerNames[msg.winnerSeat]} leads next…`
        );
      }
    }
  }
});

peer.on('onDisconnected', () => {
  if (state.mode === 'host' || state.mode === 'guest') {
    setStatus('Opponent disconnected from the table.');
    state.busy = true;
  }
});

peer.on('onError', (message) => {
  dom.hostWaiting.classList.add('hidden');
  showLobbyError(message);
});

// ============================================================================
// Event Listeners
// ============================================================================

// Scoring mode toggle
[dom.segStandard, dom.segAlternative].forEach((btn) => {
  btn.addEventListener('click', () => {
    state.scoringMode = btn.dataset.scoring;
    dom.segStandard.classList.toggle('active', state.scoringMode === 'standard');
    dom.segAlternative.classList.toggle('active', state.scoringMode === 'alternative');
  });
});

// Play Solo
dom.btnPlaySolo.addEventListener('click', () => {
  peer.destroy();
  dom.hostWaiting.classList.add('hidden');
  showLobbyError('');
  const name = dom.inputPlayerName.value.trim() || 'You';
  startMatch({
    mode: 'solo',
    mySeat: 0,
    names: [name, 'House Bot'],
    scoringMode: state.scoringMode,
  });
});

// Host Online Table
dom.btnHostRoom.addEventListener('click', () => {
  showLobbyError('');
  try {
    peer.hostRoom();
  } catch (err) {
    showLobbyError(err.message);
  }
});

dom.btnCancelHost.addEventListener('click', () => {
  peer.destroy();
  dom.hostWaiting.classList.add('hidden');
});

dom.btnCopyLink.addEventListener('click', async () => {
  const url = new URL(window.location.href);
  url.searchParams.set('join', peer.roomCode);
  try {
    await navigator.clipboard.writeText(url.toString());
    dom.btnCopyLink.textContent = 'Link Copied!';
    setTimeout(() => {
      dom.btnCopyLink.textContent = 'Copy Invite Link';
    }, 1800);
  } catch {
    dom.btnCopyLink.textContent = `Code: ${peer.roomCode}`;
  }
});

// Join Online Table
dom.btnJoinRoom.addEventListener('click', () => {
  showLobbyError('');
  const code = dom.inputRoomCode.value.trim().toUpperCase();
  if (!code) {
    showLobbyError('Enter a 5-letter table code to join.');
    return;
  }
  try {
    peer.joinRoom(code);
  } catch (err) {
    showLobbyError(err.message);
  }
});

dom.inputRoomCode.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') dom.btnJoinRoom.click();
});

// Robbing Controls
dom.btnConfirmRob.addEventListener('click', async () => {
  if (!state.selectedRobCardId || state.busy) return;
  const decision = { action: 'rob', discardId: state.selectedRobCardId };
  state.selectedRobCardId = null;

  if (isAuthoritative()) {
    await resolveRobAuthoritative(state.mySeat, decision);
  } else {
    state.busy = true;
    dom.robBar.classList.add('hidden');
    peer.send({ type: 'rob-action', decision });
  }
});

dom.btnDeclineRob.addEventListener('click', async () => {
  if (state.busy) return;
  const decision = { action: 'decline' };
  state.selectedRobCardId = null;

  if (isAuthoritative()) {
    await resolveRobAuthoritative(state.mySeat, decision);
  } else {
    state.busy = true;
    dom.robBar.classList.add('hidden');
    peer.send({ type: 'rob-action', decision });
  }
});

// Next Hand / Rematch
dom.btnNextHand.addEventListener('click', async () => {
  if (!isAuthoritative()) return;
  if (state.phase === 'match-end') {
    state.scores = [0, 0];
    state.handNumber = 0;
    state.dealerIndex = 0;
  }
  await startNewHandAuthoritative();
});

// Open Lobby as dismissible overlay while keeping the active game intact
function openLobbyOverlay() {
  showLobbyError('');
  dom.btnCloseLobby.classList.toggle('hidden', state.mode === 'lobby');
  dom.lobbyModal.classList.remove('hidden');
}

function closeLobbyOverlay() {
  if (state.mode === 'lobby') return;
  if (!dom.hostWaiting.classList.contains('hidden')) {
    peer.destroy();
    dom.hostWaiting.classList.add('hidden');
  }
  showLobbyError('');
  dom.lobbyModal.classList.add('hidden');
}

// Fully return to Lobby (e.g. after match end)
function returnToLobby() {
  peer.destroy();
  state.mode = 'lobby';
  state.phase = 'idle';
  state.busy = false;
  clearTableVisuals();
  dom.hostWaiting.classList.add('hidden');
  dom.summaryModal.classList.add('hidden');
  dom.btnLeave.classList.add('hidden');
  dom.btnCloseLobby.classList.add('hidden');
  dom.modePill.textContent = 'Lobby';
  dom.lobbyModal.classList.remove('hidden');
  setStatus('Welcome to Forty-Five');
}

dom.btnLeave.addEventListener('click', openLobbyOverlay);
dom.btnCloseLobby.addEventListener('click', closeLobbyOverlay);
dom.btnBackLobby.addEventListener('click', returnToLobby);

dom.lobbyModal.addEventListener('click', (e) => {
  if (e.target === dom.lobbyModal && state.mode !== 'lobby') {
    closeLobbyOverlay();
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!dom.rulesDrawer.classList.contains('hidden')) {
      dom.rulesDrawer.classList.add('hidden');
    } else if (!dom.lobbyModal.classList.contains('hidden') && state.mode !== 'lobby') {
      closeLobbyOverlay();
    }
  }
});

// Rules Drawer & Mute
dom.btnRules.addEventListener('click', () => {
  dom.rulesDrawer.classList.toggle('hidden');
});
dom.btnCloseRules.addEventListener('click', () => {
  dom.rulesDrawer.classList.add('hidden');
});
dom.btnMute.addEventListener('click', () => {
  const muted = sound.toggleMute();
  dom.muteIcon.textContent = muted ? '🔇' : '🔊';
});

// Check URL for ?join=CODE invite link
(function initFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const joinCode = params.get('join');
  if (joinCode) {
    dom.inputRoomCode.value = joinCode.toUpperCase().slice(0, 6);
    dom.inputRoomCode.focus();
  }
})();
