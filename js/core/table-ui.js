/**
 * Shared Multi-Seat Table Renderer & UI Helper (`TableUI`).
 * Handles:
 *  - Opponent ring layout (1 to 7 opponents rotated so `mySeat` is always at bottom)
 *  - Dynamic HUD scoreboard & active turn rings
 *  - Shared trick arena (2–5 seats) & poker community board
 *  - Flexible action bar (Robbing, Picking, Burying, Calling Ace, Poker Betting Dock)
 *  - Hand/Match multi-player summary modal
 */

import { createCardElement } from './cards.js';
import { getRelativeRect } from './animator.js';

export class TableUI {
  constructor() {
    this.dom = {
      // Screens
      homeScreen: document.getElementById('home-screen'),
      topHud: document.getElementById('top-hud'),
      tableStage: document.getElementById('table-stage'),
      tableFelt: document.getElementById('table-felt'),
      feltTrumpEmboss: document.getElementById('felt-trump-emboss'),
      feltEmbossSuit: document.getElementById('felt-emboss-suit'),

      // HUD
      brandSuit: document.getElementById('hud-brand-suit'),
      brandTitle: document.getElementById('hud-brand-title'),
      modePill: document.getElementById('mode-pill'),
      scoreboard: document.getElementById('scoreboard'),
      btnRules: document.getElementById('btn-rules'),
      btnMute: document.getElementById('btn-mute'),
      muteIcon: document.getElementById('mute-icon'),
      btnLobby: document.getElementById('btn-leave'),

      // Opponents ring
      opponentsRing: document.getElementById('opponents-ring'),

      // Center Trick Arena
      trickCenter: document.getElementById('trick-center'),
      deckStack: document.getElementById('deck-stack'),
      deckEmblem: document.getElementById('deck-emblem'),
      trumpPedestal: document.getElementById('trump-pedestal'),
      trumpCardSlot: document.getElementById('trump-card-slot'),
      trumpBadge: document.getElementById('trump-badge'),
      trumpBadgeLabel: document.getElementById('trump-badge-label'),
      trumpBadgeSuit: document.getElementById('trump-badge-suit'),
      trickArena: document.getElementById('trick-arena'),
      trumpOrderStrip: document.getElementById('trump-order-strip'),
      stripHeading: document.getElementById('strip-heading'),
      stripRanks: document.getElementById('strip-ranks'),
      stripFootnote: document.getElementById('strip-footnote'),

      // Center Poker Arena
      pokerCenter: document.getElementById('poker-center'),
      pokerStreetPill: document.getElementById('poker-street-pill'),
      pokerPotPill: document.getElementById('poker-pot-pill'),
      pokerSidePots: document.getElementById('poker-side-pots'),
      communityBoard: document.getElementById('community-board'),

      // Banner & Contextual Action Bar
      tableStatus: document.getElementById('table-status'),
      actionBar: document.getElementById('action-bar'),

      // Self Seat (Bottom)
      selfHelperPill: document.getElementById('self-helper-pill'),
      selfTrickPile: document.getElementById('self-trick-pile'),
      selfHand: document.getElementById('self-hand'),
      selfPlate: document.getElementById('self-plate'),
      selfAvatar: document.getElementById('self-avatar'),
      selfName: document.getElementById('self-name'),
      selfDealerChip: document.getElementById('self-dealer-chip'),
      selfRoleBadge: document.getElementById('self-role-badge'),
      selfSub: document.getElementById('self-sub'),
      selfScoreBadge: document.getElementById('self-score-badge'),

      // FX Layer
      fxLayer: document.getElementById('fx-layer'),

      // Summary Modal
      summaryModal: document.getElementById('summary-modal'),
      summaryKicker: document.getElementById('summary-kicker'),
      summaryTitle: document.getElementById('summary-title'),
      summaryDesc: document.getElementById('summary-desc'),
      summaryExtra: document.getElementById('summary-extra'),
      summaryStandings: document.getElementById('summary-standings'),
      btnNextHand: document.getElementById('btn-next-hand'),
      btnBackLobby: document.getElementById('btn-back-lobby'),
      summaryWait: document.getElementById('summary-wait'),

      // Assisted Play Coach
      btnAssist: document.getElementById('btn-assist'),
      assistPanel: document.getElementById('assist-panel'),
      assistHeader: document.getElementById('assist-header'),
      assistBadge: document.getElementById('assist-badge'),
      assistHeadline: document.getElementById('assist-headline'),
      assistBody: document.getElementById('assist-body'),
      assistReason: document.getElementById('assist-reason'),
      assistOdds: document.getElementById('assist-odds'),
      assistThreats: document.getElementById('assist-threats'),
      btnAssistCollapse: document.getElementById('btn-assist-collapse'),

      // Score Sheet Popover
      scoreHistoryPopover: document.getElementById('score-history-popover'),
      scoreHistoryTitle: document.getElementById('score-history-title'),
      scoreHistoryBody: document.getElementById('score-history-body'),
      btnCloseScoreHistory: document.getElementById('btn-close-score-history'),
      summaryHistoryWrap: document.getElementById('summary-history-wrap'),

      // Rules Drawer
      rulesDrawer: document.getElementById('rules-drawer'),
      rulesTitle: document.getElementById('rules-title'),
      rulesBody: document.getElementById('rules-body'),
    };

    // Map seatIndex -> DOM references for opponent pods
    this.oppElements = new Map();
    this.trickSlotElements = new Map();
    this._bubbleTimers = new Map();

    // Per-round Score Sheet state
    this.scoreHistory = [];
    this.scoreHistoryColumns = [];
    this.allowScoreHistoryInHand = true;
    this.scoreHistoryOpen = false;

    if (this.dom.scoreboard) {
      this.dom.scoreboard.addEventListener('click', () => {
        if (!this.allowScoreHistoryInHand) return;
        this.toggleScoreHistory();
      });
    }
    if (this.dom.btnCloseScoreHistory) {
      this.dom.btnCloseScoreHistory.addEventListener('click', () => this.toggleScoreHistory(false));
    }

    // Assisted Play state (persisted in localStorage)
    this.assistEnabled = this._loadAssistPref();
    this.assistCollapsed = false;
    this._syncAssistToggleUi();

    if (this.dom.assistHeader) {
      this.dom.assistHeader.addEventListener('click', () => {
        this.assistCollapsed = !this.assistCollapsed;
        this.dom.assistPanel.classList.toggle('is-collapsed', this.assistCollapsed);
        this.dom.btnAssistCollapse.textContent = this.assistCollapsed ? '▸' : '▾';
      });
    }

    // Dynamic Viewport-Aware Hand Auto-Fit (prevents card clipping on mobile)
    this._fitHandRaf = null;
    const scheduleFit = () => {
      if (this._fitHandRaf) return;
      this._fitHandRaf = requestAnimationFrame(() => {
        this._fitHandRaf = null;
        this.fitSelfHand();
      });
    };

    if (this.dom.selfHand && typeof MutationObserver !== 'undefined') {
      this._handObserver = new MutationObserver(() => this.fitSelfHand());
      this._handObserver.observe(this.dom.selfHand, { childList: true });
    }
    if (this.dom.tableFelt && typeof ResizeObserver !== 'undefined') {
      this._feltResizeObserver = new ResizeObserver(scheduleFit);
      this._feltResizeObserver.observe(this.dom.tableFelt);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', scheduleFit, { passive: true });
      window.addEventListener('orientationchange', scheduleFit, { passive: true });
    }
  }

