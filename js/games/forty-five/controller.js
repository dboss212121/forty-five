import {
  TARGET_SCORE,
  SUIT_META,
  createDeck,
  shuffleDeck,
  isTrump,
  isAceOfHearts,
  getLegalPlays,
  determineTrickWinner,
  scoreHand,
  checkRobEligibility,
  sortHand,
  getTrumpHierarchyLabels,
  cardLabel,
} from './rules.js';
import { chooseAiRob, chooseAiCard } from './ai.js';
import { getFortyFiveAdvice } from './assist.js';
import { createCardElement, setCardTrumpState } from '../../core/cards.js';
import { flyCard, getRelativeRect, wait } from '../../core/animator.js';
import { sound } from '../../core/audio.js';

export class FortyFiveController {
  constructor({ ui, network, gameMeta }) {
    this.ui = ui;
    this.network = network;
    this.gameMeta = gameMeta;
    this.destroyed = false;

    this.state = {
      mode: 'solo', // 'solo' | 'host' | 'guest'
      mySeat: 0,
      scoringMode: 'standard',
      roster: [], // [{ seatIndex, name, isBot }]
      scores: [0, 0],
      dealerIndex: 0,
      handNumber: 0,
      phase: 'idle', // 'idle' | 'dealing' | 'robbing' | 'playing' | 'resolving' | 'hand-end' | 'match-end'
      hands: [[], []],
      turnedCard: null,
      turnedFaceDown: false,
      trumpSuit: null,
      robInfo: null,
      selectedRobCardId: null,
      currentTurn: 0,
      trick: [],
      tricksWon: [0, 0],
      busy: false,
    };
  }

  oppSeat() {
    return this.state.mySeat === 0 ? 1 : 0;
  }

  isAuthoritative() {
    return this.state.mode === 'solo' || this.state.mode === 'host';
  }

  isSeatBot(seat) {
    return Boolean(this.state.roster[seat]?.isBot);
  }

  destroy() {
    this.destroyed = true;
    this.ui.clearTable();
    this.ui.hideSummary();
  }

  async startMatch({ mode, mySeat, roster, config, roomCode = null }) {
    this.state.mode = mode;
    this.state.mySeat = mySeat;
    this.state.roster = roster;
    this.state.scoringMode = config.scoringMode || 'standard';
    this.state.scores = [0, 0];
    this.state.handNumber = 0;
    this.state.dealerIndex = 0;
    this.state.tricksWon = [0, 0];

    const scoreTag = this.state.scoringMode === 'standard' ? '5/10' : '5/15/25';
    this.ui.setGameHeader({
      title: this.gameMeta.shortTitle,
      suitIcon: this.gameMeta.suitIcon,
      modeText: mode === 'solo' ? `Solo • ${scoreTag}` : `Table ${roomCode} • ${scoreTag}`,
      arenaMode: 'trick',
      backLabel: this.gameMeta.backLabel,
      rulesHtml: this.gameMeta.rulesHtml,
    });

    this.ui.buildSeats({
      seatCount: 2,
      mySeat,
      names: roster.map((r) => r.name),
      isPoker: false,
    });

    this.ui.dom.trumpPedestal.classList.remove('hidden');
    this.ui.hideSummary();
    this.updateHudAndPlates();

    if (this.isAuthoritative()) {
      await this.startNewHandAuthoritative();
    }
  }

  updateHudAndPlates() {
    const me = this.state.mySeat;
    const opp = this.oppSeat();
    const myName = this.state.roster[me]?.name || 'You';
    const oppName = this.state.roster[opp]?.name || 'Opponent';

    this.ui.setScoreboardHtml(`
      <div class="score-side score-self">
        <span class="score-name">${myName}</span>
        <span class="score-value">${this.state.scores[me]}</span>
      </div>
      <div class="score-divider">
        <span class="score-target">TO ${TARGET_SCORE}</span>
        <span class="score-tricks">Tricks ${this.state.tricksWon[me]} – ${this.state.tricksWon[opp]}</span>
      </div>
      <div class="score-side score-opp">
        <span class="score-value">${this.state.scores[opp]}</span>
        <span class="score-name">${oppName}</span>
      </div>
    `);

    const showDealer = this.state.phase !== 'idle';
    for (let s = 0; s < 2; s++) {
      const isTurn =
        (this.state.phase === 'playing' && this.state.currentTurn === s) ||
        (this.state.phase === 'robbing' && this.state.robInfo?.playerIndex === s);
      const t = this.state.tricksWon[s];
      this.ui.updateSeatPlate({
        seatIndex: s,
        mySeat: me,
        name: this.state.roster[s]?.name || `Seat ${s + 1}`,
        subText: `${t} ${t === 1 ? 'trick' : 'tricks'}`,
        scoreText: `${this.state.scores[s]} pts`,
        isDealer: showDealer && this.state.dealerIndex === s,
        isActiveTurn: isTurn,
      });
    }
  }

