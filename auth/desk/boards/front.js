// The front of a stack on the page: the sliders, buttons and text fields on it, and the panel to choose what shows. What a front is,
// and how it's kept, is in front-rules.js; the whole cards on it are the cards themselves, put in their places by desk.js.
//
// A control here isn't a copy with a life of its own: it shows what its card has and changes that. So a cord into the card's control
// takes it from the hand here too, a sensitive card asks first (guardLocked in desk.js, by data-piece-of), and a button presses the card's own.
import { limitsOf, sliderAt } from '../cards/number-rules.js';
import { isPlain, wordsOf as dialWords } from '../cards/dial-rules.js';
import { makeLies } from './front-over.js';
import { MAX_NAME, MAX_ROWS, movedPiece, pieceKey, pieceWith, withPiece, withoutPiece } from './front-rules.js';
import { cornersOf } from './folder.js';
import { blanksIn } from '../agents/blanks.js';
import { fieldOf, onFront, readBlank, writtenField } from '../agents/field-rules.js';
import { KNOBS, knobsOf, says } from '../sound/synth-rules.js';
import { goWith } from '../cards/dress.js';
import { fadeAway } from '../shared/fading.js';
import { startIn } from '../shared/typing.js';

const ON_TOP = new Set(['tune', 'cutoff', 'level']),
  VALUES = { slider: 'Level', wave: 'Speed', mic: 'Sensitivity' };
const percent = (n) => `${Math.round(n * 100)}%`,
  up = (word) => word[0].toUpperCase() + word.slice(1);
const inPort = (name) => (ON_TOP.has(name) ? name : `at-${name}`),
  own = (control) => control.replace(/^at-/, '');

/** The prompt with what a placeholder says by itself changed, everywhere it is. What would end the placeholder is left out. */
export function refilled(text, name, value) {
  const says = String(value)
    .replace(/[{}\n]/g, ' ')
    .trim()
    .slice(0, 200);
  let out = '',
    at = 0;
  for (const b of blanksIn(text))
    if (b.name === name) {
      out += `${text.slice(at, b.from)}{{${name}${says ? `: ${says}` : ''}}}`;
      at = b.to;
    }
  return out + text.slice(at);
}

/**
 * h: the desk's helpers. pane(id), node(id): a card and its element. title(id): its name. controls(p): its sliders and pads with sockets.
 * fed(id, control): whether a cord moves it, number(id, control): the number that cord brings. change(id, fields): keep something with a card.
 * made, synth: the custom cards and the synth cards, for what's inside them.
 * For the panel: boxes(p), what shows where now; cards(p); faces(p): { in, out } as facesOf gives; word(face, side); set(p, change); scale(p): how
 * big the board is drawn; may(cards): asks the check for the sensitive ones among them, and answers whether to go on; phone().
 */