  /**
   * Dynamically scales card width, overlap, and fan angle in #self-hand so that
   * 100% of cards (including the leftmost card's top-left rank & suit) stay comfortably
   * inside the table felt with a safe horizontal buffer on every phone & desktop width.
   */
  fitSelfHand() {
    const hand = this.dom.selfHand;
    if (!hand) return;
    const count = hand.querySelectorAll(':scope > .card-3d').length;
    if (count === 0) {
      hand.style.removeProperty('--hand-card-w');
      hand.style.removeProperty('--hand-overlap');
      hand.style.removeProperty('--hand-fan-scale');
      delete hand.dataset.handCompact;
      return;
    }

    const vw = window.innerWidth || 390;
    const isMobile = vw <= 680;
    const feltRect = this.dom.tableFelt?.getBoundingClientRect();
    const rawAvail = feltRect && feltRect.width > 120 ? feltRect.width : vw;

    // Generous horizontal buffer so outer card corners & tilt NEVER touch or clip off screen
    const sideBuffer = isMobile ? 28 : 56;
    const maxHandWidth = Math.max(220, rawAvail - sideBuffer);

    // Base card width matching CSS breakpoints (deterministic across browsers)
    const baseW =
      vw <= 375
        ? Math.min(66, Math.max(56, vw * 0.168))
        : vw <= 680
          ? Math.min(80, Math.max(64, vw * 0.182))
          : Math.min(112, Math.max(78, vw * 0.086));

    // Flatten outer fan rotation on dense mobile hands so leftmost corner stays upright & inside buffer
    const fanScale = isMobile ? (count >= 8 ? 0.38 : count >= 6 ? 0.58 : 0.85) : 1;
    const tiltPad = count > 1 ? Math.round(12 * fanScale) : 0;
    const usableWidth = Math.max(200, maxHandWidth - tiltPad);

    // Preferred comfortable overlap ratio when plenty of room exists
    const defaultOverlapRatio =
      count <= 5 ? 0.16 : count === 6 ? 0.24 : count === 7 ? 0.30 : 0.36;

    // Minimum visible strip per card so top-left rank & suit are ALWAYS 100% readable
    const minVisibleRatio = count >= 10 ? 0.40 : 0.48;

    let cardW = baseW;
    let step = cardW * (1 - defaultOverlapRatio);
    const neededAtDefault = cardW + (count - 1) * step;

    if (neededAtDefault > usableWidth && count > 1) {
      const stepNeeded = (usableWidth - cardW) / (count - 1);
      const minStepAtBase = Math.max(cardW * minVisibleRatio, isMobile ? 26 : 32);

      if (stepNeeded >= minStepAtBase) {
        // Fits at full card size by tightening overlap while keeping >48% of each card visible
        step = stepNeeded;
      } else {
        // Gently zoom out card width so every card still gets a crisp readable index inside buffer
        const denom = 1 + (count - 1) * minVisibleRatio;
        const fittedW = usableWidth / denom;
        cardW = Math.max(46, Math.min(baseW, fittedW));
        step = (usableWidth - cardW) / (count - 1);
      }
    }

    const overlapPx = Math.min(0, step - cardW);

    hand.style.setProperty('--hand-card-w', `${cardW.toFixed(1)}px`);
    hand.style.setProperty('--hand-overlap', `${overlapPx.toFixed(1)}px`);
    hand.style.setProperty('--hand-fan-scale', String(fanScale));
    if (cardW < 62) {
      hand.dataset.handCompact = 'true';
    } else {
      delete hand.dataset.handCompact;
    }
  }