  renderTrumpInfo() {
    if (!this.state.trumpSuit) {
      this.ui.dom.trumpBadge.classList.add('hidden');
      this.ui.dom.trumpOrderStrip.classList.add('hidden');
      return;
    }

    const meta = SUIT_META[this.state.trumpSuit];
    this.ui.dom.trumpBadgeLabel.textContent = 'TRUMP';
    this.ui.dom.trumpBadgeSuit.textContent = meta.symbol;
    this.ui.dom.trumpBadgeSuit.classList.toggle('is-red', meta.color === 'red');
    this.ui.dom.trumpBadge.classList.remove('hidden');

    this.ui.renderTrumpOrderStrip({
      heading: 'TRUMP ORDER',
      labels: getTrumpHierarchyLabels(this.state.trumpSuit),
      footnote: '★ A♥ is always 3rd-best trump',
      topHighlightCount: 3,
    });
  }

  renderTurnedTrumpSlot() {
    this.ui.dom.trumpCardSlot.innerHTML = '';
    if (!this.state.turnedCard) return;
    const el = createCardElement(this.state.turnedCard, {
      faceUp: !this.state.turnedFaceDown,
      isTrump: isTrump(this.state.turnedCard, this.state.trumpSuit),
      trumpTitle: isAceOfHearts(this.state.turnedCard)
        ? 'Ace of Hearts — Always 3rd-Best Trump'
        : 'Trump Card',
    });
    this.ui.dom.trumpCardSlot.appendChild(el);
  }

  renderTrickPiles() {
    this.ui.renderTrickPile(0, this.state.mySeat, this.state.tricksWon[0]);
    this.ui.renderTrickPile(1, this.state.mySeat, this.state.tricksWon[1]);
  }

  renderHands() {
    const me = this.state.mySeat;
    const opp = this.oppSeat();

    // Opponent face-down fan
    this.ui.renderOpponentCards(opp, this.state.hands[opp] || [], { faceUp: false });

    // Self interactive fan
    const myCards = this.state.hands[me] || [];
    const leadCard = this.state.trick.length === 1 ? this.state.trick[0].card : null;
    const isMyPlayTurn = this.state.phase === 'playing' && this.state.currentTurn === me && !this.state.busy;
    const isMyRobTurn =
      this.state.phase === 'robbing' && this.state.robInfo?.playerIndex === me && !this.state.busy;

    const legalIds = new Set(
      isMyPlayTurn ? getLegalPlays(myCards, leadCard, this.state.trumpSuit).map((c) => c.id) : []
    );

    const selfHand = this.ui.dom.selfHand;
    selfHand.innerHTML = '';
    selfHand.dataset.cardCount = String(myCards.length);

    myCards.forEach((card, idx) => {
      const cardIsTrump = this.state.trumpSuit ? isTrump(card, this.state.trumpSuit) : false;
      const el = createCardElement(card, {
        faceUp: true,
        isTrump: cardIsTrump,
        trumpTitle: isAceOfHearts(card) ? 'Ace of Hearts — Always 3rd-Best Trump' : 'Trump Card',
      });
      const mid = (myCards.length - 1) / 2;
      const offset = idx - mid;
      el.style.setProperty('--fan-rot', `${offset * 5}deg`);
      el.style.setProperty('--fan-y', `${Math.abs(offset) * 4.5}px`);

      if (isMyPlayTurn) {
        if (legalIds.has(card.id)) {
          el.classList.add('is-playable');
          el.addEventListener('click', () => this.handleSelfCardClick(card, el));
        } else {
          el.classList.add('is-unplayable');
        }
      } else if (isMyRobTurn) {
        const isHeldTrumpAce =
          this.state.robInfo.reason === 'holds-ace' &&
          card.suit === this.state.trumpSuit &&
          card.rank === 'A';
        if (!isHeldTrumpAce) {
          el.classList.add('is-playable');
          if (this.state.selectedRobCardId === card.id) {
            el.classList.add('is-selected-rob');
          }
          el.addEventListener('click', () => {
            this.state.selectedRobCardId = this.state.selectedRobCardId === card.id ? null : card.id;
            this.renderHands();
            this.updateRobBar();
          });
        } else {
          el.classList.add('is-unplayable');
        }
      }

      selfHand.appendChild(el);
    });
    this.refreshAssist();
  }

