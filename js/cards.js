import { SUIT_META, isTrump, isAceOfHearts } from './rules.js';

/**
 * Crisp SVG path definitions for the four playing card suits.
 */
const SUIT_PATHS = {
  S: 'M50 8 C50 8 14 45 14 66 C14 79 24 87 35 87 C42 87 47 83 50 78 C53 83 58 87 65 87 C76 87 86 79 86 66 C86 45 50 8 50 8 Z M44 76 L37 94 L63 94 L56 76 Z',
  H: 'M50 88 C50 88 12 61 12 34 C12 20 23 11 35 11 C43 11 48 16 50 22 C52 16 57 11 65 11 C77 11 88 20 88 34 C88 61 50 88 50 88 Z',
  D: 'M50 6 L86 50 L50 94 L14 50 Z',
  C: 'M50 12 C39 12 31 20 31 31 C31 38 35 44 41 47 C38 45 34 44 29 44 C18 44 10 52 10 63 C10 74 18 82 29 82 C38 82 45 77 48 69 L42 92 L58 92 L52 69 C55 77 62 82 71 82 C82 82 90 74 90 63 C90 52 82 44 71 44 C66 44 62 45 59 47 C65 44 69 38 69 31 C69 20 61 12 50 12 Z',
};

/**
 * Standard playing card pip coordinates [x%, y%, inverted?] inside the center art box.
 */
const PIP_LAYOUTS = {
  '2': [[50, 18, false], [50, 82, true]],
  '3': [[50, 16, false], [50, 50, false], [50, 84, true]],
  '4': [[28, 18, false], [72, 18, false], [28, 82, true], [72, 82, true]],
  '5': [[28, 18, false], [72, 18, false], [50, 50, false], [28, 82, true], [72, 82, true]],
  '6': [[28, 17, false], [72, 17, false], [28, 50, false], [72, 50, false], [28, 83, true], [72, 83, true]],
  '7': [[28, 17, false], [72, 17, false], [50, 33, false], [28, 50, false], [72, 50, false], [28, 83, true], [72, 83, true]],
  '8': [[28, 16, false], [72, 16, false], [50, 33, false], [28, 50, false], [72, 50, false], [50, 67, true], [28, 84, true], [72, 84, true]],
  '9': [[28, 14, false], [72, 14, false], [28, 38, false], [72, 38, false], [50, 50, false], [28, 62, true], [72, 62, true], [28, 86, true], [72, 86, true]],
  '10': [[28, 14, false], [72, 14, false], [50, 26, false], [28, 38, false], [72, 38, false], [28, 62, true], [72, 62, true], [50, 74, true], [28, 86, true], [72, 86, true]],
};

export function suitSvg(suit, className = 'pip-svg') {
  return `<svg class="${className}" viewBox="0 0 100 100" aria-hidden="true"><path d="${SUIT_PATHS[suit]}" fill="currentColor"/></svg>`;
}

function renderCardCenter(card) {
  const { rank, suit } = card;

  if (rank === 'A') {
    const ornateRing =
      suit === 'S' || suit === 'H'
        ? `<div class="ace-medallion">${suitSvg(suit, 'ace-pip')}</div>`
        : `<div class="ace-medallion simple">${suitSvg(suit, 'ace-pip')}</div>`;
    return `<div class="card-center card-center-ace">${ornateRing}</div>`;
  }

  if (rank === 'J' || rank === 'Q' || rank === 'K') {
    const titles = { J: 'JACK', Q: 'QUEEN', K: 'KING' };
    const crown =
      rank === 'K'
        ? 'M18 32 L26 14 L38 25 L50 10 L62 25 L74 14 L82 32 Z'
        : rank === 'Q'
        ? 'M20 32 L28 16 L40 26 L50 13 L60 26 L72 16 L80 32 Z'
        : 'M24 32 L34 18 L50 26 L66 18 L76 32 Z';

    return `
      <div class="card-center card-center-court">
        <div class="court-frame">
          <svg class="court-crown" viewBox="0 0 100 40" aria-hidden="true">
            <path d="${crown}" fill="currentColor" opacity="0.88"/>
            <rect x="20" y="34" width="60" height="4" rx="2" fill="currentColor" opacity="0.65"/>
          </svg>
          <div class="court-emblem">${suitSvg(suit, 'court-pip')}</div>
          <div class="court-letter">${rank}</div>
          <div class="court-title">${titles[rank]}</div>
        </div>
      </div>
    `;
  }

  const coords = PIP_LAYOUTS[rank] || [];
  const pipsHtml = coords
    .map(
      ([x, y, inv]) =>
        `<span class="pip-slot ${inv ? 'pip-inv' : ''}" style="left:${x}%;top:${y}%">${suitSvg(suit, 'pip-svg')}</span>`
    )
    .join('');

  return `<div class="card-center card-center-pips">${pipsHtml}</div>`;
}

