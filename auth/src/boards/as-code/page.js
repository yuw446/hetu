/* Shows a board on a page: each card in its place, and each custom card in a sealed frame. */
import { Button, Note, Slider } from './cards.js';
import { HetuCard } from './hetu-card.js';

const make = (tag, is = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), is);
  n.append(...kids);
  return n;
};
const read = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} can’t be read.`);
  return r.text();
};
const shown = new Map(); // frame → its card

addEventListener('message', ({ source, data, ports }) => {
  const card = [...shown].find(([frame]) => frame.contentWindow === source)?.[1];
  if (!card || card.wire || data?.hetu !== 'hello' || !ports[0]) return;
  const look = getComputedStyle(card.pane);
  card.begin(ports[0], {
    accent: look.getPropertyValue('--accent').trim(),
    theme: look.getPropertyValue('--theme').trim(),
  });
});

/** What's in a card's place. */
async function faceOf(card) {
  if (card instanceof HetuCard) {
    const { frame, code } = card.constructor,
      page = (await Promise.all([read(frame), read(code)])).join('');
    const f = make('iframe', { title: card.name, srcdoc: `${page}\n</body></html>` });
    f.setAttribute('sandbox', 'allow-scripts');
    shown.set(f, card);
    return [f];
  }
  if (card instanceof Note) {
    const words = make('textarea', { value: card.text, ariaLabel: card.name }),
      came = make('p', { className: 'came' });
    words.addEventListener('input', () => card.write(words.value));
    card.drawn = () => {
      came.textContent = card.came;
      came.hidden = !card.came;
    };
    card.drawn();
    return [words, came];
  }
  if (card instanceof Button) {
    const press = make('button', { type: 'button', className: 'press', textContent: card.name });
    press.addEventListener('click', () => card.press());
    return [press];
  }
  if (card instanceof Slider) {
    const range = make('input', {
      type: 'range',
      min: card.low,
      max: card.high,
      step: card.step,
      ariaLabel: card.name,
    });
    range.value = card.value;
    range.addEventListener('input', () => card.set(Number(range.value)));
    return [range];
  }
  return [];
}

/** Put the board in an element, and start it. */
export async function show(board, stage) {
  const all = board.cards.map((c) => c.place),
    left = Math.min(...all.map((p) => p.x)),
    top = Math.min(...all.map((p) => p.y)),
    wide = Math.max(...all.map((p) => p.x + p.w)) - left,
    high = Math.max(...all.map((p) => p.y + p.h)) - top;
  const world = make('div', { className: 'world' });
  await Promise.all(
    board.cards.map(async (card) => {
      const { x, y, w, h } = card.place;
      card.pane = make('section', { ariaLabel: card.name }, make('h2', { textContent: card.name }));
      if (card.colour) card.pane.style.setProperty('--accent', card.colour);
      for (const [k, v] of Object.entries({ x: x - left, y: y - top, w, h }))
        card.pane.style.setProperty(`--${k}`, `${v}px`);
      card.pane.append(...(await faceOf(card)));
    }),
  );
  world.append(...board.cards.map((c) => c.pane));
  stage.append(world);
  const fit = () => {
    const k = Math.min(1, stage.clientWidth / wide);
    world.style.setProperty('--k', k);
    world.style.setProperty('--high', `${high * k}px`);
  };
  fit();
  addEventListener('resize', fit);
  board.start();
  keepGoing(board);
}

/** A browser stops drawing in a frame that's out of sight. One whose work goes on to a card in sight is asked for each next picture instead. */
function keepGoing(board) {
  const seen = new Set(board.cards.map((c) => c.pane)),
    custom = board.cards.filter((c) => c instanceof HetuCard);
  let needed = new Set();
  const look = () => {
    needed = board.before(board.cards.filter((c) => seen.has(c.pane)));
    for (const c of custom) {
      const rests = !seen.has(c.pane);
      if (c.wire && !!c.rests !== rests) c.tell({ rest: (c.rests = rests) });
    }
  };
  const watch = new IntersectionObserver((list) => {
    for (const e of list)
      if (e.isIntersecting) seen.add(e.target);
      else seen.delete(e.target);
    look();
  });
  for (const c of board.cards) watch.observe(c.pane);
  setInterval(() => {
    const now = performance.now();
    if (document.hidden) return;
    for (const c of custom) {
      if (!c.rests || !needed.has(c) || (!c.gave && now - (c.askedAt ?? 0) < 250)) continue;
      Object.assign(c, { askedAt: now, gave: false });
      if (c.slow) c.tell({ beat: true });
      c.tell({ frame: true });
    }
  }, 33);
}