  renderTrickSlots(winnerSeat = null) {
    for (let s = 0; s < 2; s++) {
      const slot = this.ui.getTrickSlotEl(s);
      slot.innerHTML = '';
      slot.classList.remove('is-winner');
    }

    for (const play of this.state.trick) {
      const slot = this.ui.getTrickSlotEl(play.playerIndex);
      const cardEl = createCardElement(play.card, {
        faceUp: true,
        isTrump: isTrump(play.card, this.state.trumpSuit),
      });
      slot.appendChild(cardEl);
      if (winnerSeat !== null && play.playerIndex === winnerSeat) {
        slot.classList.add('is-winner');
      }
    }
  }

  updateRobBar() {
    const isMyRob = this.state.phase === 'robbing' && this.state.robInfo?.playerIndex === this.state.mySeat;
    if (!isMyRob) {
      this.ui.clearActionBar();
      return;
    }

    const trumpLbl = cardLabel(this.state.turnedCard);
    const wrap = document.createElement('div');
    wrap.className = 'rob-bar';

    const promptText =
      this.state.robInfo.reason === 'turned-ace'
        ? `Ace turned (${trumpLbl})! Select a card to discard & claim it.`
        : `You hold the Ace of ${SUIT_META[this.state.trumpSuit].name}! Select a card to rob ${trumpLbl}.`;
    const confirmLabel =
      this.state.robInfo.reason === 'turned-ace' ? `Claim ${trumpLbl}` : `Rob ${trumpLbl}`;
    const declineLabel = this.state.robInfo.reason === 'turned-ace' ? 'Keep Hand' : 'Turn Down';

    wrap.innerHTML = `
      <span class="rob-prompt">${promptText}</span>
      <div class="rob-actions">
        <button class="btn btn-gold btn-sm" id="ff-confirm-rob" data-assist-action="rob" type="button" ${this.state.selectedRobCardId ? '' : 'disabled'}>${confirmLabel}</button>
        <button class="btn btn-ghost btn-sm" id="ff-decline-rob" data-assist-action="decline" type="button">${declineLabel}</button>
      </div>
    `;

    wrap.querySelector('#ff-confirm-rob').addEventListener('click', () => this.submitRobDecision('rob'));
    wrap.querySelector('#ff-decline-rob').addEventListener('click', () => this.submitRobDecision('decline'));
    this.ui.setActionBar(wrap);
  }

  refreshAssist() {
    if (this.destroyed || !this.ui.assistEnabled) {
      this.ui.clearAssist();
      return;
    }
    const me = this.state.mySeat;
    const isMyTurn =
      !this.state.busy &&
      ((this.state.phase === 'playing' && this.state.currentTurn === me) ||
        (this.state.phase === 'robbing' && this.state.robInfo?.playerIndex === me));

    if (!isMyTurn) {
      this.ui.clearAssist();
      return;
    }

    const leadCard = this.state.trick.length === 1 ? this.state.trick[0].card : null;
    const advice = getFortyFiveAdvice({
      phase: this.state.phase,
      hand: this.state.hands[me],
      leadCard,
      trumpSuit: this.state.trumpSuit,
      turnedCard: this.state.turnedCard,
      robInfo: this.state.robInfo,
      isMyTurn,
    });
    this.ui.renderAssist(advice);
  }

  async submitRobDecision(action) {
    if (this.state.busy) return;
    if (action === 'rob' && !this.state.selectedRobCardId) return;
    const decision =
      action === 'rob'
        ? { action: 'rob', discardId: this.state.selectedRobCardId }
        : { action: 'decline' };
    this.state.selectedRobCardId = null;

    if (this.isAuthoritative()) {
      await this.resolveRobAuthoritative(this.state.mySeat, decision);
    } else {
      this.state.busy = true;
      this.ui.clearActionBar();
      this.network.sendToHost({ type: 'ff-rob', decision });
    }
  }

  async startNewHandAuthoritative() {
    if (this.destroyed) return;
    this.state.handNumber += 1;
    if (this.state.handNumber > 1) {
      this.state.dealerIndex = this.state.dealerIndex === 0 ? 1 : 0;
    }

    const deck = shuffleDeck(createDeck());
    const nonDealer = this.state.dealerIndex === 0 ? 1 : 0;

    const dealt = [[], []];
    let cursor = 0;
    for (let i = 0; i < 3; i++) dealt[nonDealer].push(deck[cursor++]);
    for (let i = 0; i < 3; i++) dealt[this.state.dealerIndex].push(deck[cursor++]);
    for (let i = 0; i < 2; i++) dealt[nonDealer].push(deck[cursor++]);
    for (let i = 0; i < 2; i++) dealt[this.state.dealerIndex].push(deck[cursor++]);

    const turnedCard = deck[cursor++];
    const trumpSuit = turnedCard.suit;

    dealt[0] = sortHand(dealt[0], trumpSuit);
    dealt[1] = sortHand(dealt[1], trumpSuit);
    const robInfo = checkRobEligibility(dealt, turnedCard, this.state.dealerIndex);

    if (this.state.mode === 'host') {
      this.network.sendToSeat(1, {
        type: 'ff-deal',
        handNumber: this.state.handNumber,
        dealerIndex: this.state.dealerIndex,
        yourHand: dealt[1],
        oppCount: dealt[0].length,
        turnedCard,
        robInfo,
        scores: this.state.scores,
      });
    }

    await this.runDealSequence({ hands: dealt, turnedCard, robInfo });
  }