  _loadAssistPref() {
    try {
      return localStorage.getItem('cardparlor_assist') === '1';
    } catch {
      return false;
    }
  }

  _syncAssistToggleUi() {
    if (!this.dom.btnAssist) return;
    this.dom.btnAssist.classList.toggle('is-active', this.assistEnabled);
    this.dom.btnAssist.setAttribute('aria-pressed', String(this.assistEnabled));
  }

  setAssistEnabled(enabled) {
    this.assistEnabled = Boolean(enabled);
    try {
      localStorage.setItem('cardparlor_assist', this.assistEnabled ? '1' : '0');
    } catch {
      // ignore
    }
    this._syncAssistToggleUi();
    if (!this.assistEnabled) {
      this.clearAssist();
    }
  }

  /**
   * Renders the non-overlapping Assisted Play popup + highlights recommended cards/buttons.
   */
  renderAssist(advice) {
    this._clearCardRecommendations();

    if (!this.assistEnabled || !advice) {
      this.dom.assistPanel.classList.add('hidden');
      return;
    }

    this.dom.assistBadge.textContent = advice.badge || 'ASSIST';
    this.dom.assistHeadline.textContent = advice.headline || 'Recommended Play';
    this.dom.assistReason.textContent = advice.reason || '';

    // Hold'em Win % & Pot Odds visual bar
    if (advice.oddsBar) {
      const { winPct, tiePct, potOddsPct } = advice.oddsBar;
      this.dom.assistOdds.innerHTML = `
        <div class="odds-stats-row">
          <span>Win <strong>${winPct}%</strong>${tiePct > 0 ? ` • Tie ${tiePct}%` : ''}</span>
          ${potOddsPct !== null ? `<span class="pot-odds-tag">Pot Odds ${potOddsPct}%</span>` : ''}
        </div>
        <div class="odds-bar-track">
          <div class="odds-bar-fill" style="width:${Math.min(100, Math.max(2, winPct))}%"></div>
          ${potOddsPct !== null ? `<div class="odds-bar-marker" style="left:${Math.min(98, Math.max(2, potOddsPct))}%" title="Pot odds break-even"></div>` : ''}
        </div>
      `;
      this.dom.assistOdds.classList.remove('hidden');
    } else {
      this.dom.assistOdds.innerHTML = '';
      this.dom.assistOdds.classList.add('hidden');
    }

    // Hold'em "What Beats You" exhaustive threat breakdown
    if (advice.threatSummary) {
      const listHtml =
        advice.threats && advice.threats.length > 0
          ? `<ul class="threat-list">${advice.threats
              .map(
                (t) => `<li><strong>${t.label}</strong> <span>${t.detail}</span></li>`
              )
              .join('')}</ul>`
          : '';
      this.dom.assistThreats.innerHTML = `
        <div class="threat-heading">${advice.threatSummary}</div>
        ${listHtml}
      `;
      this.dom.assistThreats.classList.remove('hidden');
    } else {
      this.dom.assistThreats.innerHTML = '';
      this.dom.assistThreats.classList.add('hidden');
    }

    // Highlight recommended cards inside player's hand
    const recIds = new Set(advice.recommendedCardIds || []);
    if (recIds.size > 0) {
      this.dom.selfHand.querySelectorAll('.card-3d').forEach((cardEl) => {
        if (recIds.has(cardEl.dataset.cardId)) {
          cardEl.classList.add('is-recommended');
          if (!cardEl.querySelector('.rec-tag')) {
            const tag = document.createElement('span');
            tag.className = 'rec-tag';
            tag.textContent = 'BEST';
            cardEl.appendChild(tag);
          }
        }
      });
    }

    // Highlight recommended action button if tagged with data-assist-action
    if (advice.recommendedAction) {
      this.dom.actionBar.querySelectorAll('[data-assist-action]').forEach((btn) => {
        btn.classList.toggle(
          'is-recommended-btn',
          btn.dataset.assistAction === advice.recommendedAction
        );
      });
    }

    this.dom.assistPanel.classList.toggle('is-collapsed', this.assistCollapsed);
    this.dom.btnAssistCollapse.textContent = this.assistCollapsed ? '▸' : '▾';
    this.dom.assistPanel.classList.remove('hidden');
    document.body.classList.add('assist-is-visible');
  }

