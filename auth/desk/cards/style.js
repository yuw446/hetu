// The Style card (app 'style'): how pictures should look, kept in one place and plugged into every card that should follow it. It has three
// parts: pictures to go by, words for the look, and rules (always, never). src/cards/styles.js keeps them; this only draws them.
import { api } from '../shared/api.js';
import { photoId, sendPieces, shrink, unread } from './photo.js';
import { MOST, PAINTS, PARTS, REFS, address, inWords, partsOf, titled } from './style-rules.js';
import { sumOf, watch, wordsBack, wordsTurned } from '../boards/written.js';

const LOOK = 1536,
  BIG = 1_000_000; // pixels along the longer side, and the most bytes one picture may have
const WORDS = [
  ['look', 'Look', 'How it’s drawn: line, colour, light, texture'],
  ['always', 'Always', 'What every picture has'],
  ['never', 'Never', 'What no picture has'],
];
export { address };

/** flush(): save the board. set(id, change): change the card. changed(): its words are others now. kept(): the server has a change of it. users(id): how many cards its style goes to. */
export function makeStyle({ el, fill, iconButton }, { flush, set, changed, kept, users, wrote }) {
  const views = new Set(),
    had = new Map(), // a card's id → its pictures' ids, or null while they're asked for
    texts = new Map(),
    came = new Map(); // a card's id → its words, once they're here; and what came in by its cord
  async function call(path, method = 'GET', body) {
    try {
      const raw = body instanceof Blob,
        r = await api(`/desk/api/styles${path}`, {
          method,
          headers: body && !raw ? { 'content-type': 'application/json' } : {},
          body: raw || !body ? body : JSON.stringify(body),
          signal: AbortSignal.timeout(30_000),
        });
      if (r.ok && method !== 'GET') kept();
      return {
        error: 'That didn’t work. Try again in a moment.',
        ...(await r.json().catch(() => ({}))),
        ok: r.ok,
        code: r.status,
      };
    } catch {
      return { ok: false, code: 0, error: 'Hetu can’t be reached just now. Try again in a moment.' };
    }
  }

  /** Its words are these now: tell what's plugged into its text, and name the card after its look. named: whether they just changed it. */
  function told(id, s, named) {
    const now = inWords(s),
      was = texts.get(id);
    const ids = s.refs.map((r) => r.id),
      others = JSON.stringify(had.get(id)) !== JSON.stringify(ids);
    had.set(id, ids);
    if (now !== was) texts.set(id, now);
    if (now !== was || others) changed();
    if (named) set(id, { title: titled(s.look) || undefined });
  }

  function view(p) {
    let s = null,
      trouble = '',
      saving = 0,
      adding = 0,
      was = '',
      shown = '',
      timer = 0;
    const waiting = {};
    const pick = el('input', {
      type: 'file',
      accept: 'image/*',
      multiple: true,
      hidden: true,
      onchange: () => {
        add([...pick.files]);
        pick.value = '';
      },
    });
    const refs = el('div', { class: 'style-refs' });
    const fields = Object.fromEntries(
      WORDS.map(([k, name, hint]) => {
        const box = el('textarea', {
          rows: '2',
          maxlength: String(MOST[k]),
          'aria-label': name,
          placeholder: hint,
          onkeydown: (e) => e.stopPropagation(),
        });
        // All its fields each time: what they type in one after another may become one step.
        const seen = watch(box, (a, b) => {
          const all = Object.fromEntries(WORDS.map(([x]) => [x, fields[x].box.value]));
          wrote(p.id, 'style', { ...all, [k]: a }, { ...all, [k]: b }, 'wrote in', { typing: true });
        });
        box.addEventListener('input', () => {
          if (s) s[k] = box.value;
          waiting[k] = box.value;
          trouble = '';
          clearTimeout(saving);
          saving = setTimeout(save, 700);
          if (s) told(p.id, s, k === 'look');
          draw();
        });
        return [k, { box, seen }];
      }),
    );
    const offer = el('section', { class: 'card-offer', hidden: true });
    const words = el(
      'div',
      { class: 'style-words' },
      offer,
      WORDS.map(([k, name]) => el('label', { class: `card-field style-${k}` }, el('span', {}, name), fields[k].box)),
    );
    const more = iconButton('image', 'Add a picture to go by', () => pick.click()),
      said = el('span', { class: 'card-said', role: 'status' }),
      bad = el('p', { class: 'card-said bad', role: 'alert', hidden: true });
    const root = el(
      'div',
      { class: 'card-root style-card' },
      el('div', { class: 'card-look full wide' }, refs, words),
      pick,
      bad,
      el('div', { class: 'card-bar' }, more, said),
    );

    async function change(what) {
      let r = await call(`/cards/${p.id}`, 'PUT', what);
      if (r.code === 404) {
        await flush();
        r = await call(`/cards/${p.id}`, 'PUT', what);
      } // a card just put on the board
      trouble = r.ok ? '' : `Not saved: ${r.error}`;
      draw();
      return r.ok;
    }
    function save() {
      clearTimeout(saving);
      saving = 0;
      const what = { ...waiting };
      for (const k of Object.keys(waiting)) delete waiting[k];
      return (v.sent = change(what));
    }

    /** What came in by the cord: offered over their own words, and nothing of theirs changes until they take it. */
    function offered() {
      const from = came.get(p.id) || [],
        text = from.map((x) => x.text).join('\n'),
        now = text.trim() && s && sumOf(text) !== s.passed ? partsOf(text) : {};
      return {
        from,
        sum: sumOf(text),
        parts: PARTS.filter((k) => now[k] && now[k] !== (s[k] || '').trim()).map((k) => [k, now[k]]),
      };
    }
    function drawOffer() {
      const { from, sum, parts } = offered(),
        key = parts.length ? `${sum} ${parts.map(([k]) => k)}` : '';
      if (key === shown) return;
      shown = key;
      offer.hidden = !key;
      if (!key) return fill(offer);
      const long = parts.find(([k, t]) => t.length > MOST[k]),
        name = (k) => WORDS.find(([x]) => x === k)[1];
      const done = async (take) => {
        const was = Object.fromEntries(PARTS.map((k) => [k, s[k] || ''])),
          now = take ? { ...was, ...Object.fromEntries(parts) } : was;
        clearTimeout(saving);
        saving = 0;
        for (const k of PARTS) delete waiting[k];
        if (!(await (v.sent = change({ ...now, passed: sum })))) return;
        if (take) wrote(p.id, 'style', was, now, 'took the words into', {});
        v.put({ ...now, passed: sum });
      };
      fill(
        offer,
        el('p', { class: 'card-said' }, `Words from ${from.map((x) => `“${x.title}”`).join(' and ')}`),
        el(
          'dl',
          {},
          parts.flatMap(([k, t]) => [el('dt', {}, name(k)), el('dd', {}, t)]),
        ),
        long
          ? el(
              'p',
              { class: 'card-said bad' },
              `${name(long[0])} has ${long[1].length} characters, and ${MOST[long[0]]} is the most. Ask for a shorter one.`,
            )
          : null,
        el(
          'div',
          { class: 'card-row' },
          el('button', { type: 'button', disabled: !!long, onclick: () => done(true) }, 'Use these'),
          el('button', { type: 'button', onclick: () => done(false) }, 'Keep mine'),
        ),
      );
    }

    const pictures = (t) => [...(t?.files || [])].filter((f) => f.type.startsWith('image/'));
    root.addEventListener('paste', (e) => {
      const some = pictures(e.clipboardData);
      if (some.length) {
        e.preventDefault();
        add(some);
      }
    });
    root.addEventListener('dragover', (e) => {
      if (e.dataTransfer?.types.includes('Files')) {
        e.preventDefault();
        refs.classList.add('drop');
      }
    });
    root.addEventListener('dragleave', (e) => {
      if (!root.contains(e.relatedTarget)) refs.classList.remove('drop');
    });
    root.addEventListener('drop', (e) => {
      refs.classList.remove('drop');
      if (!e.dataTransfer?.files.length) return;
      e.preventDefault();
      const some = pictures(e.dataTransfer);
      if (some.length) add(some);
      else {
        trouble = 'It takes pictures only.';
        draw();
      }
    });
    async function add(files) {
      const some = files.slice(0, Math.max(0, REFS - (s?.refs.length || 0) - adding)),
        over = some.length < files.length;
      adding += some.length;
      trouble = '';
      draw();
      await flush();
      for (const f of some) {
        const no = await send(f);
        adding--;
        if (no) trouble = no;
        await refresh();
      }
      if (over && !trouble) {
        trouble = `A style has ${REFS} pictures at most. Take one out first.`;
        draw();
      }
    }
    async function send(file) {
      const blob = await shrink(file, LOOK, BIG);
      if (!blob) return unread(file);
      const id = photoId();
      return sendPieces(blob, (piece, from) =>
        call(`/cards/${p.id}/refs/${id}?from=${from}&of=${blob.size}`, 'PUT', piece),
      );
    }
    async function take(id) {
      const r = await call(`/cards/${p.id}/refs/${id}`, 'DELETE');
      trouble = r.ok ? '' : r.error;
      await refresh();
    }

    function drawRefs() {
      const has = s?.refs || [],
        key = JSON.stringify([has.map((r) => r.id), adding, !!s]);
      if (key === was) return;
      was = key;
      refs.dataset.n = has.length + adding > 3 ? 'many' : String(has.length + adding);
      fill(
        refs,
        has.map((r, i) =>
          el(
            'figure',
            {},
            el('img', { src: address(r.id), alt: `Picture ${i + 1} to go by`, draggable: 'false' }),
            iconButton('close', `Take picture ${i + 1} out`, () => take(r.id)),
          ),
        ),
        Array.from({ length: adding }, () => el('figure', { 'aria-busy': 'true' })),
        s && !has.length && !adding
          ? el('button', { type: 'button', class: 'style-first', onclick: () => pick.click() }, 'Add pictures to go by')
          : null,
      );
    }
    function draw() {
      drawRefs();
      drawOffer();
      const n = s?.refs.length || 0,
        to = users(p.id);
      more.disabled = !s || n + adding >= REFS;
      more.title = n >= REFS ? `It has ${REFS} pictures, the most a style can have` : 'Add a picture to go by';
      said.textContent = !s
        ? 'Getting the style…'
        : `${to ? `${to} card${to === 1 ? ' follows' : 's follow'} it` : 'Nothing follows it yet'}${n > PAINTS ? ` · picture makers get the first ${PAINTS}` : ''}`;
      bad.hidden = !trouble;
      bad.textContent = trouble;
    }
    async function refresh() {
      clearTimeout(timer);
      const r = await call(`/cards/${p.id}`);
      if (r.ok) {
        s = { refs: r.refs, look: r.look, always: r.always, never: r.never, passed: r.passed, ...waiting };
        for (const [k, { box, seen }] of Object.entries(fields))
          if (!(k in waiting) && document.activeElement !== box && box.value !== s[k]) seen.set(s[k]);
      } else if (r.code === 404 && !s) {
        await flush();
        timer = setTimeout(refresh, 1500);
      } else if (!s) trouble = r.error;
      if (s) told(p.id, s);
      draw();
    }
    const v = {
      id: p.id,
      root,
      refresh,
      draw,
      sent: null,
      saves: () => (saving ? save() : v.sent),
      put(back) {
        if (s) Object.assign(s, back);
        for (const k of Object.keys(back)) fields[k]?.seen.set(back[k]);
        trouble = '';
        if (s) told(p.id, s);
        draw();
      },
    };
    views.add(v);
    draw();
    setTimeout(refresh);
    return root;
  }
  /** The ids of a card's pictures, in their order, or null until they're known. Asked for once, for a card that hasn't been drawn yet. */
  function picturesOf(id) {
    if (!had.has(id)) {
      had.set(id, null);
      call(`/cards/${id}`).then((r) => {
        if (had.get(id)) return; // the card told them itself
        if (r.ok) told(id, r);
        else if (r.code === 404) {
          had.set(id, []); // one just put on the board, still empty
          changed();
        } else had.delete(id);
      });
    }
    return had.get(id);
  }
  /** Put a card's words back as they were (undo). */
  async function rewrite(id, step, by) {
    const v = [...views].find((x) => x.id === id);
    if ((await v?.saves()) === false) return { error: 'What you wrote last isn’t saved yet.' };
    const now = await call(`/cards/${id}`);
    if (!now.ok) return { error: now.error };
    const back = wordsBack(step.words, now);
    if (!back) return { changed: true };
    const r = await call(`/cards/${id}`, 'PUT', back);
    if (!r.ok) return { error: r.error };
    v?.put(back);
    if ('look' in back) by(() => set(id, { title: titled(back.look) || undefined }));
    return { now: { ...step, words: wordsTurned(step.words) } };
  }
  return {
    view,
    rewrite,
    textOf: (id) => texts.get(id),
    picturesOf,
    bring: (id, parts) => {
      if (JSON.stringify(came.get(id) || []) === JSON.stringify(parts)) return;
      came.set(id, parts);
      for (const v of views) if (v.id === id) v.draw();
    },
    refresh: () => {
      for (const v of views)
        if (v.root.isConnected) v.refresh();
        else views.delete(v);
    },
    joined: () => {
      for (const v of views) if (v.root.isConnected) v.draw();
    },
  };
}