  async runDealSequence({ hands, turnedCard, robInfo }) {
    if (this.destroyed) return;
    this.state.busy = true;
    this.state.phase = 'dealing';
    this.state.hands = [[], []];
    this.state.turnedCard = null;
    this.state.turnedFaceDown = false;
    this.state.trumpSuit = null;
    this.state.robInfo = null;
    this.state.selectedRobCardId = null;
    this.state.trick = [];
    this.state.tricksWon = [0, 0];

    this.ui.hideSummary();
    this.ui.clearTable();
    this.updateHudAndPlates();
    this.ui.setStatus(`Dealing Hand #${this.state.handNumber}…`);

    const deckRect = getRelativeRect(this.ui.dom.deckStack, this.ui.dom.fxLayer);
    const nonDealer = this.state.dealerIndex === 0 ? 1 : 0;
    const packets = [
      { seat: nonDealer, count: 3 },
      { seat: this.state.dealerIndex, count: 3 },
      { seat: nonDealer, count: 2 },
      { seat: this.state.dealerIndex, count: 2 },
    ];

    const spreadStep = Math.min(32, deckRect.width * 0.42);
    const dealtCounts = [0, 0];

    for (const pkt of packets) {
      for (let i = 0; i < pkt.count; i++) {
        if (this.destroyed) return;
        const seat = pkt.seat;
        const isMe = seat === this.state.mySeat;
        const card = hands[seat][dealtCounts[seat]++];
        const targetRect = this.ui.getSeatTargetRect(seat, this.state.mySeat);

        sound.playDeal();
        flyCard({
          fxLayer: this.ui.dom.fxLayer,
          card: isMe ? card : null,
          fromRect: deckRect,
          toRect: {
            ...targetRect,
            cx: targetRect.cx + (dealtCounts[seat] - 3) * spreadStep,
          },
          startFaceUp: false,
          endFaceUp: isMe,
          duration: 280,
          arcLift: isMe ? 18 : 12,
          cardWidth: deckRect.width,
          cardHeight: deckRect.height,
          keepScale: true,
        });

        await wait(80);
        if (this.destroyed) return;
        this.state.hands[seat].push(card);
        this.renderHands();
      }
      await wait(80);
    }

    await wait(220);
    if (this.destroyed) return;

    const trumpSlotRect = getRelativeRect(this.ui.dom.trumpCardSlot, this.ui.dom.fxLayer);
    sound.playFlip();
    await flyCard({
      fxLayer: this.ui.dom.fxLayer,
      card: turnedCard,
      fromRect: deckRect,
      toRect: trumpSlotRect,
      startFaceUp: false,
      endFaceUp: true,
      duration: 440,
      arcLift: 26,
      isTrump: true,
      cardWidth: deckRect.width,
      cardHeight: deckRect.height,
      keepScale: true,
    });
    if (this.destroyed) return;

    this.state.turnedCard = turnedCard;
    this.state.trumpSuit = turnedCard.suit;
    this.state.hands[this.state.mySeat] = sortHand(this.state.hands[this.state.mySeat], this.state.trumpSuit);

    this.renderTurnedTrumpSlot();
    this.renderTrumpInfo();
    this.renderHands();

    this.ui.dom.selfHand.querySelectorAll('.card-3d').forEach((el, idx) => {
      const card = this.state.hands[this.state.mySeat][idx];
      if (card) {
        setCardTrumpState(el, {
          isTrump: isTrump(card, this.state.trumpSuit),
          trumpTitle: isAceOfHearts(card) ? 'Ace of Hearts — Always 3rd-Best Trump' : 'Trump Card',
        });
      }
    });

    await wait(220);
    if (this.destroyed) return;
    this.state.busy = false;

    if (robInfo) {
      this.state.phase = 'robbing';
      this.state.robInfo = robInfo;
      this.updateHudAndPlates();
      this.updateRobBar();
      this.renderHands();

      if (robInfo.playerIndex === this.state.mySeat) {
        this.ui.setStatus(`Trump is ${SUIT_META[this.state.trumpSuit].name} — Rob or Turn Down?`);
      } else {
        const name = this.state.roster[robInfo.playerIndex]?.name || 'Opponent';
        this.ui.setStatus(`${name} may rob the trump…`);
        if (this.isAuthoritative() && this.isSeatBot(robInfo.playerIndex)) {
          await wait(780);
          if (this.destroyed) return;
          const decision = chooseAiRob(
            this.state.hands[robInfo.playerIndex],
            this.state.turnedCard,
            this.state.trumpSuit
          );
          await this.resolveRobAuthoritative(robInfo.playerIndex, decision);
        }
      }
    } else {
      this.beginPlayingPhase();
    }
  }