  _clearCardRecommendations() {
    this.dom.selfHand.querySelectorAll('.card-3d.is-recommended').forEach((el) => {
      el.classList.remove('is-recommended');
      const tag = el.querySelector('.rec-tag');
      if (tag) tag.remove();
    });
    this.dom.actionBar.querySelectorAll('.is-recommended-btn').forEach((btn) => {
      btn.classList.remove('is-recommended-btn');
    });
  }

  clearAssist() {
    this._clearCardRecommendations();
    if (this.dom.assistPanel) {
      this.dom.assistPanel.classList.add('hidden');
    }
    document.body.classList.remove('assist-is-visible');
  }

  setGameHeader({ title, suitIcon, modeText, arenaMode, backLabel, rulesHtml }) {
    this.dom.brandSuit.textContent = suitIcon || '♠';
    this.dom.brandTitle.textContent = title || 'CARD PARLOR';
    this.dom.modePill.textContent = modeText || 'Table';
    this.dom.tableFelt.dataset.arenaMode = arenaMode || 'trick';
    this.dom.trickCenter.classList.toggle('hidden', arenaMode !== 'trick');
    this.dom.pokerCenter.classList.toggle('hidden', arenaMode !== 'poker');
    if (this.dom.deckEmblem) {
      this.dom.deckEmblem.textContent = backLabel || '♠';
    }
    this.dom.rulesTitle.textContent = `How to Play ${title}`;
    this.dom.rulesBody.innerHTML = rulesHtml || '';
  }

  setScoreboardHtml(html) {
    const caretHtml = this.allowScoreHistoryInHand
      ? `<span class="score-expand-caret" aria-hidden="true">${this.scoreHistoryOpen ? '▴' : '▾'}</span>`
      : '';
    this.dom.scoreboard.innerHTML = `${html}${caretHtml}`;
    this.dom.scoreboard.classList.toggle('is-expandable', this.allowScoreHistoryInHand);
    this.dom.scoreboard.title = this.allowScoreHistoryInHand
      ? 'Tap to expand per-round score sheet'
      : '';
  }

  configureScoreHistory({ columns = [], allowInHand = true } = {}) {
    this.scoreHistoryColumns = columns;
    this.allowScoreHistoryInHand = Boolean(allowInHand);
    this.scoreHistory = [];
    this.toggleScoreHistory(false);
    this._renderScoreHistoryPopover();
  }

  setAllowScoreHistoryInHand(allow) {
    this.allowScoreHistoryInHand = Boolean(allow);
    if (!this.allowScoreHistoryInHand) {
      this.toggleScoreHistory(false);
    }
    this.dom.scoreboard.classList.toggle('is-expandable', this.allowScoreHistoryInHand);
    const existingCaret = this.dom.scoreboard.querySelector('.score-expand-caret');
    if (this.allowScoreHistoryInHand && !existingCaret && this.dom.scoreboard.innerHTML.trim()) {
      const span = document.createElement('span');
      span.className = 'score-expand-caret';
      span.setAttribute('aria-hidden', 'true');
      span.textContent = this.scoreHistoryOpen ? '▴' : '▾';
      this.dom.scoreboard.appendChild(span);
    } else if (!this.allowScoreHistoryInHand && existingCaret) {
      existingCaret.remove();
    }
  }

  resetScoreHistory() {
    this.scoreHistory = [];
    this.toggleScoreHistory(false);
    this._renderScoreHistoryPopover();
  }

  pushScoreHistoryRow({ handNumber, detail = '', cells = [] }) {
    this.scoreHistory.push({ handNumber, detail, cells });
    this._renderScoreHistoryPopover();
  }

  toggleScoreHistory(forceState = null) {
    const next = forceState === null ? !this.scoreHistoryOpen : Boolean(forceState);
    if (next && !this.allowScoreHistoryInHand) return;
    this.scoreHistoryOpen = next;
    if (this.dom.scoreHistoryPopover) {
      this.dom.scoreHistoryPopover.classList.toggle('hidden', !this.scoreHistoryOpen);
      if (this.scoreHistoryOpen) {
        this._renderScoreHistoryPopover();
      }
    }
    const caret = this.dom.scoreboard?.querySelector('.score-expand-caret');
    if (caret) caret.textContent = this.scoreHistoryOpen ? '▴' : '▾';
  }