function renderCardBack() {
  return `
    <div class="card-face card-back">
      <div class="card-back-border">
        <div class="card-back-pattern">
          <svg class="back-filigree" viewBox="0 0 120 176" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <pattern id="diamond-lattice" width="14" height="14" patternUnits="userSpaceOnUse">
                <path d="M7 0 L14 7 L7 14 L0 7 Z" fill="none" stroke="rgba(229,193,118,0.28)" stroke-width="0.8"/>
                <circle cx="7" cy="7" r="1.2" fill="rgba(229,193,118,0.35)"/>
              </pattern>
            </defs>
            <rect x="4" y="4" width="112" height="168" rx="6" fill="url(#diamond-lattice)"/>
            <rect x="8" y="8" width="104" height="160" rx="4" fill="none" stroke="rgba(229,193,118,0.55)" stroke-width="1"/>
            <circle cx="60" cy="88" r="24" fill="#5e1622" stroke="rgba(229,193,118,0.75)" stroke-width="1.2"/>
            <circle cx="60" cy="88" r="18" fill="none" stroke="rgba(229,193,118,0.45)" stroke-width="0.8" stroke-dasharray="2 2"/>
            <text x="60" y="94" text-anchor="middle" fill="#e8c882" font-family="Georgia, serif" font-size="18" font-weight="700" letter-spacing="1">45</text>
          </svg>
        </div>
      </div>
    </div>
  `;
}

/**
 * Creates a full 3D flippable card DOM element.
 * `faceUp`: if false, starts showing the card back (`is-facedown` class).
 * `trumpSuit`: optional, adds subtle trump styling & badge.
 */
export function createCardElement(card, { faceUp = true, trumpSuit = null, size = 'normal' } = {}) {
  const el = document.createElement('div');
  el.className = `card-3d card-size-${size}${faceUp ? '' : ' is-facedown'}`;

  if (card) {
    el.dataset.cardId = card.id;
    el.dataset.suit = card.suit;
    el.dataset.rank = card.rank;
  }

  const meta = card ? SUIT_META[card.suit] : null;
  const colorClass = meta ? (meta.color === 'red' ? 'suit-red' : 'suit-black') : '';
  const trump = card && trumpSuit ? isTrump(card, trumpSuit) : false;
  const ah = card ? isAceOfHearts(card) : false;

  const frontHtml = card
    ? `
      <div class="card-face card-front ${colorClass}${trump ? ' is-trump-card' : ''}">
        <div class="card-corner card-corner-tl">
          <span class="corner-rank">${card.rank}</span>
          ${suitSvg(card.suit, 'corner-suit')}
        </div>
        ${trump ? `<span class="trump-pip-badge" title="${ah ? 'Ace of Hearts — Always 3rd-Best Trump' : 'Trump Card'}">★</span>` : ''}
        ${renderCardCenter(card)}
        <div class="card-corner card-corner-br">
          <span class="corner-rank">${card.rank}</span>
          ${suitSvg(card.suit, 'corner-suit')}
        </div>
        <div class="card-sheen"></div>
      </div>
    `
    : `<div class="card-face card-front"></div>`;

  el.innerHTML = `<div class="card-inner">${frontHtml}${renderCardBack()}</div>`;
  return el;
}

/**
 * Updates the trump highlight badge on an existing card element (e.g. after trump flip).
 */
export function setCardTrumpState(el, card, trumpSuit) {
  const front = el.querySelector('.card-front');
  if (!front || !card) return;
  const trump = trumpSuit ? isTrump(card, trumpSuit) : false;
  front.classList.toggle('is-trump-card', trump);
  let badge = front.querySelector('.trump-pip-badge');
  if (trump && !badge) {
    badge = document.createElement('span');
    badge.className = 'trump-pip-badge';
    badge.textContent = '★';
    badge.title = isAceOfHearts(card)
      ? 'Ace of Hearts — Always 3rd-Best Trump'
      : 'Trump Card';
    front.appendChild(badge);
  } else if (!trump && badge) {
    badge.remove();
  }
}