  beginPlayingPhase() {
    if (this.destroyed) return;
    this.state.phase = 'playing';
    this.state.robInfo = null;
    this.state.selectedRobCardId = null;
    this.state.currentTurn = this.state.dealerIndex === 0 ? 1 : 0;
    this.ui.clearActionBar();
    this.updateHudAndPlates();
    this.renderHands();

    const meta = SUIT_META[this.state.trumpSuit];
    if (this.state.currentTurn === this.state.mySeat) {
      this.ui.setStatus(`Trump is ${meta.name} ${meta.symbol} — Your lead!`);
    } else {
      const name = this.state.roster[this.state.currentTurn]?.name || 'Opponent';
      this.ui.setStatus(`Trump is ${meta.name} ${meta.symbol} — ${name}'s lead`);
      if (this.isAuthoritative() && this.isSeatBot(this.state.currentTurn)) {
        this.scheduleAiPlay();
      }
    }
  }

  async resolveRobAuthoritative(playerIndex, decision) {
    if (
      this.destroyed ||
      this.state.phase !== 'robbing' ||
      !this.state.robInfo ||
      this.state.robInfo.playerIndex !== playerIndex
    ) {
      return;
    }

    let newHandForGuest = null;
    if (decision.action === 'rob') {
      const hand = this.state.hands[playerIndex];
      const idx = hand.findIndex((c) => c.id === decision.discardId);
      if (idx === -1) return;
      hand.splice(idx, 1);
      hand.push(this.state.turnedCard);
      this.state.hands[playerIndex] = sortHand(hand, this.state.trumpSuit);
      if (playerIndex === 1) newHandForGuest = this.state.hands[1];
    }

    if (this.state.mode === 'host') {
      this.network.sendToSeat(1, {
        type: 'ff-rob-result',
        playerIndex,
        action: decision.action,
        yourHand: newHandForGuest,
      });
    }

    await this.animateRobOutcome(playerIndex, decision.action);
    this.beginPlayingPhase();
  }

  async animateRobOutcome(playerIndex, action) {
    if (this.destroyed) return;
    this.state.busy = true;
    this.ui.clearActionBar();

    const isMe = playerIndex === this.state.mySeat;
    const trumpRect = getRelativeRect(this.ui.dom.trumpCardSlot, this.ui.dom.fxLayer);
    const deckRect = getRelativeRect(this.ui.dom.deckStack, this.ui.dom.fxLayer);
    const handRect = this.ui.getSeatTargetRect(playerIndex, this.state.mySeat);
    const pName = this.state.roster[playerIndex]?.name || 'Player';

    if (action === 'rob') {
      sound.playRob();
      this.ui.setStatus(`${pName} robbed ${cardLabel(this.state.turnedCard)}!`);
      if (!isMe) this.ui.showSeatBubble(playerIndex, 'Robbed Trump!', 'gold');

      const takenCard = this.state.turnedCard;
      this.state.turnedCard = null;
      this.renderTurnedTrumpSlot();

      await Promise.all([
        flyCard({
          fxLayer: this.ui.dom.fxLayer,
          card: null,
          fromRect: handRect,
          toRect: deckRect,
          startFaceUp: false,
          endFaceUp: false,
          duration: 390,
          arcLift: 20,
          cardWidth: deckRect.width,
          cardHeight: deckRect.height,
          keepScale: true,
        }),
        flyCard({
          fxLayer: this.ui.dom.fxLayer,
          card: takenCard,
          fromRect: trumpRect,
          toRect: handRect,
          startFaceUp: true,
          endFaceUp: isMe,
          duration: 430,
          arcLift: 26,
          isTrump: true,
          cardWidth: trumpRect.width,
          cardHeight: trumpRect.height,
          keepScale: true,
        }),
      ]);
    } else {
      sound.playFlip();
      this.ui.setStatus(`${pName} turned down the trump.`);
      if (!isMe) this.ui.showSeatBubble(playerIndex, 'Turned Down', 'neutral');
      this.state.turnedFaceDown = true;
      const cardEl = this.ui.dom.trumpCardSlot.querySelector('.card-3d');
      if (cardEl) cardEl.classList.add('is-facedown');
      await wait(480);
    }

    if (this.destroyed) return;
    this.renderHands();
    await wait(200);
    this.state.busy = false;
  }