  _buildScoreHistoryTableHtml() {
    if (this.scoreHistory.length === 0) {
      return '<p class="score-history-empty">No completed rounds yet — finish Hand #1 to see per-round scoring.</p>';
    }

    const headCols = this.scoreHistoryColumns
      .map((col) => `<th>${col}</th>`)
      .join('');

    const bodyRows = this.scoreHistory
      .map(
        (row) => `
        <tr>
          <td class="sh-col-hand">
            <strong>#${row.handNumber}</strong>
            ${row.detail ? `<span class="sh-detail">${row.detail}</span>` : ''}
          </td>
          ${row.cells
            .map(
              (cell) => `
            <td class="sh-col-num">
              <span class="sh-delta delta-${cell.deltaTone || 'neutral'}">${cell.delta}</span>
              <span class="sh-total">${cell.total}</span>
            </td>
          `
            )
            .join('')}
        </tr>
      `
      )
      .join('');

    return `
      <div class="score-history-table-wrap">
        <table class="score-history-table">
          <thead>
            <tr>
              <th>Hand</th>
              ${headCols}
            </tr>
          </thead>
          <tbody>${bodyRows}</tbody>
        </table>
      </div>
    `;
  }

  _renderScoreHistoryPopover() {
    if (!this.dom.scoreHistoryBody) return;
    this.dom.scoreHistoryTitle.textContent = `Score Sheet (${this.scoreHistory.length} ${this.scoreHistory.length === 1 ? 'Round' : 'Rounds'})`;
    this.dom.scoreHistoryBody.innerHTML = this._buildScoreHistoryTableHtml();
  }

  setStatus(text) {
    this.dom.tableStatus.textContent = text;
  }

  setSelfHelper(text) {
    if (!text) {
      this.dom.selfHelperPill.classList.add('hidden');
      this.dom.selfHelperPill.textContent = '';
    } else {
      this.dom.selfHelperPill.textContent = text;
      this.dom.selfHelperPill.classList.remove('hidden');
    }
  }

  setActionBar(contentHtmlOrNode) {
    this.dom.actionBar.innerHTML = '';
    if (!contentHtmlOrNode) {
      this.dom.actionBar.classList.add('hidden');
      return;
    }
    if (typeof contentHtmlOrNode === 'string') {
      this.dom.actionBar.innerHTML = contentHtmlOrNode;
    } else {
      this.dom.actionBar.appendChild(contentHtmlOrNode);
    }
    this.dom.actionBar.classList.remove('hidden');
  }

  clearActionBar() {
    this.setActionBar(null);
  }

  /**
   * Returns opponent seat indices ordered clockwise starting to the left of `mySeat`.
   */
  getClockwiseOpponents(seatCount, mySeat) {
    const opps = [];
    for (let offset = 1; offset < seatCount; offset++) {
      opps.push((mySeat + offset) % seatCount);
    }
    return opps;
  }

