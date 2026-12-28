// Marking up a picture before it goes into a card's chat (talks.js): a pen, an arrow, a box and words, over a picture of the card or one that was
// added. The marks stay apart from the picture until it's sent, so a picture that's opened again can have them undone.
import { guardDialog } from '../shared/leaf.js';
import { fadeAway } from '../shared/fading.js';
import { showWindow } from '../shared/typing.js';

const RED = '#e5232e',
  EDGE = '#fff',
  SIDE = 2000,
  LEAST = 4; // px a hand has to go for an arrow or a box
const TOOLS = [
  ['pen', 'pencil', 'Pen'],
  ['arrow', 'next', 'Arrow'],
  ['box', 'square', 'Box'],
  ['text', 'letters', 'Words'],
];

/** Draw one mark: { tool, at: [[x, y], …], size, words }, in dots of the picture. size: how many of them one px of the screen was as it was made. */
function draw(g, m) {
  const [from] = m.at,
    to = m.at.at(-1),
    line = (width, colour) => {
      g.lineWidth = width * m.size;
      g.strokeStyle = colour;
      g.stroke();
    };
  g.save();
  g.lineCap = g.lineJoin = 'round';
  if (m.tool === 'text') {
    g.font = `600 ${18 * m.size}px system-ui, sans-serif`;
    g.textBaseline = 'middle';
    g.lineWidth = 4 * m.size;
    g.strokeStyle = EDGE;
    g.fillStyle = RED;
    g.strokeText(m.words, ...from);
    g.fillText(m.words, ...from);
    g.restore();
    return;
  }
  g.beginPath();
  if (m.tool === 'box')
    g.rect(Math.min(from[0], to[0]), Math.min(from[1], to[1]), Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1]));
  else {
    g.moveTo(...from);
    if (m.tool === 'pen') for (const p of m.at.length > 1 ? m.at.slice(1) : [from]) g.lineTo(...p);
    else {
      const turn = Math.atan2(to[1] - from[1], to[0] - from[0]),
        head = Math.min(16 * m.size, Math.hypot(to[0] - from[0], to[1] - from[1]) / 2),
        side = (a) => [to[0] - head * Math.cos(turn + a), to[1] - head * Math.sin(turn + a)];
      g.lineTo(...to);
      g.moveTo(...side(0.5));
      g.lineTo(...to);
      g.lineTo(...side(-0.5));
    }
  }
  line(6, EDGE);
  line(3, RED);
  g.restore();
}
/** The picture with its marks, as a PNG. */
function joined(canvas) {
  return new Promise((done) => {
    canvas.toBlob(done, 'image/png');
  });
}

/**
 * Show a picture to mark up. base: the picture as a Blob, marks: those it has already, name: what it's of, save: the word on the button.
 * Answers { base, marks, blob }, blob being the picture with its marks, or null when it was closed.
 */