  async handleSelfCardClick(card, cardEl) {
    if (this.state.busy || this.state.phase !== 'playing' || this.state.currentTurn !== this.state.mySeat) {
      return;
    }
    const fromRect = getRelativeRect(cardEl, this.ui.dom.fxLayer);
    if (this.isAuthoritative()) {
      await this.executeCardPlayAuthoritative(this.state.mySeat, card.id, fromRect);
    } else {
      this.state.busy = true;
      this.network.sendToHost({ type: 'ff-play', cardId: card.id });
    }
  }

  async executeCardPlayAuthoritative(playerIndex, cardId, customFromRect = null) {
    if (this.destroyed || this.state.phase !== 'playing' || this.state.currentTurn !== playerIndex) return;

    const hand = this.state.hands[playerIndex];
    const idx = hand.findIndex((c) => c.id === cardId);
    if (idx === -1) return;

    const card = hand[idx];
    const leadCard = this.state.trick.length === 1 ? this.state.trick[0].card : null;
    const legal = getLegalPlays(hand, leadCard, this.state.trumpSuit);
    if (!legal.some((c) => c.id === card.id)) return;

    hand.splice(idx, 1);

    if (this.state.mode === 'host') {
      this.network.sendToSeat(1, { type: 'ff-played', playerIndex, card });
    }

    await this.animateCardPlayed(playerIndex, card, customFromRect);
    if (this.destroyed) return;

    if (this.state.trick.length === 2) {
      await this.resolveTrickAuthoritative();
    } else {
      this.state.currentTurn = playerIndex === 0 ? 1 : 0;
      this.updateHudAndPlates();
      this.renderHands();

      if (this.state.currentTurn === this.state.mySeat) {
        this.ui.setStatus(`Your turn to follow ${cardLabel(card)}`);
      } else {
        const nextName = this.state.roster[this.state.currentTurn]?.name || 'Opponent';
        this.ui.setStatus(`Waiting for ${nextName}…`);
        if (this.isAuthoritative() && this.isSeatBot(this.state.currentTurn)) {
          this.scheduleAiPlay();
        }
      }
    }
  }

  async animateCardPlayed(playerIndex, card, customFromRect = null) {
    this.state.busy = true;
    const isMe = playerIndex === this.state.mySeat;

    let fromRect = customFromRect;
    if (!fromRect) {
      if (isMe) {
        const el = this.ui.dom.selfHand.querySelector(`[data-card-id="${card.id}"]`);
        fromRect = getRelativeRect(el || this.ui.dom.selfHand, this.ui.dom.fxLayer);
      } else {
        fromRect = this.ui.getSeatTargetRect(playerIndex, this.state.mySeat);
      }
    }

    const slot = this.ui.getTrickSlotEl(playerIndex);
    const toRect = getRelativeRect(slot, this.ui.dom.fxLayer);

    this.renderHands();
    sound.playCard();

    await flyCard({
      fxLayer: this.ui.dom.fxLayer,
      card,
      fromRect,
      toRect,
      startFaceUp: isMe,
      endFaceUp: true,
      duration: 360,
      startRot: isMe ? -3 : 6,
      endRot: isMe ? 4 : -5,
      arcLift: 24,
      isTrump: isTrump(card, this.state.trumpSuit),
      cardWidth: toRect.width,
      cardHeight: toRect.height,
    });

    if (this.destroyed) return;
    this.state.trick.push({ playerIndex, card });
    this.renderTrickSlots();
    this.state.busy = false;
  }