  /**
   * Builds opponent seat pods around the top/side arc of the table.
   */
  buildSeats({ seatCount, mySeat, names, isPoker = false }) {
    this.oppElements.clear();
    this.trickSlotElements.clear();
    this.dom.opponentsRing.innerHTML = '';

    const opps = this.getClockwiseOpponents(seatCount, mySeat);
    this.dom.opponentsRing.dataset.oppCount = String(opps.length);
    this.dom.tableFelt.dataset.seatCount = String(seatCount);

    opps.forEach((seatIndex, slotIdx) => {
      const pod = document.createElement('div');
      pod.className = 'seat-pod';
      pod.dataset.seatIndex = String(seatIndex);
      pod.dataset.slot = String(slotIdx);

      const initial = (names[seatIndex]?.[0] || 'P').toUpperCase();
      pod.innerHTML = `
        <div class="pod-bubble hidden"></div>
        <div class="seat-plate pod-plate">
          <div class="seat-avatar">${initial}</div>
          <div class="seat-meta">
            <div class="seat-name-row">
              <span class="seat-name">${names[seatIndex] || `Seat ${seatIndex + 1}`}</span>
              <span class="dealer-chip hidden" title="Dealer">D</span>
              <span class="role-badge hidden"></span>
            </div>
            <div class="seat-sub-row">
              <span class="seat-sub"></span>
              <span class="seat-score-chip"></span>
            </div>
          </div>
        </div>
        <div class="pod-cards-wrap">
          <div class="pod-cards"></div>
          ${!isPoker ? '<div class="trick-pile pod-trick-pile"></div>' : '<div class="pod-bet-pill hidden"></div>'}
        </div>
      `;

      this.dom.opponentsRing.appendChild(pod);
      this.oppElements.set(seatIndex, {
        pod,
        bubble: pod.querySelector('.pod-bubble'),
        plate: pod.querySelector('.pod-plate'),
        avatar: pod.querySelector('.seat-avatar'),
        name: pod.querySelector('.seat-name'),
        dealerChip: pod.querySelector('.dealer-chip'),
        roleBadge: pod.querySelector('.role-badge'),
        sub: pod.querySelector('.seat-sub'),
        scoreChip: pod.querySelector('.seat-score-chip'),
        cards: pod.querySelector('.pod-cards'),
        trickPile: pod.querySelector('.pod-trick-pile'),
        betPill: pod.querySelector('.pod-bet-pill'),
      });
    });

    // Build dynamic Trick Arena slots for trick-taking games
    this.dom.trickArena.innerHTML = '';
    this.dom.trickArena.dataset.seats = String(seatCount);
    if (!isPoker) {
      // Create one trick slot per seat, positioned relative to mySeat (relPos 0 = bottom)
      for (let seatIndex = 0; seatIndex < seatCount; seatIndex++) {
        const relPos = (seatIndex - mySeat + seatCount) % seatCount;
        const slot = document.createElement('div');
        slot.className = `trick-slot trick-pos-${seatCount}-${relPos}`;
        slot.dataset.seatIndex = String(seatIndex);
        this.dom.trickArena.appendChild(slot);
        this.trickSlotElements.set(seatIndex, slot);
      }
    }

    // Toggle self trick pile visibility for poker vs trick-taking
    this.dom.selfTrickPile.classList.toggle('hidden', isPoker);
  }

  /**
   * Updates one seat's visual metadata (works for both self seat and opponent pods).
   */
  updateSeatPlate({
    seatIndex,
    mySeat,
    name,
    subText = '',
    scoreText = '',
    isDealer = false,
    isActiveTurn = false,
    roleText = '',
    roleTone = 'gold',
    dimmed = false,
    betText = '',
    inGreen = false,
  }) {
    if (seatIndex === mySeat) {
      this.dom.selfName.textContent = name;
      this.dom.selfAvatar.textContent = (name?.[0] || 'Y').toUpperCase();
      this.dom.selfSub.textContent = subText;
      this.dom.selfScoreBadge.textContent = scoreText;
      this.dom.selfScoreBadge.classList.toggle('hidden', !scoreText);
      this.dom.selfDealerChip.classList.toggle('hidden', !isDealer);
      this.dom.selfPlate.classList.toggle('is-active-turn', isActiveTurn);
      this.dom.selfPlate.classList.toggle('is-dimmed', dimmed);
      this.dom.selfPlate.classList.toggle('is-in-the-green', inGreen);
      const seatSelf = this.dom.selfPlate.closest('.seat-self');
      if (seatSelf) seatSelf.classList.toggle('is-in-the-green', inGreen);
      this.dom.selfHand.classList.toggle('is-in-the-green', inGreen);
      this.dom.selfRoleBadge.textContent = roleText;
      this.dom.selfRoleBadge.className = `role-badge role-${roleTone}${roleText ? '' : ' hidden'}`;
      return;
    }

    const refs = this.oppElements.get(seatIndex);
    if (!refs) return;
    refs.name.textContent = name;
    refs.avatar.textContent = (name?.[0] || 'P').toUpperCase();
    refs.sub.textContent = subText;
    refs.scoreChip.textContent = scoreText;
    refs.scoreChip.classList.toggle('hidden', !scoreText);
    refs.dealerChip.classList.toggle('hidden', !isDealer);
    refs.plate.classList.toggle('is-active-turn', isActiveTurn);
    refs.plate.classList.toggle('is-in-the-green', inGreen);
    refs.pod.classList.toggle('is-dimmed', dimmed);
    refs.pod.classList.toggle('is-in-the-green', inGreen);
    refs.roleBadge.textContent = roleText;
    refs.roleBadge.className = `role-badge role-${roleTone}${roleText ? '' : ' hidden'}`;
    if (refs.betPill) {
      refs.betPill.textContent = betText;
      refs.betPill.classList.toggle('hidden', !betText);
    }
  }

  /**
   * Renders face-down or face-up cards inside an opponent's pod.
   */
  renderOpponentCards(seatIndex, cards, { faceUp = false, isTrumpFn = null, highlightIds = null } = {}) {
    const refs = this.oppElements.get(seatIndex);
    if (!refs) return;
    refs.cards.innerHTML = '';
    const count = cards.length;
    refs.cards.dataset.count = String(count);

    cards.forEach((card, idx) => {
      const showFace = faceUp && Boolean(card);
      const el = createCardElement(showFace ? card : null, {
        faceUp: showFace,
        isTrump: showFace && isTrumpFn ? isTrumpFn(card) : false,
      });
      const mid = (count - 1) / 2;
      const offset = idx - mid;
      el.style.setProperty('--fan-rot', `${offset * 3.5}deg`);
      el.style.setProperty('--fan-y', `${Math.abs(offset) * 1.5}px`);
      if (highlightIds && card && highlightIds.has(card.id)) {
        el.classList.add('is-winning-card');
      }
      refs.cards.appendChild(el);
    });
  }

