// The River Chart in the middle of the open board (chart.js): press a number's dots for its card, or drag them to where
// the card should go. Its dots lean after the pointer and swing back.
import { NUMBERS } from './chart.js';

const STILL = window.matchMedia('(prefers-reduced-motion: reduce)');

/**
 * start(app, at): put a card on the board, at a point on it or wherever there's room. sizeOf, accentOf: a card's size and
 * colour. boardView(): the board's element, or null on the phone, where dragging scrolls. drag, pointAt: the desk's own.
 */
export function wireHero(hero, { start, sizeOf, accentOf, boardView, drag, pointAt }) {
  const svg = hero.querySelector('.chart'),
    said = hero.querySelector('.hero-say'),
    quiet = [...said.childNodes];
  const groups = [...svg.querySelectorAll('.number')].map((node) => {
    const number = NUMBERS.find((x) => x.n === Number(node.dataset.n));
    node.style.setProperty('--accent', accentOf(number.app));
    return {
      node,
      number,
      dots: [...node.querySelectorAll('circle')].map((c, i) => ({ c, home: number.dots[i], x: 0, y: 0, vx: 0, vy: 0 })),
    };
  });
  const groupOf = (e) => groups.find((g) => g.node === e.target.closest?.('.number'));

  const say = (g) => {
    if (g)
      said.replaceChildren(
        Object.assign(document.createElement('b'), { textContent: g.number.name }),
        ` ${g.number.about}`,
      );
    else said.replaceChildren(...quiet);
    svg.classList.toggle('choosing', !!g);
    for (const x of groups) x.node.classList.toggle('chosen', x === g);
  };
  setTimeout(() => hero.classList.add('shown'), 1200); // it comes up once, not each time the board is drawn again
  let held = false;
  svg.addEventListener('pointerover', (e) => {
    if (!held && e.pointerType === 'mouse') say(groupOf(e));
  });
  svg.addEventListener('pointerleave', () => {
    if (!held) say(null);
  });
  svg.addEventListener('focusin', (e) => {
    if (e.target.matches(':focus-visible')) say(groupOf(e));
  });
  svg.addEventListener('focusout', () => {
    if (!held) say(null);
  });

  // Each dot on a spring to its own place. The loop runs only while something moves.
  let pulled = null,
    running = false;
  function swing() {
    let moving = false;
    for (const g of groups)
      for (const d of g.dots) {
        let tx = 0,
          ty = 0;
        if (pulled?.g === g) {
          // The nearer a dot is to where they took hold, the further it comes along.
          const near = 1 / (1 + Math.hypot(d.home[0] - pulled.x0, d.home[1] - pulled.y0) / 14),
            dx = pulled.x - pulled.x0,
            dy = pulled.y - pulled.y0,
            far = Math.hypot(dx, dy) || 1;
          const reach = Math.min(far, 40) / far;
          tx = dx * reach * near;
          ty = dy * reach * near;
        }
        d.vx = (d.vx + (tx - d.x) * 0.16) * 0.82;
        d.vy = (d.vy + (ty - d.y) * 0.16) * 0.82;
        d.x += d.vx;
        d.y += d.vy;
        if (Math.abs(d.vx) + Math.abs(d.vy) + Math.abs(tx - d.x) + Math.abs(ty - d.y) > 0.02) moving = true;
        else {
          d.x = tx;
          d.y = ty;
        }
        d.c.setAttribute('transform', `translate(${d.x.toFixed(2)} ${d.y.toFixed(2)})`);
      }
    running = moving || !!pulled;
    if (running) requestAnimationFrame(swing);
  }
  const move = () => {
    if (!running && !STILL.matches) {
      running = true;
      requestAnimationFrame(swing);
    }
  };
  /** A ring of dots pushed outward from a number, the way a drop does on water. */
  function drop(g) {
    const [cx, cy] = g.number.dots[Math.floor(g.number.dots.length / 2)];
    for (const x of groups)
      for (const d of x.dots) {
        const dx = d.home[0] - cx,
          dy = d.home[1] - cy,
          far = Math.hypot(dx, dy);
        if (far)
          setTimeout(() => {
            d.vx += (dx / far) * 1.6;
            d.vy += (dy / far) * 1.6;
            move();
          }, far * 4);
      }
  }
  const make = (g, at) => {
    drop(g);
    start(g.number.app, at);
  };

  svg.addEventListener('pointerdown', (e) => {
    const g = groupOf(e),
      stage = boardView();
    if (!g || !stage || e.button !== 0) return;
    e.stopPropagation(); // the board itself doesn't move
    held = true;
    say(g);
    const m = svg.getScreenCTM().inverse(),
      on = (x, y) => new DOMPoint(x, y).matrixTransform(m),
      from = on(e.clientX, e.clientY);
    const ghost = Object.assign(document.createElement('div'), { className: 'ghost' }),
      size = sizeOf(g.number.app);
    ghost.style.setProperty('--accent', accentOf(g.number.app));
    let far = false;
    drag(
      e,
      (dx, dy) => {
        const x = e.clientX + dx,
          y = e.clientY + dy,
          p = on(x, y);
        pulled = { g, x0: from.x, y0: from.y, x: p.x, y: p.y };
        move();
        far = Math.hypot(dx, dy) > 40;
        if (!far) return ghost.remove();
        const at = pointAt(x, y);
        Object.assign(ghost.style, {
          left: `${at.x - size.w / 2}px`,
          top: `${at.y - 24}px`,
          width: `${size.w}px`,
          height: `${size.h}px`,
        });
        if (!ghost.isConnected) hero.parentNode.append(ghost);
      },
      (dx, dy, cancelled) => {
        ghost.remove();
        pulled = null;
        held = false;
        say(null);
        move();
        if (cancelled) return;
        if (far) make(g, pointAt(e.clientX + dx, e.clientY + dy));
        else if (Math.hypot(dx, dy) < 6) make(g, null);
      },
    );
  });
  // The phone's tap, and a screen reader's or voice control's press, which is only a click (detail 0). On the board the press
  // above has already done a pointer's.
  svg.addEventListener('click', (e) => {
    const g = groupOf(e);
    if (g && (!boardView() || !e.detail)) {
      make(g, null);
      say(null);
    }
  });
  svg.addEventListener('keydown', (e) => {
    const g = groupOf(e);
    if (g && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      e.stopPropagation();
      make(g, null);
    }
  });
}
