import { createCardElement } from './cards.js';

export function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Returns a rect relative to the `#fx-layer` container.
 */
export function getRelativeRect(el, container) {
  const r = el.getBoundingClientRect();
  const c = container.getBoundingClientRect();
  return {
    left: r.left - c.left,
    top: r.top - c.top,
    width: r.width,
    height: r.height,
    cx: r.left - c.left + r.width / 2,
    cy: r.top - c.top + r.height / 2,
  };
}

/**
 * Animates a 3D card smoothly along a lifted arc from `fromRect` to `toRect`,
 * optionally flipping between face-down and face-up mid-flight.
 */
export async function flyCard({
  fxLayer,
  card = null,
  fromRect,
  toRect,
  startFaceUp = false,
  endFaceUp = true,
  duration = 400,
  startRot = 0,
  endRot = 0,
  arcLift = 24,
  isTrump = false,
  trumpTitle = 'Trump Card',
  size = 'normal',
  cardWidth = null,
  cardHeight = null,
  keepScale = false,
}) {
  if (!fxLayer || !fromRect || !toRect) return;

  const el = createCardElement(card, {
    faceUp: startFaceUp,
    isTrump,
    trumpTitle,
    size,
  });
  el.classList.add('fx-flying-card');

  const isCardSized = (r) => {
    if (!r || !r.width || !r.height) return false;
    const ratio = r.width / r.height;
    return ratio >= 0.55 && ratio <= 0.85;
  };

  let cardW = cardWidth;
  let cardH = cardHeight;
  if (!cardW || !cardH) {
    if (isCardSized(fromRect)) {
      cardW = fromRect.width;
      cardH = fromRect.height;
    } else if (isCardSized(toRect)) {
      cardW = toRect.width;
      cardH = toRect.height;
    } else {
      cardW = 76;
      cardH = 106;
    }
  }

  el.style.width = `${cardW}px`;
  el.style.height = `${cardH}px`;
  el.style.left = `${fromRect.cx - cardW / 2}px`;
  el.style.top = `${fromRect.cy - cardH / 2}px`;

  fxLayer.appendChild(el);

  const dx = toRect.cx - fromRect.cx;
  const dy = toRect.cy - fromRect.cy;
  const midX = dx * 0.5;
  const midY = dy * 0.5 - arcLift;
  const midRot = (startRot + endRot) * 0.5 + (dx >= 0 ? 4 : -4);

  if (startFaceUp !== endFaceUp) {
    setTimeout(() => {
      el.classList.toggle('is-facedown', !endFaceUp);
    }, Math.max(40, duration * 0.24));
  }

  const startScale = keepScale ? 1 : 0.96;
  const midScale = keepScale ? 1 : 1.04;

  const anim = el.animate(
    [
      {
        transform: `translate3d(0px, 0px, 0px) rotate(${startRot}deg) scale(${startScale})`,
        filter: 'drop-shadow(0 6px 10px rgba(0,0,0,0.38))',
      },
      {
        transform: `translate3d(${midX}px, ${midY}px, 0px) rotate(${midRot}deg) scale(${midScale})`,
        filter: 'drop-shadow(0 18px 20px rgba(0,0,0,0.42))',
        offset: 0.48,
      },
      {
        transform: `translate3d(${dx}px, ${dy}px, 0px) rotate(${endRot}deg) scale(1)`,
        filter: 'drop-shadow(0 8px 14px rgba(0,0,0,0.36))',
      },
    ],
    {
      duration,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      fill: 'forwards',
    }
  );

  try {
    await anim.finished;
  } catch {
    // Animation cancelled
  }

  el.remove();
}

/**
 * Animates a golden poker chip flying from a seat to the pot (or pot to winner).
 */
export async function flyChip({ fxLayer, fromRect, toRect, duration = 360 }) {
  if (!fxLayer || !fromRect || !toRect) return;
  const chip = document.createElement('div');
  chip.className = 'fx-flying-chip';
  chip.style.left = `${fromRect.cx - 12}px`;
  chip.style.top = `${fromRect.cy - 12}px`;
  fxLayer.appendChild(chip);

  const dx = toRect.cx - fromRect.cx;
  const dy = toRect.cy - fromRect.cy;

  const anim = chip.animate(
    [
      { transform: 'translate3d(0px, 0px, 0px) scale(0.9)', opacity: 0.9 },
      { transform: `translate3d(${dx * 0.5}px, ${dy * 0.5 - 16}px, 0px) scale(1.08)`, opacity: 1, offset: 0.5 },
      { transform: `translate3d(${dx}px, ${dy}px, 0px) scale(0.95)`, opacity: 0.25 },
    ],
    {
      duration,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      fill: 'forwards',
    }
  );

  try {
    await anim.finished;
  } catch {
    // ignore
  }
  chip.remove();
}