  /**
   * Renders won trick mini-stacks for a seat.
   */
  renderTrickPile(seatIndex, mySeat, count) {
    const container =
      seatIndex === mySeat
        ? this.dom.selfTrickPile
        : this.oppElements.get(seatIndex)?.trickPile;
    if (!container) return;
    container.innerHTML = '';
    for (let i = 0; i < count; i++) {
      const stack = document.createElement('div');
      stack.className = 'trick-mini-stack';
      const angle = (i % 2 === 0 ? -1 : 1) * (4 + i * 2);
      const offsetX = i * 3;
      const offsetY = -i * 2;
      stack.style.transform = `translate(${offsetX}px, ${offsetY}px) rotate(${angle}deg)`;
      container.appendChild(stack);
    }
  }

  /**
   * Displays a floating speech-bubble action tag on an opponent seat (e.g. "Pass", "Raise $40").
   */
  showSeatBubble(seatIndex, text, tone = 'neutral', durationMs = 2200) {
    const refs = this.oppElements.get(seatIndex);
    if (!refs) return;
    if (this._bubbleTimers.has(seatIndex)) {
      clearTimeout(this._bubbleTimers.get(seatIndex));
    }
    if (!text) {
      refs.bubble.classList.add('hidden');
      return;
    }
    refs.bubble.textContent = text;
    refs.bubble.className = `pod-bubble bubble-${tone}`;
    if (durationMs > 0) {
      const t = setTimeout(() => {
        refs.bubble.classList.add('hidden');
      }, durationMs);
      this._bubbleTimers.set(seatIndex, t);
    }
  }

  clearAllBubbles() {
    for (const timer of this._bubbleTimers.values()) clearTimeout(timer);
    this._bubbleTimers.clear();
    for (const refs of this.oppElements.values()) {
      refs.bubble.classList.add('hidden');
    }
  }

  getSeatTargetRect(seatIndex, mySeat) {
    if (seatIndex === mySeat) {
      return getRelativeRect(this.dom.selfHand, this.dom.fxLayer);
    }
    const refs = this.oppElements.get(seatIndex);
    const el = refs?.cards?.offsetWidth > 0 ? refs.cards : refs?.plate || this.dom.opponentsRing;
    return getRelativeRect(el, this.dom.fxLayer);
  }

  getSeatPileRect(seatIndex, mySeat) {
    if (seatIndex === mySeat) {
      return getRelativeRect(this.dom.selfTrickPile, this.dom.fxLayer);
    }
    const refs = this.oppElements.get(seatIndex);
    const el = refs?.trickPile || refs?.plate || this.dom.opponentsRing;
    return getRelativeRect(el, this.dom.fxLayer);
  }

  getTrickSlotEl(seatIndex) {
    return this.trickSlotElements.get(seatIndex) || this.dom.trickArena;
  }

  renderTrumpOrderStrip({ heading = 'TRUMP ORDER', labels = [], footnote = '', topHighlightCount = 3 }) {
    if (!labels || labels.length === 0) {
      this.dom.trumpOrderStrip.classList.add('hidden');
      return;
    }
    this.dom.stripHeading.textContent = heading;
    this.dom.stripRanks.innerHTML = labels
      .map((lbl, idx) => {
        const isRed = lbl.includes('♥') || lbl.includes('♦');
        const top = idx < topHighlightCount;
        return `<span class="strip-chip${top ? ' is-top3' : ''}${isRed ? ' is-red' : ''}">${lbl}</span>`;
      })
      .join('');
    this.dom.stripFootnote.textContent = footnote;
    this.dom.trumpOrderStrip.classList.remove('hidden');
  }