export function makeFront({ el, fill, icon, iconButton, driven }, desk) {
  const live = new Set(),
    drawn = new WeakMap();
  let looping = false;

  // ---------- the controls ----------
  /** The card's own button that a trigger on the front presses. A Button card's is in its code (basics/button.html). */
  const goOf = (id) =>
    desk.node(id)?.querySelector(desk.pane(id)?.app === 'button' ? '.card-press' : '.card-bar .card-go');
  const wordsOf = (b) => b.getAttribute('aria-label') || b.textContent.trim();
  /** Every control a card has for a front: [{ control, type, label }]. */
  function controlsOf(p) {
    if (!p || p.empty) return [];
    if (VALUES[p.app]) return [{ control: 'at-value', type: 'number', label: VALUES[p.app] }];
    if (KNOBS[p.app])
      return Object.keys(KNOBS[p.app])
        .filter((k) => !k.endsWith('Bend'))
        .map((k) => ({ control: inPort(k), type: 'number', label: k === 'level' ? 'Volume' : up(k) }));
    if (['ai', 'paint'].includes(p.app))
      return [
        ...(p.blanks || [])
          .filter((b) => onFront(fieldOf(p, b.name)))
          .map((b) => ({ control: `at-${b.port}`, type: onFront(fieldOf(p, b.name)), label: up(b.name) })),
        { control: 'at-ask', type: 'text', label: 'Prompt' },
        { control: 'at-go', type: 'trigger', label: p.app === 'ai' ? 'Run' : 'Make' },
      ];
    if (p.app === 'button') return [{ control: 'at-go', type: 'trigger', label: 'Press' }];
    return [...desk.controls(p), ...(p.app === 'made' ? desk.made.here?.fields(p.id) || [] : [])]
      .filter((c) => c.type !== 'list')
      .map((c) => ({ control: c.name, type: c.type, label: c.label }));
  }
  // A number holds its control only while one comes, as in the card itself.
  const comes = (id, control) => Number.isFinite(desk.number(id, control));
  /** One control as it is now: { value, says, fed, off, words }, or null while its card can't say. */
  function read({ card, control, type }) {
    const p = desk.pane(card);
    if (!p) return null;
    const fed = type === 'number' ? comes(card, control) : desk.fed(card, control),
      name = own(control);
    if (control === 'at-go') {
      const b = goOf(card);
      // A Button has only a sign on it, so on a front it says "Press", as in the list it was chosen from.
      return b ? { words: p.app === 'button' ? '' : wordsOf(b), off: b.disabled } : null;
    }
    if (['ai', 'paint'].includes(p.app)) {
      const box = desk.node(card)?.querySelector('textarea.ai-ask');
      if (!box) return null;
      if (name === 'ask') return { value: box.value, fed: box.readOnly, long: 4000 };
      const blank = p.blanks?.find((b) => b.port === name),
        plugged = !!blank && desk.fed(card, blank.port);
      return blank ? { ...readBlank(p, blank.name, box.value), fed: plugged || box.readOnly } : null;
    }
    if (p.app === 'slider') {
      const ends = limitsOf(p),
        n = sliderAt(p);
      return {
        value: (n - ends.low) / (ends.high - ends.low),
        says: isPlain(p) ? percent(n) : dialWords(p)(n),
        fed: false,
      };
    }
    if (VALUES[p.app]) {
      const into = p.app === 'wave' ? desk.number(card, 'speed') : null,
        n = Number.isFinite(into) ? Math.max(0, Math.min(1, into)) : Number.isFinite(p.value) ? p.value : 0.5;
      return { value: n, says: percent(n), fed: Number.isFinite(into) };
    }
    if (KNOBS[p.app]) {
      const n = desk.number(card, control) ?? knobsOf(p)[name];
      return n === undefined ? null : { value: n, says: says(p, name, n), fed };
    }
    if (type === 'trigger') return p.app === 'made' && !desk.made.here?.runs(card) ? null : { fed: false };
    const value = desk.made.here?.runs(card) ? desk.made.here.valueOf(card, control) : undefined;
    return value === undefined
      ? null
      : {
          value: desk.number(card, control) ?? value ?? (type === 'text' ? '' : 0.5),
          says: typeof value === 'number' ? percent(desk.number(card, control) ?? value) : '',
          fed,
          long: 4000,
        };
  }
  /** The hand moved it here: the card does it. */
  function write({ card, control, type }, value) {
    const p = desk.pane(card),
      name = own(control);
    if (!p) return;
    if (control === 'at-go') return goOf(card)?.click();
    if (['ai', 'paint'].includes(p.app)) {
      const box = desk.node(card)?.querySelector('textarea.ai-ask'),
        blank = p.blanks?.find((b) => b.port === name);
      if (!box || box.readOnly) return;
      const field = blank && fieldOf(p, blank.name);
      if (field) return desk.change(card, { fields: writtenField(p.fields, field, value) });
      box.value = name === 'ask' ? value : blank ? refilled(box.value, blank.name, value) : box.value;
      return void box.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (VALUES[p.app]) {
      if (p.app === 'slider') {
        const { low, high } = limitsOf(p);
        value = +(low + (high - low) * value).toFixed(6);
      }
      desk.change(card, { value });
      const input = desk.node(card)?.querySelector('.pane-body input[type="range"]');
      if (input && p.app !== 'slider') input.value = String(value); // a Slider card follows by itself, its number too (limits.js)
      return;
    }
    if (KNOBS[p.app]) return desk.change(card, { knobs: { ...p.knobs, [name]: value } });
    if (p.app === 'pads') return desk.synth.hit(card, Number(name));
    desk.made.here?.turn(card, control, type === 'trigger' ? undefined : value);
  }
  /** Leaving a field settles it, as leaving the card's own does. */
  const settled = (card) => desk.node(card)?.querySelector('textarea.ai-ask')?.dispatchEvent(new Event('blur'));

  /** A control for a front. It follows its card for as long as it's on the page. */
  function dial(x) {
    const p = desk.pane(x.card),
      called = () =>
        x.name || controlsOf(desk.pane(x.card)).find((c) => c.control === x.control)?.label || up(own(x.control)),
      name = called();
    // What it's called can come later, with its card's code or its prompt.
    const word = el('span', {}, name),
      naming = (field) => {
        const now = called(),
          its = controlsOf(desk.pane(x.card)).find((c) => c.control === x.control)?.label || up(own(x.control)),
          whose = `${desk.title(x.card)}: ${its}`;
        if (word.textContent !== now) word.textContent = now;
        // A front can come from someone else and call it anything, so it also says what it is.
        if (root.title !== whose) {
          root.title = whose;
          field.setAttribute('aria-label', now === its ? now : `${now} (${whose})`);
        }
      };
    const root = el('div', { class: `front-piece ${x.type}`, 'data-piece-of': x.card }),
      v = { root, seen: false };
    if (x.type === 'trigger') {
      const b = el(
        'button',
        { type: 'button', onclick: () => write(x) },
        word,
        x.control === 'at-go' && p?.app !== 'button' ? el('small', {}, desk.title(x.card)) : null,
      );
      root.append(b);
      root.title = desk.title(x.card);
      v.tick = () => {
        const now = read(x),
          says = now?.words || called();
        b.disabled = !now || !!now.off;
        if (word.textContent !== says) word.textContent = says;
      };
    } else if (x.type === 'number') {
      const input = el('input', {
          type: 'range',
          min: '0',
          max: '1',
          step: '0.001',
          'aria-label': name,
          oninput: () => {
            write(x, Number(input.value));
            v.tick();
          },
        }),
        out = el('output');
      root.append(el('label', {}, word, input, out));
      v.tick = () => {
        const now = read(x);
        naming(input);
        if (now && Math.abs(Number(input.value) - now.value) > 0.0008) input.value = String(now.value);
        const held = driven().show(input, x.card, VALUES[desk.pane(x.card)?.app] ? 'speed' : x.control);
        input.disabled = !now || held;
        const text = now?.says || '';
        if (out.textContent !== text) {
          if (out.firstChild) out.firstChild.data = text;
          else out.textContent = text;
          input.setAttribute('aria-valuetext', text);
        }
      };
    } else {
      const text = el('textarea', {
        rows: '1',
        'aria-label': name,
        oninput: () => write(x, text.value),
        onblur: () => {
          settled(x.card);
          v.tick();
        },
        onkeydown: (e) => e.stopPropagation(),
      });
      root.append(el('label', { class: 'card-field' }, word, text));
      v.tick = () => {
        const now = read(x);
        naming(text);
        text.readOnly = !now || !!now.fed;
        root.classList.toggle('fed', !!now?.fed);
        if (now?.long) text.maxLength = now.long;
        if (now && document.activeElement !== text && text.value !== now.value) text.value = now.value;
        text.placeholder = now?.fed ? 'Comes in by a cord' : '';
      };
    }
    v.tick();
    live.add(v);
    if (!looping) {
      looping = true;
      requestAnimationFrame(frame);
    }
    return root;
  }
  let turn = 0;
  function frame() {
    if (++turn % 4 === 0)
      for (const v of live) {
        if (v.root.isConnected) v.seen = true;
        else if (v.seen) {
          live.delete(v);
          continue;
        }
        v.tick();
      }
    looping = live.size > 0;
    if (looping) requestAnimationFrame(frame);
  }
  /** Some controls under each other, as the kit draws a card, for a row of the phone's column. */
  const strip = (list) =>
    el('div', { class: 'front-strip pane-body' }, el('div', { class: 'card-root' }, list.map(dial)));
  /** Put the controls of a front on its folder, each in its box under the bar. They're only made again when they're others. */
  function draw(node, boxes) {
    const list = boxes.filter((x) => x.control),
      key = JSON.stringify(list.map((x) => [x.card, x.control, x.type, x.name]));
    let d = drawn.get(node);
    if (!d || d.key !== key) {
      for (const e of d?.els || []) e.remove();
      d = {
        key,
        els: list.map((x) => {
          const e = strip([x]);
          e.classList.add('front-box');
          return e;
        }),
      };
      drawn.set(node, d);
      node.querySelector(':scope > .pane-body').after(...d.els);
    } // under the ports and the corner
    d.els.forEach((e, i) => {
      const b = list[i];
      Object.assign(e.style, { left: `${b.x}px`, top: `${b.y + 40}px`, width: `${b.w}px`, height: `${b.h}px` });
      e.classList.toggle('line-top', b.lineTop);
      e.classList.toggle('line-left', b.lineLeft);
      for (const c of ['end-left', 'end-right']) e.classList.toggle(c, cornersOf(boxes, b).includes(c));
    });
  }

  // ---------- choosing what shows ----------
  let open = null;
  const close = () => {
    const was = open;
    open = null;
    was?.end();
  };
  function choose(id, restore) {
    close();
    const opened = new Set(),
      overlay = el('div', { class: 'front-edit' }),
      mark = el('div', { class: 'front-mark', hidden: true });
    const now = () => desk.pane(id),
      rows = () => {
        const p = now(),
          r = desk.rows(p),
          b = desk.boxes(p);
        return r.length ? r : b.length ? [{ pieces: [{ card: b[0].card }] }] : [];
      };
    /** Keep these rows. One whole card alone needs no front: it's the card in the middle, as ever. */
    async function keep(next, touched = []) {
      if (!(await desk.may(touched))) return show();
      const p = now();
      if (!p) return;
      const first = next.flatMap((r) => r.pieces).find((x) => !x.control),
        all = next.flatMap((r) => r.pieces),
        plain = all.length === 1 && first && !first.show && !first.sheet;
      desk.set(p, { front: all.length && !plain ? next : undefined, view: first ? first.card : 'none' });
      show();
    }
    const list = el('div', { class: 'front-list' }),
      head = el('h2', {}, 'What shows when it’s closed'),
      done = el(
        'button',
        {
          type: 'button',
          class: 'front-done',
          onclick: () => {
            close();
            restore?.focus?.({ preventScroll: true });
          },
        },
        'Done',
      );
    const panel = el(
      'div',
      {
        class: 'front-panel',
        role: 'dialog',
        'aria-label': 'What shows when it’s closed',
        onkeydown: (e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            done.click();
          }
          e.stopPropagation();
        },
      },
      el('header', {}, head),
      list,
      el('footer', {}, done),
    );
    const tick = (on, label, change, more = {}) =>
      el('input', { type: 'checkbox', checked: on, 'aria-label': label, onchange: change, ...more });
    const naming = (value, plain, label, keepIt) =>
      el('input', {
        'data-back': `name ${label}`,
        type: 'text',
        class: 'front-name',
        value,
        placeholder: plain,
        maxlength: String(MAX_NAME),
        'aria-label': label,
        onchange: (e) => keepIt(e.target.value.trim() || undefined),
      });

    const lies = makeLies({ el, desk, now, rows });
    function cardRow(c) {
      const r = rows(),
        all = r.flatMap((x) => x.pieces),
        whole = all.find((x) => x.card === c.id && !x.control),
        its = controlsOf(c),
        chosen = its.filter((k) => all.some((x) => x.card === c.id && x.control === k.control));
      const full = r.length >= MAX_ROWS && r.at(-1).pieces.length >= 3,
        spread = opened.has(c.id) || chosen.length > 0,
        title = desk.title(c.id);
      const way =
        whole && desk.plain(c)
          ? el(
              'select',
              {
                'data-back': `way ${c.id}`,
                'aria-label': `How ${title} shows`,
                onchange: (e) => keep(pieceWith(rows(), c.id, { show: e.target.value || undefined }), [c.id]),
              },
              el('option', { value: '' }, 'Whole card'),
              el(
                'option',
                { value: 'look', selected: whole.show === 'look' },
                c.app === 'paint' ? 'Only the picture' : 'Without buttons',
              ),
            )
          : null;
      const { on, over } = lies(c, whole, keep);
      const more = its.length
        ? iconButton(
            'tune',
            spread ? 'Hide its controls' : 'Show its controls',
            () => {
              if (!opened.delete(c.id)) opened.add(c.id);
              show(`more ${c.id}`);
            },
            { 'aria-expanded': String(spread), 'data-back': `more ${c.id}`, disabled: chosen.length > 0 },
          )
        : null;
      return [
        el(
          'div',
          { class: `front-row${whole || on ? '' : ' off'}` },
          el(
            'label',
            {},
            tick(
              !!(whole || on),
              title,
              () => keep(whole || on ? withoutPiece(rows(), c.id) : withPiece(rows(), { card: c.id }), [c.id]),
              { 'data-back': c.id, disabled: !whole && !on && full },
            ),
            el('span', { class: 'front-what' }, title),
          ),
          way,
          over,
          more,
        ),
        ...(spread
          ? its.map((k) => {
              const x = all.find((y) => y.card === c.id && y.control === k.control),
                key = pieceKey({ card: c.id, ...k });
              return el(
                'div',
                { class: `front-row under${x ? '' : ' off'}` },
                el(
                  'label',
                  {},
                  tick(
                    !!x,
                    `${k.label}, of ${title}`,
                    () =>
                      keep(
                        x
                          ? withoutPiece(rows(), key)
                          : withPiece(rows(), { card: c.id, control: k.control, type: k.type }),
                        [c.id],
                      ),
                    { 'data-back': key, disabled: !x && full },
                  ),
                  el('span', { class: 'front-what' }, k.label),
                ),
                x && k.type !== 'trigger'
                  ? naming(x.name || '', k.label, `What to call ${k.label}, of ${title}`, (name) =>
                      keep(pieceWith(rows(), key, { name }), [c.id]),
                    )
                  : el('small', {}, { number: 'slider', trigger: 'button', text: 'text field' }[k.type]),
              );
            })
          : []),
      ];
    }
    function socketRow(f, side, faces) {
      const key = `${side} ${f.card} ${f.port.name}`,
        word = desk.word(f, side),
        p = now();
      const chosen = () =>
        ['in', 'out'].flatMap((s) =>
          faces[s].filter((x) => x.shown && !x.crossing).map((x) => `${s} ${x.card} ${x.port.name}`),
        );
      const set = async (change, cards) => {
        if (await desk.may(cards)) desk.set(p, change);
        show();
      };
      return el(
        'div',
        { class: `front-row${f.shown ? '' : ' off'}` },
        el(
          'label',
          { title: f.crossing ? 'It has a cord, so it always shows' : null },
          tick(
            f.shown,
            `${word} ${side}`,
            () => set({ faces: f.shown ? chosen().filter((k) => k !== key) : [...chosen(), key] }, []),
            { disabled: f.crossing, 'data-back': key },
          ),
          el('span', { class: 'front-what' }, `${word} ${side}`, el('small', {}, desk.title(f.card))),
        ),
        f.shown
          ? naming(f.name || '', word, `What to call ${word} ${side}`, (name) => {
              const rest = (p.names || []).filter((x) => x.face !== key),
                names = name ? [...rest, { face: key, name }] : rest;
              return set({ names: names.length ? names : undefined }, name ? [f.card] : []);
            })
          : null,
      );
    }
    /** Draw the panel and the marks on the front again. The focus stays where it was. */
    function show(back = document.activeElement?.dataset?.back) {
      const p = now();
      if (!p || !panel.isConnected || !desk.node(id) || p.open || p.collapsed) return close();
      const top = list.scrollTop,
        faces = desk.faces(p),
        sockets = ['in', 'out'].flatMap((s) => faces[s].map((f) => socketRow(f, s, faces)));
      fill(
        list,
        el('h3', {}, 'Cards'),
        desk.cards(p).flatMap(cardRow),
        sockets.length ? [el('h3', {}, 'Sockets'), ...sockets] : [],
      );
      list.scrollTop = top;
      if (back) list.querySelector(`[data-back="${CSS.escape(back)}"]`)?.focus({ preventScroll: true });
      marks();
    }

    // The pieces on the stack itself: drag one to another place, or the line between two.
    const box = () => {
      const r = desk.node(id).getBoundingClientRect(),
        k = r.width / desk.node(id).offsetWidth || 1;
      return { left: r.left + k, top: r.top + 41 * k, k };
    };
    function marks() {
      if (desk.phone()) return;
      const boxes = desk.boxes(now()),
        parts = boxes.map((b) => {
          const key = pieceKey(b),
            what = b.control ? b.name || own(b.control) : desk.title(b.card);
          const e = el(
            'button',
            {
              type: 'button',
              class: 'front-grab',
              'data-key': key,
              'aria-label': `${what}. Drag it, or press the arrow keys, to move it`,
              style: { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px` },
              onpointerdown: (ev) => grab(ev, key),
              onkeydown: (ev) => step(ev, b, boxes),
            },
            el('i', { 'aria-hidden': 'true' }),
          );
          return e;
        });
      if (boxes.length > 1)
        for (const b of boxes) {
          if (b.at)
            parts.push(
              el('div', {
                class: 'front-split across',
                style: { left: `${b.x}px`, top: `${b.y}px`, height: `${b.h}px` },
                onpointerdown: (ev) =>
                  pull(
                    ev,
                    b,
                    'w',
                    boxes.filter((x) => x.row === b.row),
                  ),
              }),
            );
          else if (b.row)
            parts.push(
              el('div', {
                class: 'front-split down',
                style: { top: `${b.y}px` },
                onpointerdown: (ev) =>
                  pull(
                    ev,
                    b,
                    'h',
                    boxes.filter((x) => !x.at),
                  ),
              }),
            );
        }
      const held = document.activeElement?.closest('.front-edit') && document.activeElement.dataset.key;
      overlay.replaceChildren(...parts, mark);
      if (held) overlay.querySelector(`[data-key="${CSS.escape(held)}"]`)?.focus({ preventScroll: true });
      if (overlay.parentNode !== desk.node(id)) desk.node(id).append(overlay);
    }
    /** Follow a press until it ends. */
    function follow(e, move, end) {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const t = e.currentTarget;
      t.setPointerCapture(e.pointerId);
      t.focus?.({ preventScroll: true });
      const over = (ev) => {
        t.removeEventListener('pointermove', move);
        t.removeEventListener('pointerup', over);
        t.removeEventListener('pointercancel', over);
        end(ev.type === 'pointerup');
      };
      t.addEventListener('pointermove', move);
      t.addEventListener('pointerup', over);
      t.addEventListener('pointercancel', over);
    }
    function grab(e, key) {
      let to = null;
      const sx = e.clientX,
        sy = e.clientY,
        node = e.currentTarget;
      follow(
        e,
        (ev) => {
          if (!to && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
          const o = box(),
            boxes = desk.boxes(now()),
            x = (ev.clientX - o.left) / o.k,
            y = (ev.clientY - o.top) / o.k;
          node.classList.add('held');
          node.style.translate = `${(ev.clientX - sx) / o.k}px ${(ev.clientY - sy) / o.k}px`;
          const heads = boxes.filter((b) => !b.at),
            row = heads.findLast((b) => y >= b.y) || heads[0],
            its = boxes.filter((b) => b.row === row.row),
            edge = Math.min(24, row.h / 4);
          const W = Math.max(...boxes.map((b) => b.x + b.w)),
            mine = its.some((b) => pieceKey(b) === key);
          if (y < row.y + edge || y > row.y + row.h - edge || (its.length >= 3 && !mine)) {
            const under = y > row.y + row.h / 2;
            to = { row: row.row + (under ? 1 : 0), at: null };
            Object.assign(mark.style, {
              left: '0',
              top: `${under ? row.y + row.h : row.y}px`,
              width: `${W}px`,
              height: '0',
            });
          } else {
            const next = its.find((b) => x < b.x + b.w / 2);
            to = { row: row.row, at: next ? next.at : its.length };
            Object.assign(mark.style, {
              left: `${next ? next.x : its.at(-1).x + its.at(-1).w}px`,
              top: `${row.y}px`,
              width: '0',
              height: `${row.h}px`,
            });
          }
          mark.hidden = false;
        },
        (kept) => {
          mark.hidden = true;
          if (kept && to) keep(movedPiece(rows(), key, to.row, to.at));
          else marks();
        },
      );
    }
    function step(e, b, boxes) {
      const by = { ArrowLeft: [0, -1], ArrowRight: [0, 2], ArrowUp: [-1], ArrowDown: [1] }[e.key];
      if (!by) return;
      e.preventDefault();
      e.stopPropagation();
      const alone = boxes.filter((x) => x.row === b.row).length === 1,
        last = boxes.at(-1).row;
      if (by.length === 2)
        return void (
          b.at + by[1] >= 0 &&
          b.at + by[1] <= boxes.filter((x) => x.row === b.row).length &&
          keep(movedPiece(rows(), pieceKey(b), b.row, b.at + by[1]))
        );
      // Out of a row it shares, it gets one of its own; a row of its own changes places with the next.
      const row = by[0] < 0 ? (alone ? b.row - 1 : b.row) : alone ? b.row + 2 : b.row + 1;
      if (row >= 0 && row <= last + 1) keep(movedPiece(rows(), pieceKey(b), row));
    }
    function pull(e, b, side, line) {
      const row = (x) => base[x.row].pieces,
        held = (x) => side === 'h' && row(x).every((y) => y.control),
        i = line.indexOf(b),
        from = side === 'w' ? e.clientX : e.clientY,
        base = rows();
      // Controls keep their height: the line moves the card before them, or after.
      const a = line.slice(0, i).findLast((x) => !held(x)) || line[i - 1],
        under = line.slice(i).find((x) => !held(x)) || b;
      const give = (d) => {
        const one = Math.round(a[side] + d),
          two = Math.round(under[side] - d),
          next = base.map((r) => ({ ...r, pieces: r.pieces.map((x) => ({ ...x })) }));
        if (Math.min(one, two) < (side === 'w' ? 96 : 44)) return null;
        const set = (box, n) => {
            if (side === 'h') next[box.row].h = n;
            else next[box.row].pieces[box.at].w = n;
          },
          has = (box) =>
            side === 'h'
              ? base[box.row].h || base[box.row].pieces.every((x) => x.control)
              : base[box.row].pieces[box.at].w;
        if (has(a)) set(a, one);
        if (has(under) || !has(a)) set(under, two);
        return next;
      };
      let last = null;
      overlay.classList.add('pulling');
      follow(
        e,
        (ev) => {
          const next = give(((side === 'w' ? ev.clientX : ev.clientY) - from) / box().k);
          if (!next) return;
          last = next;
          desk.preview(now(), next);
        },
        (ok) => {
          overlay.classList.remove('pulling');
          if (ok && last) keep(last);
          else {
            desk.preview(now(), base);
            show();
          }
        },
      );
    }

    const esc = (e) => {
      if (e.key === 'Escape' && !panel.contains(e.target)) {
        e.preventDefault();
        e.stopPropagation();
        done.click();
      }
    };
    document.addEventListener('keydown', esc, true);
    document.body.append(panel);
    open = {
      id,
      show,
      end() {
        document.removeEventListener('keydown', esc, true);
        fadeAway(panel);
        fadeAway(overlay);
        desk.ended(id);
      },
    };
    desk.started(id);
    show();
    if (!desk.phone()) goWith(panel, desk.node(id), place);
    /** Beside the stack where there's room, and over its corner where there isn't. */
    function place(r) {
      const w = panel.offsetWidth,
        h = panel.offsetHeight,
        fit = (v, size, all) => Math.max(8, Math.min(all - size - 8, v));
      const left =
        r.right + w + 24 <= innerWidth ? r.right + 16 : r.left - w - 24 >= 0 ? r.left - w - 16 : innerWidth - w - 8;
      Object.assign(panel.style, { left: `${fit(left, w, innerWidth)}px`, top: `${fit(r.top, h, innerHeight)}px` });
    }
    startIn(list.querySelector('input'), panel);
  }
  return { draw, strip, choose, close, controlsOf, read, write, on: () => open?.id || null, fresh: () => open?.show() };
}