  async resolveTrickAuthoritative() {
    this.state.phase = 'resolving';
    this.state.busy = true;
    const winnerSeat = determineTrickWinner(this.state.trick, this.state.trumpSuit);
    this.state.tricksWon[winnerSeat] += 1;

    const isHandOver = this.state.tricksWon[0] + this.state.tricksWon[1] === 5;
    let handResult = null;
    let matchWinner = null;

    if (isHandOver) {
      handResult = scoreHand(this.state.tricksWon, this.state.scoringMode);
      this.state.scores[handResult.winnerIndex] += handResult.points;
      if (this.state.scores[handResult.winnerIndex] >= TARGET_SCORE) {
        matchWinner = handResult.winnerIndex;
      }
    }

    if (this.state.mode === 'host') {
      this.network.sendToSeat(1, {
        type: 'ff-trick-resolved',
        winnerSeat,
        tricksWon: this.state.tricksWon,
        handResult,
        scores: this.state.scores,
        matchWinner,
      });
    }

    await this.animateTrickSweep(winnerSeat);
    if (this.destroyed) return;

    if (isHandOver) {
      this.showHandSummary(handResult, matchWinner);
    } else {
      this.state.phase = 'playing';
      this.state.currentTurn = winnerSeat;
      this.state.busy = false;
      this.updateHudAndPlates();
      this.renderHands();

      if (winnerSeat === this.state.mySeat) {
        this.ui.setStatus('You lead the next trick!');
      } else {
        const wName = this.state.roster[winnerSeat]?.name || 'Opponent';
        this.ui.setStatus(`${wName} leads next…`);
        if (this.isAuthoritative() && this.isSeatBot(winnerSeat)) {
          this.scheduleAiPlay();
        }
      }
    }
  }

  async animateTrickSweep(winnerSeat) {
    this.state.busy = true;
    this.renderTrickSlots(winnerSeat);
    sound.playWinTrick(winnerSeat === this.state.mySeat);

    const wName = this.state.roster[winnerSeat]?.name || 'Opponent';
    this.ui.setStatus(winnerSeat === this.state.mySeat ? 'You won the trick!' : `${wName} won the trick`);

    await wait(780);
    if (this.destroyed) return;

    const toRect = this.ui.getSeatPileRect(winnerSeat, this.state.mySeat);
    const trickCopy = this.state.trick.slice();
    const slotRects = new Map(
      trickCopy.map((p) => [
        p.playerIndex,
        getRelativeRect(this.ui.getTrickSlotEl(p.playerIndex), this.ui.dom.fxLayer),
      ])
    );

    this.state.trick = [];
    this.renderTrickSlots();

    sound.playSweep();
    await Promise.all(
      trickCopy.map((play) => {
        const fRect = slotRects.get(play.playerIndex);
        return flyCard({
          fxLayer: this.ui.dom.fxLayer,
          card: play.card,
          fromRect: fRect,
          toRect,
          startFaceUp: true,
          endFaceUp: false,
          duration: 380,
          arcLift: 14,
          cardWidth: fRect.width * 0.8,
          cardHeight: fRect.height * 0.8,
        });
      })
    );

    if (this.destroyed) return;
    this.renderTrickPiles();
    this.updateHudAndPlates();
  }

  showHandSummary(handResult, matchWinner) {
    this.state.phase = matchWinner !== null ? 'match-end' : 'hand-end';
    this.state.busy = false;
    this.updateHudAndPlates();

    const me = this.state.mySeat;
    const winnerName = this.state.roster[handResult.winnerIndex]?.name || 'Winner';
    if (matchWinner !== null) sound.playVictory();

    const rows = [0, 1].map((s) => ({
      name: this.state.roster[s]?.name || `Seat ${s + 1}`,
      isSelf: s === me,
      badge: `${this.state.tricksWon[s]} tricks`,
      deltaText: s === handResult.winnerIndex ? `+${handResult.points}` : '',
      deltaTone: 'pos',
      totalText: `${this.state.scores[s]} / ${TARGET_SCORE}`,
    }));

    this.ui.showSummary({
      kicker: matchWinner !== null ? 'GAME TO 45 COMPLETE' : `HAND #${this.state.handNumber} COMPLETE`,
      title:
        matchWinner !== null
          ? matchWinner === me
            ? 'Victory! You Reached 45'
            : `${this.state.roster[matchWinner]?.name} Wins!`
          : handResult.winnerIndex === me
          ? 'You Won the Hand'
          : `${winnerName} Won the Hand`,
      desc: `${handResult.winTricks} tricks taken • +${handResult.points} points`,
      rows,
      canAdvance: this.isAuthoritative(),
      nextLabel: matchWinner !== null ? 'Play Rematch' : 'Deal Next Hand',
      showBackLobby: matchWinner !== null,
      waitText:
        matchWinner !== null
          ? 'Waiting for host to start a rematch…'
          : 'Waiting for host to deal the next hand…',
      onNext: async () => {
        if (this.state.phase === 'match-end') {
          this.state.scores = [0, 0];
          this.state.handNumber = 0;
          this.state.dealerIndex = 0;
        }
        await this.startNewHandAuthoritative();
      },
    });
  }

  scheduleAiPlay() {
    setTimeout(async () => {
      if (this.destroyed || this.state.phase !== 'playing') return;
      const seat = this.state.currentTurn;
      if (!this.isSeatBot(seat)) return;
      const leadCard = this.state.trick.length === 1 ? this.state.trick[0].card : null;
      const card = chooseAiCard(this.state.hands[seat], leadCard, this.state.trumpSuit);
      if (card) {
        await this.executeCardPlayAuthoritative(seat, card.id);
      }
    }, 640);
  }