  /**
   * Opens the shared multi-player hand/match summary modal.
   */
  showSummary({
    kicker,
    title,
    desc,
    extraHtml = '',
    rows = [], // [{ name, deltaText, deltaTone, totalText, isSelf, badge }]
    canAdvance = true,
    nextLabel = 'Deal Next Hand',
    showBackLobby = false,
    waitText = 'Waiting for host to deal the next hand…',
    onNext = null,
  }) {
    this.dom.summaryKicker.textContent = kicker;
    this.dom.summaryTitle.textContent = title;
    this.dom.summaryDesc.textContent = desc;
    this.dom.summaryExtra.innerHTML = extraHtml;
    this.dom.summaryExtra.classList.toggle('hidden', !extraHtml);

    this.dom.summaryStandings.innerHTML = rows
      .map(
        (r) => `
        <div class="standing-row${r.isSelf ? ' is-self' : ''}">
          <div class="standing-name">
            <span>${r.name}</span>
            ${r.badge ? `<span class="standing-badge">${r.badge}</span>` : ''}
          </div>
          <div class="standing-nums">
            ${r.deltaText ? `<span class="standing-delta delta-${r.deltaTone || 'neutral'}">${r.deltaText}</span>` : ''}
            <span class="standing-total">${r.totalText}</span>
          </div>
        </div>
      `
      )
      .join('');

    if (this.dom.summaryHistoryWrap) {
      if (this.scoreHistory.length > 0) {
        this.dom.summaryHistoryWrap.innerHTML = `
          <button type="button" class="summary-history-toggle" id="btn-toggle-sum-history">
            <span>Per-Round Score Sheet (${this.scoreHistory.length} ${this.scoreHistory.length === 1 ? 'Hand' : 'Hands'})</span>
            <span class="sum-hist-caret">▾</span>
          </button>
          <div class="summary-history-panel hidden" id="summary-history-panel">
            ${this._buildScoreHistoryTableHtml()}
          </div>
        `;
        const toggleBtn = this.dom.summaryHistoryWrap.querySelector('#btn-toggle-sum-history');
        const panel = this.dom.summaryHistoryWrap.querySelector('#summary-history-panel');
        const caret = this.dom.summaryHistoryWrap.querySelector('.sum-hist-caret');
        toggleBtn.addEventListener('click', () => {
          const open = panel.classList.toggle('hidden');
          caret.textContent = open ? '▾' : '▴';
        });
        this.dom.summaryHistoryWrap.classList.remove('hidden');
      } else {
        this.dom.summaryHistoryWrap.innerHTML = '';
        this.dom.summaryHistoryWrap.classList.add('hidden');
      }
    }

    this.toggleScoreHistory(false);
    this.dom.btnNextHand.textContent = nextLabel;
    this.dom.btnNextHand.classList.toggle('hidden', !canAdvance);
    this.dom.btnNextHand.onclick = onNext;
    this.dom.btnBackLobby.classList.toggle('hidden', !showBackLobby);
    this.dom.summaryWait.textContent = waitText;
    this.dom.summaryWait.classList.toggle('hidden', canAdvance);

    this.dom.summaryModal.classList.remove('hidden');
  }

  hideSummary() {
    this.dom.summaryModal.classList.add('hidden');
  }

  /**
   * Visual Flair: renders a subtle embossed trump suit watermark in the center felt.
   * @param {'S'|'H'|'C'|'D'|null} suit
   * @param {{ enabled?: boolean }} [opts]
   */
  setTrumpEmboss(suit, { enabled } = {}) {
    if (typeof enabled === 'boolean') {
      this._embossEnabled = enabled;
    } else if (typeof this._embossEnabled !== 'boolean') {
      this._embossEnabled = true;
    }
    this._embossSuit = suit || null;
    this._syncTrumpEmboss();
  }

  setTrumpEmbossEnabled(enabled) {
    this._embossEnabled = Boolean(enabled);
    this._syncTrumpEmboss();
  }

  _syncTrumpEmboss() {
    const wrap = this.dom.feltTrumpEmboss;
    const glyph = this.dom.feltEmbossSuit;
    if (!wrap || !glyph) return;

    const SUIT_GLYPHS = { S: '♠', H: '♥', C: '♣', D: '♦' };
    const suit = this._embossSuit;
    const show = Boolean(this._embossEnabled && suit && SUIT_GLYPHS[suit]);

    if (show) {
      glyph.textContent = SUIT_GLYPHS[suit];
      wrap.dataset.suit = suit;
      wrap.classList.add('is-visible');
    } else {
      wrap.classList.remove('is-visible');
      if (!suit) {
        delete wrap.dataset.suit;
      }
    }
  }

  clearTable() {
    this.dom.selfHand.innerHTML = '';
    this.dom.selfTrickPile.innerHTML = '';
    this.dom.trumpCardSlot.innerHTML = '';
    this.dom.trumpBadge.classList.add('hidden');
    this.dom.trumpOrderStrip.classList.add('hidden');
    this.dom.communityBoard.innerHTML = '';
    this.dom.pokerSidePots.innerHTML = '';
    this.setTrumpEmboss(null);
    this.clearActionBar();
    this.clearAssist();
    this.clearAllBubbles();
    this.setSelfHelper('');
    for (const slot of this.trickSlotElements.values()) {
      slot.innerHTML = '';
      slot.classList.remove('is-winner');
    }
    for (const refs of this.oppElements.values()) {
      refs.cards.innerHTML = '';
      if (refs.trickPile) refs.trickPile.innerHTML = '';
      if (refs.betPill) refs.betPill.classList.add('hidden');
    }
  }
}
