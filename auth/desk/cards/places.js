// The Picture boxes card (app 'places'): what goes where in a picture, as boxes drawn on it. The pictures plugged into it go on with the boxes, by one
// cord, to the Picture card it's plugged into. The boxes are kept in the board (places-rules.js), so undo and versions have them. This draws them, and
// takes the drawing.
import {
  LEAST,
  MOST_BOXES,
  MOST_NAME,
  MOST_WORDS,
  SHAPES,
  behindOf,
  doing,
  isCrowded,
  isSmall,
  nameOf,
} from './places-rules.js';
import { startIn } from '../shared/typing.js';
import { tagPlaces } from './places-tags.js';

const PULL = 5, // pixels before a press is a drag
  ROOM = 8; // around the picture, for the corners of a box at its edge
const within = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const KEYS = { ArrowUp: [-10, 0], ArrowDown: [10, 0], ArrowLeft: [0, -10], ArrowRight: [0, 10] };
const SAYS = { goes: 'Taken out', moves: 'Moved', stays: 'Stays' };
const CORNERS = ['top left', 'top right', 'bottom left', 'bottom right'];
const at = ([t, l, b, r]) => ({
  top: `${t / 10}%`,
  left: `${l / 10}%`,
  height: `${(b - t) / 10}%`,
  width: `${(r - l) / 10}%`,
});
const holds = ([t, l, b, r], [y, x]) => y >= t && y <= b && x >= l && x <= r;
const sizeOf = ([t, l, b, r]) => (b - t) * (r - l);
/** A box moved by this much, as far as it stays in the picture. */
const shifted = ([t, l, b, r], y, x) => {
  const dy = Math.round(within(y, -t, 1000 - b)),
    dx = Math.round(within(x, -l, 1000 - r));
  return [t + dy, l + dx, b + dy, r + dx];
};