export async function markUp({ el, iconButton }, { base, marks: had = [], name, save }) {
  const picture = await createImageBitmap(base),
    marks = [...had],
    canvas = el('canvas', { width: picture.width, height: picture.height, role: 'img', 'aria-label': name }),
    g = canvas.getContext('2d');
  let tool = 'pen',
    now = null, // the mark under the hand
    hand = null,
    writing = null;
  const show = () => {
    g.drawImage(picture, 0, 0);
    for (const m of now ? [...marks, now] : marks) draw(g, m);
    undo.disabled = !marks.length;
  };
  const undo = iconButton('undo', 'Undo', () => {
    marks.pop();
    show();
  });
  const tools = TOOLS.map(([key, icon, label]) =>
    iconButton(icon, label, () => choose(key), { 'data-tool': key, 'aria-pressed': String(key === tool) }),
  );
  function choose(key) {
    written();
    tool = key;
    for (const b of tools) b.setAttribute('aria-pressed', String(b.dataset.tool === key));
  }
  /** Where the hand is, in dots of the picture, and how many of those one px is. */
  const spot = (e) => {
    const r = canvas.getBoundingClientRect(),
      size = canvas.width / r.width;
    return {
      at: [(e.clientX - r.left) * size, (e.clientY - r.top) * size],
      size,
      px: [e.clientX - r.left, e.clientY - r.top],
    };
  };
  const stage = el('div', { class: 'mark-stage' }, canvas);

  // ---------- words, typed where they go ----------
  function write({ at, size, px }) {
    const field = el('input', {
      class: 'mark-words',
      maxlength: '80',
      'aria-label': 'Words on the picture',
      enterkeyhint: 'done',
    });
    field.style.left = `${px[0]}px`;
    field.style.top = `${px[1]}px`;
    field.style.maxWidth = `${canvas.getBoundingClientRect().width - px[0]}px`;
    field.addEventListener('keydown', (e) => {
      if (e.isComposing || !['Enter', 'Escape'].includes(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') field.value = '';
      written();
    });
    field.addEventListener('blur', () => written());
    writing = { field, at, size };
    stage.append(field);
    field.focus({ preventScroll: true });
  }
  function written() {
    if (!writing) return;
    const { field, at, size } = writing,
      words = field.value.trim();
    writing = null; // taking the field off blurs it, which comes here again
    field.remove();
    if (words) marks.push({ tool: 'text', at: [at], size, words });
    show();
  }

  // ---------- the hand ----------
  canvas.addEventListener('pointerdown', (e) => {
    if (hand !== null || e.button) return;
    e.preventDefault();
    const s = spot(e);
    if (writing) return written();
    if (tool === 'text') return write(s);
    hand = e.pointerId;
    canvas.setPointerCapture(hand);
    now = { tool, at: [s.at], size: s.size };
    show();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== hand) return;
    const all = tool === 'pen' ? e.getCoalescedEvents?.() || [] : [];
    for (const x of all.length ? all : [e]) {
      if (tool === 'pen') now.at.push(spot(x).at);
      else now.at[1] = spot(x).at;
    }
    show();
  });
  const lift = (keep) => (e) => {
    if (e.pointerId !== hand) return;
    const m = now,
      far = Math.hypot(m.at.at(-1)[0] - m.at[0][0], m.at.at(-1)[1] - m.at[0][1]) >= LEAST * m.size;
    hand = now = null;
    if (keep && (m.tool === 'pen' || far)) marks.push(m);
    show();
  };
  canvas.addEventListener('pointerup', lift(true));
  canvas.addEventListener('pointercancel', lift(false));

  return new Promise((done) => {
    const before = document.activeElement;
    let answer = null;
    const finish = async () => {
      written();
      add.disabled = true;
      const blob = await joined(canvas);
      add.disabled = false;
      if (!blob) return false;
      answer = { base, marks, blob };
      return true;
    };
    const add = el(
      'button',
      {
        type: 'button',
        class: 'card-go',
        onclick: async () => {
          if (await finish()) dialog.close();
        },
      },
      save,
    );
    const changed = () =>
      !answer && (marks.length !== had.length || marks.some((m, i) => m !== had[i]) || !!writing?.field.value.trim());
    const dialog = el(
      'dialog',
      { class: 'connect marking', 'aria-label': `Mark up: ${name}` },
      el(
        'header',
        {},
        el('h2', {}, name),
        iconButton('close', 'Close', () => leave()),
      ),
      stage,
      el(
        'div',
        { class: 'mark-bar' },
        el('div', { class: 'mark-tools', role: 'group', 'aria-label': 'Mark with' }, tools),
        undo,
        add,
      ),
    );
    const leave = guardDialog({ el, iconButton }, dialog, () =>
      changed() ? { title: 'Keep your marks?', text: 'Without that, they’re gone.', save, go: finish } : null,
    );
    dialog.addEventListener('keydown', (e) => {
      e.stopPropagation(); // on the board these keys mean something else
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !writing) {
        e.preventDefault();
        if (!undo.disabled) undo.click();
      }
    });
    dialog.addEventListener('close', () => {
      fadeAway(dialog);
      picture.close();
      if (before?.isConnected) before.focus({ preventScroll: true });
      done(answer);
    });
    document.body.append(dialog);
    show();
    showWindow(dialog);
    tools[0].focus({ preventScroll: true });
  });
}

/**
 * The camera of a chat, in its field's + (talk-add.js). room(): why no picture can be added now, or ''. name(): the card's. shoot(): a picture of it as it looks now, as a Blob, or null.
 * tell(words, bad): said under the field. bring(files, { of, instead }): puts it in the message: of is what it was made from, instead the one whose place it takes.
 * Answers { take(): a picture of the card, to mark up, mark(what, instead) }.
 */
export function makeMarker(h, { room, name, shoot, tell, bring }) {
  async function mark(what, instead = null) {
    const plain = what.name.replace(/\.[^.]*$/, ''),
      got = await markUp(h, { ...what, name: plain, save: instead ? 'Save' : 'Attach' }).catch(() => {
        tell('That picture can’t be marked up here.', true);
      });
    if (got) await bring([new File([got.blob], `${plain}.png`, { type: 'image/png' })], { of: got, instead });
  }
  async function take() {
    const no = room();
    tell(no, true);
    if (no) return;
    const base = await shoot().catch(() => null);
    if (base) await mark({ base, name: name() });
    else tell('This card can’t be drawn here. Paste a screenshot of it, and press that to mark it up.', true);
  }
  return { take, mark };
}

/** A picture as the chat takes it: a JPEG no longer than SIDE, drawn anew, so nothing in its file says where it was taken. Any other file stays as it is. */
export async function ready(file) {
  if (!(/^image\/(?!svg)/.test(file.type) || /\.hei[cf]$/i.test(file.name))) return file;
  const bits = await createImageBitmap(file).catch(() => null);
  if (!bits) throw new Error(`This browser can’t read ${file.name}. Add it as a JPEG or PNG.`);
  const by = Math.min(1, SIDE / Math.max(bits.width, bits.height)),
    c = document.createElement('canvas'),
    at = c.getContext('2d');
  c.width = Math.max(1, Math.round(bits.width * by));
  c.height = Math.max(1, Math.round(bits.height * by));
  at.fillStyle = '#fff';
  at.fillRect(0, 0, c.width, c.height);
  at.drawImage(bits, 0, 0, c.width, c.height);
  bits.close();
  const jpeg = await new Promise((done) => c.toBlob(done, 'image/jpeg', 0.88));
  if (!jpeg) throw new Error(`${file.name} couldn’t be added.`);
  return new File([jpeg], `${file.name.replace(/\.[^.]*$/, '') || 'picture'}.jpg`, { type: 'image/jpeg' });
}