  async handleHostMessage(fromSeat, msg) {
    if (this.destroyed || !msg?.type) return;
    if (msg.type === 'ff-rob') {
      await this.resolveRobAuthoritative(fromSeat, msg.decision);
    } else if (msg.type === 'ff-play') {
      await this.executeCardPlayAuthoritative(fromSeat, msg.cardId);
    } else if (msg.type === '__reconnected') {
      this.network.sendToSeat(fromSeat, {
        type: 'ff-sync',
        state: {
          handNumber: this.state.handNumber,
          dealerIndex: this.state.dealerIndex,
          scores: this.state.scores,
          phase: this.state.phase,
          yourHand: this.state.hands[fromSeat],
          oppCount: this.state.hands[fromSeat === 0 ? 1 : 0].length,
          turnedCard: this.state.turnedCard,
          turnedFaceDown: this.state.turnedFaceDown,
          trumpSuit: this.state.trumpSuit,
          robInfo: this.state.robInfo,
          currentTurn: this.state.currentTurn,
          trick: this.state.trick,
          tricksWon: this.state.tricksWon,
        },
      });
    }
  }

  async handleGuestMessage(msg) {
    if (this.destroyed || !msg?.type) return;
    if (msg.type === 'ff-deal') {
      this.state.handNumber = msg.handNumber;
      this.state.dealerIndex = msg.dealerIndex;
      this.state.scores = msg.scores;
      const placeholderOpp = Array.from({ length: msg.oppCount }, () => null);
      await this.runDealSequence({
        hands: [placeholderOpp, msg.yourHand],
        turnedCard: msg.turnedCard,
        robInfo: msg.robInfo,
      });
    } else if (msg.type === 'ff-rob-result') {
      if (msg.yourHand) this.state.hands[this.state.mySeat] = msg.yourHand;
      await this.animateRobOutcome(msg.playerIndex, msg.action);
      this.beginPlayingPhase();
    } else if (msg.type === 'ff-played') {
      if (msg.playerIndex === this.state.mySeat) {
        const idx = this.state.hands[this.state.mySeat].findIndex((c) => c.id === msg.card.id);
        if (idx !== -1) this.state.hands[this.state.mySeat].splice(idx, 1);
      } else {
        this.state.hands[msg.playerIndex].pop();
      }
      await this.animateCardPlayed(msg.playerIndex, msg.card);
      if (this.state.trick.length === 1) {
        this.state.currentTurn = msg.playerIndex === 0 ? 1 : 0;
        this.updateHudAndPlates();
        this.renderHands();
        this.ui.setStatus(
          this.state.currentTurn === this.state.mySeat
            ? `Your turn to follow ${cardLabel(msg.card)}`
            : `Waiting for ${this.state.roster[this.state.currentTurn]?.name}…`
        );
      }
    } else if (msg.type === 'ff-trick-resolved') {
      this.state.tricksWon = msg.tricksWon;
      this.state.scores = msg.scores;
      await this.animateTrickSweep(msg.winnerSeat);
      if (msg.handResult) {
        this.showHandSummary(msg.handResult, msg.matchWinner);
      } else {
        this.state.phase = 'playing';
        this.state.currentTurn = msg.winnerSeat;
        this.state.busy = false;
        this.updateHudAndPlates();
        this.renderHands();
        this.ui.setStatus(
          msg.winnerSeat === this.state.mySeat
            ? 'You lead the next trick!'
            : `${this.state.roster[msg.winnerSeat]?.name} leads next…`
        );
      }
    } else if (msg.type === 'ff-sync') {
      const s = msg.state;
      this.state.handNumber = s.handNumber;
      this.state.dealerIndex = s.dealerIndex;
      this.state.scores = s.scores;
      this.state.phase = s.phase;
      this.state.hands = [Array.from({ length: s.oppCount }, () => null), s.yourHand];
      this.state.turnedCard = s.turnedCard;
      this.state.turnedFaceDown = s.turnedFaceDown;
      this.state.trumpSuit = s.trumpSuit;
      this.state.robInfo = s.robInfo;
      this.state.currentTurn = s.currentTurn;
      this.state.trick = s.trick;
      this.state.tricksWon = s.tricksWon;
      this.state.busy = false;
      this.renderTurnedTrumpSlot();
      this.renderTrumpInfo();
      this.renderTrickSlots();
      this.renderTrickPiles();
      this.renderHands();
      this.updateHudAndPlates();
      this.updateRobBar();
    }
  }
}