/** pane(id), set(id, change): the card. shape(id): the shape of the picture that's made. pictures(id): those plugged in, [{ id, title, own: whether a Picture card made it, src: its address, or a canvas, or '' }]. */
export function makePlaces({ el, fill, iconButton }, { pane, set, shape, pictures }) {
  const views = new Set();
  function view(first) {
    const id = first.id;
    let list = [], // the boxes as they show: a copy while one is dragged
      on = -1,
      ratio = 1,
      shown = null,
      laid = '',
      pull = null;
    const drawn = []; // a box keeps its parts for as long as it's there, so a finger on one keeps hold of it
    const now = () => pane(id) || first,
      chosen = () => list[on],
      ids = () => pictures(id).map((x) => x.id),
      back = () => pictures(id).find((x) => x.id === behindOf(now(), ids())) || null;
    /** Change the boxes, and keep them. */
    const put = (boxes) => {
      set(id, { boxes: boxes.length ? boxes : undefined });
      list = structuredClone(now().boxes || []);
      if (on >= list.length) on = -1;
      draw();
    };
    const change = (what) => put(list.map((b, i) => (i === on ? { ...b, ...what } : b)));

    // ---------- the picture and its boxes ----------
    const picture = el('div', { class: 'places-back' }),
      boxes = el('div'),
      empty = el('p', { class: 'card-off card-fade' }, 'Drag to draw a box.'),
      paper = el('div', { class: 'places-paper' }, picture, boxes, empty),
      stage = el('div', { class: 'places-stage' }, paper);
    function fit() {
      const w = stage.clientWidth - 2 * ROOM,
        h = stage.clientHeight - 2 * ROOM,
        wide = Math.max(40, Math.min(w, h * ratio)),
        high = wide / ratio;
      Object.assign(paper.style, {
        width: `${wide}px`,
        height: `${high}px`,
        left: `${(w - wide) / 2 + ROOM}px`,
        top: `${(h - high) / 2 + ROOM}px`,
      });
      drawTags();
    }
    const sized = (w, h) => {
      if (w && h) ratio = w / h;
      fit();
    };
    function drawBack() {
      const x = back(),
        src = x?.src || '';
      if (!src) ratio = SHAPES[shape(id)];
      if (src === shown) return fit();
      shown = src;
      if (typeof src !== 'string') {
        // What a Capture card froze is on a canvas of the desk's own, so this one gets a copy.
        const copy = el('canvas', { width: src.width, height: src.height });
        copy.getContext('2d').drawImage(src, 0, 0);
        fill(picture, copy);
        return sized(src.width, src.height);
      }
      fill(
        picture,
        src
          ? el('img', {
              src,
              alt: `The picture of ${x.title}`,
              draggable: 'false',
              onload: (e) => shown === src && (sized(e.target.naturalWidth, e.target.naturalHeight), drawBoxes()),
              onerror: (e) => e.target.remove(),
            })
          : null,
      );
      fit();
    }
    function made(i) {
      const was = el('div', { class: 'places-was', hidden: true }),
        tag = el('button', { type: 'button', class: 'places-tag', 'data-box': String(i) }),
        box = el(
          'div',
          { class: 'places-box' },
          CORNERS.map((c) => el('span', { class: `places-corner ${c}` })),
        );
      boxes.append(was, box, tag);
      return { was, tag, box };
    }
    function drawBoxes() {
      while (drawn.length > list.length) for (const node of Object.values(drawn.pop())) node.remove();
      list.forEach((b, i) => {
        const { was, tag, box } = (drawn[i] ||= made(i)),
          what = doing(b);
        box.className = `places-box${i === on ? ' on' : ''}${what === 'goes' ? ' places-out' : ''}`;
        Object.assign(box.style, at(b.box), { background: '' });
        was.hidden = what !== 'moves';
        // So is what comes from another picture.
        const other = b.what === 'from' && pictures(id).find((x) => x.id === b.from)?.src;
        if (other && typeof other === 'string') box.style.background = `url("${other}") center / contain no-repeat`;
        if (what === 'moves') {
          Object.assign(was.style, at(b.was));
          // What moves is seen where it goes.
          const [t, l, z, r] = b.was,
            [h, w] = [z - t, r - l],
            part = (a, size) => (size < 1000 ? (a / (1000 - size)) * 100 : 0);
          if (shown && typeof shown === 'string')
            box.style.background = `url("${shown}") ${part(l, w)}% ${part(t, h)}% / ${1e5 / w}% ${1e5 / h}% border-box`;
        }
        tag.className = `places-tag${i === on ? ' on' : ''}${what === 'goes' ? ' places-out' : ''}`;
        tag.textContent = nameOf(b, i);
        tag.style.maxWidth = `max(${(b.box[3] - b.box[1]) / 10}cqw, 4.5rem)`;
        tag.setAttribute('aria-pressed', String(i === on));
      });
      empty.hidden = !!list.length || !!back();
      drawTags();
    }
    /** The names, none on another. While a box is dragged only its own goes along, so the rest hold still. */
    function drawTags() {
      const w = paper.clientWidth,
        h = paper.clientHeight;
      if (!w || drawn.length !== list.length) return;
      const all = list.map(({ box: [t, l, b, r] }, i) => ({
        x: (l * w) / 1000,
        y: (t * h) / 1000,
        w: ((r - l) * w) / 1000,
        h: ((b - t) * h) / 1000,
        tag: { w: drawn[i].tag.offsetWidth, h: drawn[i].tag.offsetHeight },
      }));
      tagPlaces(all, { w, h }, on).forEach(({ x, y }, i) => {
        if (!pull?.going || i === on) Object.assign(drawn[i].tag.style, { left: `${x}px`, top: `${y}px` });
      });
    }

    // ---------- beside it: which boxes there are, and what the chosen one says ----------
    const rows = el('div', { class: 'card-pick places-list' });
    const typed = (key, node) => {
      node.addEventListener('keydown', (e) => e.stopPropagation());
      node.addEventListener('input', () => change({ [key]: node.value || undefined }));
      return node;
    };
    const name = typed(
        'name',
        el('input', { 'aria-label': 'Name', placeholder: 'Name', maxlength: String(MOST_NAME) }),
      ),
      words = typed(
        'words',
        el('textarea', {
          'aria-label': 'What goes here',
          placeholder: 'What goes here',
          maxlength: String(MOST_WORDS),
          rows: '2',
        }),
      );
    const what = el('select', {
      'aria-label': 'What happens here',
      onchange: () => {
        const [is, from] = what.value.split(' ');
        change({ what: is === 'new' ? undefined : is, from, was: undefined });
      },
    });
    const none = el('p', { class: 'card-off places-none' }),
      form = el('div', { class: 'places-form' }, name, el('div', { class: 'card-field' }, what), words);
    const side = el('div', { class: 'places-side' }, rows, none, form);
    const behind = el('select', { onchange: () => set(id, { behind: behind.value }) || draw() }),
      frame = el('select', { onchange: () => set(id, { frame: frame.value }) || draw() }),
      shapes = el('label', {}, el('span', {}, 'Shape'), frame),
      more = el('div', { class: 'card-more', hidden: true }, el('label', {}, el('span', {}, 'Behind'), behind), shapes);
    fill(
      frame,
      ['Square', 'Wide', 'Tall'].map((x) => el('option', { value: x.toLowerCase() }, x)),
    );
    const add = iconButton('plus', 'Add a box', () => {
        const n = 300 + (list.length % 5) * 60;
        fresh([n, n, n + 300, n + 300]);
        startIn(name);
      }),
      drop = iconButton('trash', 'Delete this box', remove),
      tune = iconButton('tune', 'Settings', () => {
        more.hidden = !more.hidden;
        tune.setAttribute('aria-expanded', String(!more.hidden));
      }),
      said = el('span', { class: 'card-said', role: 'status' });
    tune.setAttribute('aria-expanded', 'false');
    /** The choices of a select, made again only when they're others: not while its list is open. */
    function choices(node, all, value) {
      const key = JSON.stringify(all);
      if (node.key !== key) {
        node.key = key;
        fill(
          node,
          all.map(([v, label]) => el('option', { value: v }, label)),
        );
      }
      if (node.value !== value) node.value = value;
    }
    function drawSide() {
      const all = pictures(id),
        on_ = back(),
        b = chosen(),
        others = all.filter((x) => x !== on_ && x.id !== on_?.id);
      const key = JSON.stringify([list.map((x, i) => [nameOf(x, i), doing(x), x.words]), on]);
      if (key !== laid) {
        laid = key;
        const held = rows.contains(document.activeElement);
        fill(
          rows,
          list.map((x, i) =>
            el(
              'button',
              { type: 'button', 'aria-pressed': String(i === on), onclick: () => pick(i) },
              el('span', {}, nameOf(x, i)),
              el('small', {}, SAYS[doing(x)] || x.words || 'No words yet'),
            ),
          ),
        );
        if (held) rows.children[on]?.focus({ preventScroll: true });
      }
      const is = !b ? 'new' : b.what === 'from' ? `from ${b.from || ''}` : b.what || 'new',
        ways = [
          ['new', 'New'],
          ...(on_
            ? [
                ['stays', b && doing(b) === 'moves' ? 'Moves' : 'Stays'],
                ['goes', 'Take out'],
              ]
            : []),
          ...others.map((x) => [`from ${x.id}`, `From ${x.title}`]),
        ];
      // What it was set to, when that picture isn't plugged in any more.
      if (!ways.some(([v]) => v === is))
        ways.push([is, b.what === 'from' ? 'From a picture that’s gone' : 'In a picture']);
      choices(what, ways, is);
      for (const [node, key] of [
        [name, 'name'],
        [words, 'words'],
      ]) {
        if (document.activeElement !== node || !b) node.value = b?.[key] || '';
        node.disabled = !b;
      }
      what.disabled = drop.disabled = !b;
      side.classList.toggle('places-idle', !b);
      rows.hidden = !list.length;
      none.hidden = !!list.length;
      none.textContent = on_
        ? 'Drag on the picture to draw a box, then say here what goes in it.'
        : 'Then say here what goes in it.';
      add.disabled = list.length >= MOST_BOXES;
      choices(behind, [['none', 'Empty frame'], ...all.map((x) => [x.id, x.title])], on_?.id || 'none');
      frame.value = shape(id);
      shapes.hidden = !!on_?.own; // the new picture has the shape of that one
      reach();
      say();
    }
    /** The chosen row in sight. By its own list alone: scrollIntoView would move the board too. */
    function reach() {
      const row = rows.children[on];
      if (!row) return;
      const top = row.offsetTop;
      rows.scrollTop = Math.min(top, Math.max(rows.scrollTop, top + row.offsetHeight - rows.clientHeight));
    }
    function say() {
      const b = chosen(),
        n = list.length;
      said.textContent =
        b && isSmall(b)
          ? 'Small: may be left out'
          : b && isCrowded(b, list)
            ? 'Overlapped: may shift'
            : n >= MOST_BOXES
              ? `${n} boxes, the most`
              : n
                ? `${n} box${n === 1 ? '' : 'es'}`
                : '';
    }

    // ---------- drawing ----------
    function pick(i) {
      on = i;
      draw();
    }
    function fresh(box) {
      on = list.length;
      put([...list, { box }]);
    }
    function remove() {
      if (!chosen()) return;
      const rest = list.filter((_, i) => i !== on);
      on = -1;
      put(rest);
    }
    const spot = (e) => {
      const r = paper.getBoundingClientRect();
      return [
        within(((e.clientY - r.top) / r.height) * 1000, 0, 1000),
        within(((e.clientX - r.left) / r.width) * 1000, 0, 1000),
      ];
    };
    /** The corner of a box under a press: which of its numbers go with it. */
    function cornerAt(box, [y, x], near) {
      const r = paper.getBoundingClientRect();
      return [
        [0, 1],
        [0, 3],
        [2, 1],
        [2, 3],
      ].find(
        ([i, j]) => (Math.abs(box[i] - y) * r.height) / 1000 < near && (Math.abs(box[j] - x) * r.width) / 1000 < near,
      );
    }
    // A drag on the chosen box moves it, on its corner sizes it, by its name moves any, and anywhere else draws a new one. A tap chooses.
    paper.addEventListener('pointerdown', (e) => {
      if (e.button || pull) return;
      e.preventDefault();
      if (document.activeElement !== document.body) document.activeElement?.blur?.();
      const p = spot(e),
        tag = e.target.closest?.('.places-tag');
      let how = 'draw',
        corner;
      if (tag) {
        pick(Number(tag.dataset.box));
        how = 'move';
      } else if (chosen()) {
        corner = cornerAt(chosen().box, p, e.pointerType === 'mouse' ? 9 : 20);
        how = corner ? 'size' : holds(chosen().box, p) ? 'move' : 'draw';
      }
      if (how === 'draw' && list.length >= MOST_BOXES) how = 'full';
      pull = {
        how,
        corner,
        tag: !!tag,
        from: p,
        x: e.clientX,
        y: e.clientY,
        was: chosen()?.box,
        id: e.pointerId,
        going: false,
      };
      paper.setPointerCapture(e.pointerId);
    });
    paper.addEventListener('pointermove', (e) => {
      if (pull?.id !== e.pointerId || pull.how === 'full') return;
      const p = spot(e),
        { from, was, corner } = pull;
      if (!pull.going) {
        if (Math.hypot(e.clientX - pull.x, e.clientY - pull.y) < PULL) return;
        pull.going = true;
        if (pull.how === 'draw') on = list.push({ box: [0, 0, 0, 0] }) - 1;
        else if (pull.how === 'move' && chosen().what === 'stays') chosen().was ||= was;
      }
      const b = chosen();
      if (pull.how === 'move') b.box = shifted(was, p[0] - from[0], p[1] - from[1]);
      else if (pull.how === 'draw')
        b.box = [Math.min(p[0], from[0]), Math.min(p[1], from[1]), Math.max(p[0], from[0]), Math.max(p[1], from[1])];
      else {
        const [i, j] = corner,
          box = [...was];
        box[i] = i ? Math.max(p[0], box[0] + LEAST) : Math.min(p[0], box[2] - LEAST);
        box[j] = j === 3 ? Math.max(p[1], box[1] + LEAST) : Math.min(p[1], box[3] - LEAST);
        b.box = box;
      }
      b.box = b.box.map(Math.round);
      drawBoxes();
      say();
    });
    function letGo(e) {
      if (pull?.id !== e.pointerId) return;
      const { how, going, tag, from } = pull;
      pull = null;
      if (going) {
        const b = chosen();
        if (
          e.type === 'pointercancel' ||
          (how === 'draw' && Math.min(b.box[2] - b.box[0], b.box[3] - b.box[1]) < LEAST)
        ) {
          if (how === 'draw') on = -1;
          return show();
        }
        if (how === 'size' && b.was) delete b.was; // a new size is a better outline, and no move
        put(list);
        if (how === 'draw') startIn(name);
      } else if (!tag && e.type !== 'pointercancel') {
        // The smallest box there, and with another tap the one under it.
        const under = list
            .map((b, i) => [i, b.box])
            .filter(([, box]) => holds(box, from))
            .sort((a, b) => sizeOf(a[1]) - sizeOf(b[1]))
            .map(([i]) => i),
          i = under.indexOf(on);
        pick(under[i + 1] ?? -1);
      }
    }
    paper.addEventListener('pointerup', letGo);
    paper.addEventListener('pointercancel', letGo);
    boxes.addEventListener('focusin', (e) => {
      const i = Number(e.target.dataset?.box);
      if (!pull && i !== on && e.target.matches('.places-tag:focus-visible')) pick(i);
    });
    boxes.addEventListener('keydown', (e) => {
      const b = chosen(),
        step = KEYS[e.key];
      if (!b || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Delete' || e.key === 'Backspace') remove();
      else if (step) change({ box: shifted(b.box, ...step), ...(b.what === 'stays' ? { was: b.was || b.box } : {}) });
      else return;
      e.preventDefault();
      e.stopPropagation();
    });

    function draw() {
      drawBack();
      drawBoxes();
      drawSide();
    }
    /** The card, or what's plugged into it, may be another now. */
    function show() {
      if (pull) return;
      list = structuredClone(now().boxes || []);
      if (on >= list.length) on = -1;
      draw();
    }
    const root = el(
      'div',
      { class: 'card-root places-card' },
      el('div', { class: 'card-look full' }, stage, side),
      more,
      el('div', { class: 'card-bar' }, add, drop, tune, said),
    );
    new ResizeObserver(fit).observe(stage);
    new ResizeObserver(reach).observe(rows);
    views.add({ root, show });
    show();
    return root;
  }
  let seen = false;
  return {
    view,
    show: () => {
      for (const v of views)
        if (v.root.isConnected) v.show();
        else if (seen) views.delete(v);
      seen = true;
    },
  };
}
