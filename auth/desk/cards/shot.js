// The Video card (app 'shot'): a short clip made from a prompt and a few pictures by Google, on the person's own key (src/cards/shots.js does
// the work, and keeps everything on the card). Each press of Make costs money, so its price is on the button. An agent
// presses it only while they let it, which is given and ended here (src/agents/leave.js). An agent may add a card and fill it in. What Make sends along is what the card shows, so a change that isn't on it yet stops the press.
// Words and pictures from a cord are only offered here: a press of theirs takes them in, and none of that makes a clip.
import { api } from '../shared/api.js';
import { icon } from '../shared/icons.js';
import { named } from '../agents/trust.js';
import { sumOf, watch, wordsBack, wordsTurned } from '../boards/written.js';
import { startIn } from '../shared/typing.js';
import { comparing } from './compare-item.js';

const SHAPES = [
    ['16:9', 'Wide'],
    ['9:16', 'Tall'],
  ],
  SHARP = [
    ['360p', '360p, to try'],
    ['720p', '720p'],
    ['1080p', '1080p'],
  ],
  SECS = Array.from({ length: 13 }, (_, i) => i + 3);
const PICTURES = [
    ['', 'In it'],
    ['1', 'Its ends'],
  ],
  ENDS = ['Start', 'End'],
  BETWEEN = 10; // seconds from the first picture to the last, at most, as in src/cards/shots.js
const REFS = 6,
  ASK = 8000,
  LOOK = 1568,
  PIECE = 48 * 1024; // pixels along a picture's longer side, as large as Google looks at, and bytes sent at once
const tagOf = (i) => `<IMAGE_REF_${i}>`,
  address = (id) => `/desk/api/shots/file/${id}`,
  money = (n) => `$${n.toFixed(2)}`;
const options = (el, list) => list.map(([v, name]) => el('option', { value: v }, name));
/** The prompt when the picture at i goes: its tag too, and those after it move up one. */
export const without = (ask, i) =>
  ask.replace(/ ?<IMAGE_REF_(\d+)>/g, (all, n) =>
    Number(n) === i ? '' : Number(n) > i ? all.replace(n, String(n - 1)) : all,
  );
/** The prompt with no tags: pictures that it starts and ends with need none. */
const untagged = (ask) => ask.replace(/ ?<IMAGE_REF_\d+>/g, '').trimStart();
/** The card's name: how its prompt begins. */
export const titled = (ask) => {
  const line = ask
    .replace(/<IMAGE_REF_\d+>/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim()
    .split('\n')[0];
  return line.length > 48 ? `${line.slice(0, 47).trimEnd()}…` : line;
};
const when = (at) => {
  const d = new Date(at),
    day =
      d.toDateString() === new Date().toDateString()
        ? ''
        : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, `;
  return day + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
};

/**
 * pane(id): the card as it is now. set(id, change), flush(): change it, and save the board. addKey(card): open Settings for Google's key.
 * still(from): a picture of what a card shows now, as a canvas, or null. changed(): a card is here now, so what its cords bring is sent again.
 * used(): money was spent, so what shows the use of keys looks again.
 */
export function makeShot(
  { el, fill, iconButton, setIcon },
  { pane, set, flush, addKey, used, wrote, still = () => null, changed = () => {} },
) {
  const views = new Set(),
    came = new Map(); // a card's id → what its cords bring: { text: [{ title, text }], pictures: [{ from, title, drawn, picture, src: where it is, if it isn't one that was made }] }
  /** A key was added, or something that goes for all of them changed: the cards look again. */
  const refreshAll = () => {
    for (const v of views) if (v.root.isConnected) v.refresh();
  };
  async function call(path, method = 'GET', body) {
    try {
      const raw = body instanceof Blob,
        r = await api(`/desk/api/shots${path}`, {
          method,
          headers: body && !raw ? { 'content-type': 'application/json' } : {},
          body: raw || !body ? body : JSON.stringify(body),
          signal: AbortSignal.timeout(30_000),
        });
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

  function view(p) {
    let s = null,
      open = null,
      past = false,
      trouble = '',
      saving = 0,
      starting = false,
      adding = 0,
      sending = 0, // changes on their way to the server
      sent = 0, // how many were made: what the server says that was asked before the last is older than the card
      unsaved = false, // the prompt couldn't be saved, so it stays as they wrote it
      timer = 0,
      shown = null,
      was = '';
    const going = () => s?.runs.find((r) => r.state === 'asking' || r.state === 'working');
    const narrow = () => (root.clientWidth || pane(p.id)?.w || 0) < 460; // as in card.css

    // ---------- the prompt's page: the pictures, the words, and how it's made ----------
    const ask = el('textarea', {
      rows: '4',
      maxlength: '8000',
      'aria-label': 'What to show',
      placeholder: 'What should the clip show? Who, what they do, the light, how the camera moves.',
    });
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
    const refs = el('div', { class: 'card-thumbs' }),
      offer = el('section', { class: 'card-offer', hidden: true });
    const secs = el(
      'select',
      { 'aria-label': 'Length', onchange: () => choose({ secs: Number(secs.value) }) },
      options(
        el,
        SECS.map((n) => [n, `${n} s`]),
      ),
    );
    const shape = el(
        'select',
        { 'aria-label': 'Shape', onchange: () => choose({ shape: shape.value }) },
        options(el, SHAPES),
      ),
      res = el('select', { 'aria-label': 'Sharpness', onchange: () => choose({ res: res.value }) }, options(el, SHARP));
    const mean = el(
      'select',
      {
        'aria-label': 'What the pictures are',
        onchange: () => {
          const ask = mean.value ? untagged(s.ask) : s.ask;
          choose({ frames: !!mean.value, ...(ask !== s.ask ? { ask } : {}) });
          words.set(ask);
          draw();
        },
      },
      options(el, PICTURES),
    );
    const limit = el('input', {
      type: 'number',
      min: '0',
      max: '100',
      step: '0.5',
      inputmode: 'decimal',
      'aria-label': 'Limit in dollars for 24 hours',
      onkeydown: (e) => e.stopPropagation(),
      onchange: async () => {
        const r = await call('/limit', 'PUT', { limit: limit.value === '' ? NaN : Number(limit.value) });
        trouble = r.ok ? '' : r.error;
        limit.blur();
        await refresh();
      },
    });
    const allow = el('button', { type: 'button', class: 'shot-allow', onclick: () => letIn() }),
      whom = el('select', { 'aria-label': 'Which AI may press Make', onchange: () => draw() }),
      upTo = el('input', {
        type: 'number',
        min: '0.5',
        max: '100',
        step: '0.5',
        value: '1',
        inputmode: 'decimal',
        'aria-label': 'How much it may spend, in dollars',
        onkeydown: (e) => e.stopPropagation(),
        oninput: () => draw(),
      });
    const hours = el(
      'select',
      { 'aria-label': 'For how long' },
      options(el, [
        ['1', '1 hour'],
        ['4', '4 hours'],
        ['24', '24 hours'],
      ]),
    );
    const spent = el('small'),
      row = (name, field) => el('label', {}, el('span', {}, name), field);
    const more = el(
      'div',
      { class: 'card-more ai-who', 'data-asks': '', hidden: true },
      row('Length', secs),
      row('Shape', shape),
      row('Sharpness', res),
      row('Pictures are', mean),
      row('Limit a day, $', limit),
      spent,
    );
    const who = row('An AI may press Make', whom),
      much = row('It may spend, $', upTo),
      long = row('For', hours);
    for (const x of [who, much, long]) x.dataset.free = ''; // a yes for an agent, not a setting (fixed.js)
    more.append(who, much, long, allow);
    const how = el('span'),
      tune = el(
        'button',
        {
          type: 'button',
          class: 'ai-mind',
          'aria-expanded': 'false',
          onclick: () => {
            more.hidden = !more.hidden;
            tune.setAttribute('aria-expanded', String(!more.hidden));
            if (!more.hidden) page.scrollTop = page.scrollHeight;
          },
        },
        icon('tune'),
        how,
      );
    const page = el('div', { class: 'card-page' }, refs, pick, offer, ask, tune, more);
    const tab = el(
      'button',
      { type: 'button', class: 'card-tab', onclick: () => turn(page.hidden) },
      el('span', {}, 'Prompt'),
    );
    const turn = (to) => {
      open = to;
      draw();
      if (to) startIn(ask);
    };

    // ---------- the clip, the ones before it, and the bar ----------
    const empty = el('p', { class: 'card-empty' }, 'The clip shows here.'),
      film = el('video', {
        controls: true,
        playsinline: true,
        preload: 'metadata',
        hidden: true,
        onerror: () => {
          if (shown) {
            film.hidden = true;
            empty.hidden = false;
            empty.textContent = 'This clip can’t be shown just now.';
          }
        },
      });
    const out = el('div', { class: 'card-look full shot-look' }, empty, film),
      list = el('div', { class: 'card-look text', hidden: true });
    const go = el('button', { type: 'button', class: 'card-go shot-go', onclick: () => (going() ? stop() : make()) }),
      said = el('span', { class: 'card-said', role: 'status' });
    const back = iconButton('history', 'Content version history', () => {
        past = !past;
        if (past && narrow()) open = false;
        draw();
      }),
      down = iconButton('download', 'Download the clip', () => download(s.shown));
    const need = el('p', { class: 'ai-need', hidden: true }),
      leave = el('p', { class: 'ai-need', role: 'status', hidden: true }),
      bar = el('div', { class: 'card-bar' }, go, back, down, said);
    const bad = el('p', { class: 'card-said bad', role: 'alert', hidden: true });
    const root = el(
      'div',
      { class: 'card-root shot' },
      need,
      leave,
      el('div', { class: 'card-pages' }, tab, page, out, list),
      bad,
      bar,
    );

    // ---------- keeping what's on it ----------
    async function change(what) {
      if (s) Object.assign(s, what);
      trouble = '';
      draw();
      sent++;
      sending++;
      let r = await call(`/cards/${p.id}`, 'PUT', what);
      if (r.code === 404) {
        await flush();
        r = await call(`/cards/${p.id}`, 'PUT', what);
      } // a card just put on the board
      sending--;
      sent++; // what was asked while this was on its way may be answered only now, with what was there before
      if ('ask' in what) unsaved = !r.ok;
      if (!r.ok) {
        trouble = `Not saved: ${r.error}`;
        draw();
      }
      return r.ok;
    }
    /** Length, shape, sharpness or what the pictures are, as they set it. */
    function choose(what) {
      if (s) wrote(p.id, 'shot', Object.fromEntries(Object.keys(what).map((k) => [k, s[k]])), what, 'changed');
      return change(what);
    }
    const words = watch(ask, (was, now) =>
      wrote(p.id, 'shot', { ask: was }, { ask: now }, 'wrote in', { typing: true }),
    );
    const save = () => {
      clearTimeout(saving);
      saving = 0;
      return (v.sent = change({ ask: ask.value }));
    };
    ask.addEventListener('input', () => {
      const had = titled(s?.ask || ''),
        name = pane(p.id)?.title || '';
      if (s) s.ask = ask.value;
      trouble = '';
      clearTimeout(saving);
      saving = setTimeout(save, 700);
      draw();
      const title = titled(ask.value);
      if (name === had && title !== name) set(p.id, { title: title || undefined });
    });
    ask.addEventListener('keydown', (e) => e.stopPropagation()); // Enter never pays

    // ---------- what its cords bring ----------
    let offering = '';
    /** Words from a cord: offered over the prompt, which stays theirs until they take them. */
    function drawOffer() {
      const from = came.get(p.id)?.text || [],
        text = from
          .map((x) => x.text)
          .join('\n')
          .trim(),
        sum = sumOf(text),
        on = !!s && !!text && sum !== s.passed && text !== s.ask.trim(),
        key = on ? `${sum} ${from.map((x) => x.title)}` : '';
      if (key === offering) return;
      offering = key;
      offer.hidden = !on;
      if (!on) return fill(offer);
      const long = text.length > ASK,
        done = async (use) => {
          const was = s.ask;
          clearTimeout(saving);
          saving = 0;
          if (use) await flush(); // the server knows of the cord first, and so whose words these may be
          if (!(await (v.sent = change({ passed: sum, ...(use ? { ask: text } : { ask: was }) }))) || !use) return;
          words.set(text);
          wrote(p.id, 'shot', { ask: was }, { ask: text }, 'took the words into', {});
          if (!pane(p.id)?.title) set(p.id, { title: `From ${from[0].title}` }); // not how they begin: agents read titles, and what comes by a cord may be private
          draw();
        };
      fill(
        offer,
        el('p', { class: 'card-said' }, `Words from ${from.map((x) => `“${x.title}”`).join(' and ')}`),
        el('dl', {}, el('dd', {}, text)),
        long ? el('p', { class: 'card-said bad' }, `It has ${text.length} characters, and ${ASK} is the most.`) : null,
        el(
          'div',
          { class: 'card-row' },
          el('button', { type: 'button', disabled: long, onclick: () => done(true) }, 'Use these'),
          el('button', { type: 'button', onclick: () => done(false) }, 'Keep mine'),
        ),
      );
    }
    const most = () => (s?.frames ? ENDS.length : REFS);
    /** The pictures that could come in: a made one until it's here, and what a camera or a file shows whenever they like. */
    const waiting = () =>
      (came.get(p.id)?.pictures || []).filter((x) =>
        x.drawn ? x.picture && x.id && !s?.refs.some((r) => r.id === x.id) : true,
      );
    async function takeIn(x) {
      if (!s || s.refs.length + adding >= most()) return;
      adding++;
      trouble = '';
      draw();
      await flush();
      let from = null;
      try {
        from = x.drawn
          ? await fetch(x.src || `/desk/api/ai/drawn/${x.picture}`).then((r) => (r.ok ? r.blob() : null))
          : await still(x.from);
      } catch {
        /* said below */
      }
      const no = from ? await send(from, x.id) : `“${x.title}” has no picture to give just now.`;
      adding--;
      trouble = no;
      await refresh();
    }

    // ---------- the pictures it starts from ----------
    const pictures = (t) => [...(t?.files || [])].filter((f) => f.type.startsWith('image/'));
    ask.addEventListener('paste', (e) => {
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
      if (some.length) {
        if (page.hidden) turn(true);
        add(some);
      } else {
        trouble = 'It takes pictures only.';
        draw();
      }
    });
    async function add(files) {
      const free = most() - (s?.refs.length || 0) - adding,
        some = files.slice(0, Math.max(0, free));
      trouble =
        some.length < files.length
          ? s?.frames
            ? 'A clip has one picture to start with and one to end with.'
            : `A clip starts from ${REFS} pictures at most.`
          : '';
      adding += some.length;
      draw();
      await flush();
      for (const f of some) {
        const no = await send(f);
        adding--;
        if (no) trouble = no;
        await refresh();
      }
    }
    /** Send a picture, made as small as Google needs it. Answers what went wrong, or ''. */
    async function send(
      file,
      id = [...crypto.getRandomValues(new Uint8Array(16))].map((n) => n.toString(16).padStart(2, '0')).join(''),
    ) {
      let blob;
      try {
        const all = await createImageBitmap(file),
          k = Math.min(1, LOOK / Math.max(all.width, all.height)),
          c = el('canvas', {
            width: Math.max(1, Math.round(all.width * k)),
            height: Math.max(1, Math.round(all.height * k)),
          }),
          g = c.getContext('2d');
        g.fillStyle = '#fff';
        g.fillRect(0, 0, c.width, c.height);
        g.drawImage(all, 0, 0, c.width, c.height);
        all.close();
        blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.88));
      } catch {
        /* said below */
      }
      if (!blob) return `${file.name || 'That file'} can’t be read as a picture. Try a JPEG or a PNG.`;
      for (let from = 0; from < blob.size; from += PIECE)
        for (let n = 0; ; n++) {
          const r = await call(
            `/cards/${p.id}/refs/${id}?from=${from}&of=${blob.size}`,
            'PUT',
            blob.slice(from, from + PIECE),
          );
          if (r.ok) break;
          if (n >= 3 || (r.code && r.code !== 429 && r.code < 500)) return r.error;
          await new Promise((next) => setTimeout(next, 700 * (n + 1)));
        }
      return '';
    }
    async function take(i) {
      const r = await call(`/cards/${p.id}/refs/${s.refs[i].id}`, 'DELETE');
      if (!r.ok) {
        trouble = r.error;
        return draw();
      }
      s.refs.splice(i, 1);
      words.set(without(ask.value, i));
      s.ask = ask.value;
      await save();
      await refresh();
    }
    function insert(i) {
      const at = document.activeElement === ask || ask.selectionStart ? ask.selectionStart : ask.value.length,
        before = ask.value.slice(0, at),
        after = ask.value.slice(at),
        tag = `${before && !/\s$/.test(before) ? ' ' : ''}${tagOf(i)}${/^\s/.test(after) ? '' : ' '}`;
      ask.value = before + tag + after;
      ask.focus({ preventScroll: true });
      ask.setSelectionRange(at + tag.length, at + tag.length);
      ask.dispatchEvent(new Event('input', { bubbles: true }));
    }
    /** The other way round: the clip ends with the picture it started with. */
    async function swap() {
      if (s.refs.length === 2 && (await change({ order: [s.refs[1].id, s.refs[0].id] }))) await refresh();
    }
    function drawRefs() {
      const has = s?.refs || [],
        ends = !!s?.frames,
        full = has.length + adding >= most(),
        more = full ? [] : waiting(),
        key = JSON.stringify([
          has.map((r) => r.id),
          adding,
          ends,
          more,
          has.map((_, i) => has.length === 1 || ask.value.includes(tagOf(i))),
        ]);
      if (key === was) return;
      was = key;
      const add = has.length + adding,
        word = ends ? (add ? 'Add the end' : 'Picture to start with') : add ? 'Add' : 'Pictures to start from';
      fill(
        refs,
        has.map((r, i) => {
          if (ends)
            return el(
              'div',
              { class: 'card-thumb' },
              el(
                'button',
                {
                  type: 'button',
                  class: i < 2 ? 'used' : '',
                  'aria-label': `${ENDS[i] || 'One too many'}${has.length === 2 ? ': swap the two' : ''}`,
                  title: has.length === 2 ? 'Tap to swap start and end' : ENDS[i] || 'One too many',
                  onclick: swap,
                },
                el('img', { src: address(r.id), alt: '', draggable: 'false' }),
                el('span', {}, ENDS[i] || '—'),
              ),
              iconButton('close', `Take out the ${(ENDS[i] || 'extra').toLowerCase()} picture`, () => take(i)),
            );
          const used = has.length === 1 || ask.value.includes(tagOf(i));
          return el(
            'div',
            { class: 'card-thumb' },
            el(
              'button',
              {
                type: 'button',
                class: used ? 'used' : '',
                'aria-label': `Picture ${i}: put its tag in the prompt`,
                title: ask.value.includes(tagOf(i))
                  ? `${tagOf(i)} in the prompt`
                  : `Tap to put ${tagOf(i)} in the prompt`,
                onmousedown: (e) => e.preventDefault(),
                onclick: () => insert(i),
              },
              el('img', { src: address(r.id), alt: '', draggable: 'false' }),
              el('span', {}, String(i)),
            ),
            iconButton('close', `Take picture ${i} out`, () => take(i)),
          );
        }),
        Array.from({ length: adding }, () => el('div', { class: 'card-thumb', 'aria-busy': 'true' })),
        more.map((x) =>
          x.drawn
            ? el(
                'div',
                { class: 'card-thumb shot-offered' },
                el(
                  'button',
                  {
                    type: 'button',
                    'aria-label': `Use the picture from ${x.title}`,
                    title: `From “${x.title}”. Tap to use it`,
                    onclick: () => takeIn(x),
                  },
                  el('img', { src: x.src || `/desk/api/ai/drawn/${x.picture}`, alt: '', draggable: 'false' }),
                  icon('plus'),
                ),
              )
            : el(
                'button',
                { type: 'button', class: 'shot-add', title: `What “${x.title}” shows now`, onclick: () => takeIn(x) },
                icon('plus'),
                el('span', {}, x.title),
              ),
        ),
        !full
          ? el(
              'button',
              {
                type: 'button',
                class: 'shot-add',
                'aria-label': 'Add pictures to start from',
                title: 'Pictures of who and what is in it',
                onclick: () => pick.click(),
              },
              icon('image'),
              el('span', {}, word),
            )
          : null,
      );
    }

    // ---------- making one ----------
    async function make() {
      if (starting) return;
      starting = true;
      trouble = '';
      past = false;
      draw();
      await flush();
      if (await save()) {
        const r = await call(`/cards/${p.id}/make`, 'POST', {
          seen: {
            ask: ask.value,
            secs: s.secs,
            shape: s.shape,
            res: s.res,
            frames: !!s.frames,
            refs: s.refs.map((x) => x.id),
          },
        });
        // An answer that got lost on the way here may still have started one: the card then shows it, and nothing is sent again.
        if (!r.ok)
          trouble = r.code ? r.error : 'The connection broke. If a clip is being made, it shows here in a moment.';
        else if (narrow()) open = false;
      }
      starting = false;
      await refresh();
      used();
    }
    /** Let the AI that's picked press Make, up to the amount and for the time that are set. */
    async function letIn() {
      allow.disabled = true;
      const r = await call('/leave', 'POST', {
        conn: whom.value,
        most: Number(upTo.value),
        hours: Number(hours.value),
      });
      allow.disabled = false;
      trouble = r.ok ? '' : r.error;
      if (r.ok) whom.value = '';
      refreshAll();
    }
    async function endLeave() {
      const r = await call('/leave', 'DELETE');
      trouble = r.ok ? '' : r.error;
      refreshAll();
    }
    async function stop() {
      starting = true;
      draw();
      const r = await call(`/cards/${p.id}/stop`, 'POST');
      starting = false;
      trouble = r.ok ? '' : r.error;
      await refresh();
    }
    async function again(r) {
      const x = await call(`/cards/${p.id}/again/${r.id}`, 'POST');
      trouble = x.ok ? '' : x.error;
      past = false;
      await refresh();
    }
    async function use(r) {
      past = false;
      await change({ shown: r.id });
    }
    async function remove(r) {
      const x = await call(`/cards/${p.id}/clips/${r.id}`, 'DELETE');
      trouble = x.ok ? '' : x.error;
      await refresh();
    }
    async function download(id) {
      try {
        const r = await fetch(address(id));
        if (!r.ok) throw new Error('gone');
        const url = URL.createObjectURL(await r.blob()),
          a = el('a', {
            href: url,
            download: `${(titled(s.runs.find((x) => x.id === id)?.ask || '') || 'Clip').replace(/[\\/:*?"<>|.…]+/g, ' ').trim()}.mp4`,
            hidden: true,
          });
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
      } catch {
        trouble = 'The download didn’t work. Try again.';
        draw();
      }
    }

    // ---------- past clips ----------
    let listed = '';
    function drawPast() {
      const key = JSON.stringify([s?.runs, s?.shown]);
      if (key === listed) return;
      listed = key;
      const some = (s?.runs || []).filter((r) => r.state !== 'asking' && r.state !== 'working');
      fill(
        list,
        some.length > 1 && comparing.button(p.id),
        !some.length
          ? el('p', { class: 'card-empty' }, 'It hasn’t made any yet.')
          : some.map((r) => {
              const cost = r.cost ?? (r.state === 'failed' || r.state === 'unsure' ? null : r.about),
                sure = el(
                  'button',
                  {
                    type: 'button',
                    onclick: () => {
                      if (sure.dataset.sure) return remove(r);
                      sure.dataset.sure = 'yes';
                      sure.textContent = 'Delete it for good';
                    },
                  },
                  'Delete',
                );
              return el(
                'div',
                { class: 'ai-run paint-run' },
                r.size
                  ? el('video', { src: address(r.id), controls: true, playsinline: true, preload: 'metadata' })
                  : null,
                el(
                  'details',
                  {},
                  el(
                    'summary',
                    {},
                    when(r.at),
                    el(
                      'span',
                      {},
                      ` · ${cost === null ? `up to ${money(r.about)}` : money(cost)}${r.byAgent ? ' · by an AI' : ''}${r.id === s.shown ? ' · on the card' : ''}`,
                    ),
                  ),
                  el(
                    'p',
                    {},
                    `${r.secs} seconds, ${r.res}, ${r.frames ? (r.refs === 2 ? 'from one picture to another' : 'starting with a picture') : `${r.refs} picture${r.refs === 1 ? '' : 's'}`}`,
                  ),
                  el('p', {}, r.ask),
                ),
                r.problem ? el('p', {}, r.problem) : null,
                el(
                  'div',
                  { class: 'ai-bar' },
                  r.again
                    ? el(
                        'button',
                        {
                          type: 'button',
                          title: 'Asks Google for the same clip. It costs nothing',
                          onclick: () => again(r),
                        },
                        'Look again',
                      )
                    : null,
                  r.size && r.id !== s.shown
                    ? el('button', { type: 'button', onclick: () => use(r) }, 'Show it on the card')
                    : null,
                  r.size ? iconButton('download', 'Download', () => download(r.id)) : null,
                  sure,
                ),
              );
            }),
      );
    }

    function draw() {
      const now = going(),
        last = s?.runs[0],
        about = s ? s.model.second[s.res] * s.secs : 0,
        hasClip = !!s?.shown;
      if (open === null && s) open = !(narrow() && hasClip);
      page.hidden = !(open ?? true);
      tab.setAttribute('aria-expanded', String(!page.hidden));
      tab.title = page.hidden ? `Prompt: ${ask.value || 'nothing yet'}` : 'Close the prompt';
      drawRefs();
      drawOffer();
      if (s) {
        const put = (field, value) => {
          if (document.activeElement !== field) field.value = value;
        };
        put(secs, String(s.secs));
        put(shape, s.shape);
        put(res, s.res);
        put(mean, s.frames ? '1' : '');
        for (const o of secs.options) o.disabled = !!s.frames && s.refs.length > 1 && Number(o.value) > BETWEEN;
        put(limit, String(s.limit));
        how.textContent = `${s.secs} s · ${SHAPES.find(([v]) => v === s.shape)[1]} · ${s.res}${s.frames ? ' · start and end' : ''}`;
        tune.title = `How it’s made: ${how.textContent}, by ${s.model.name}`;
        spent.textContent = `About ${money(s.spent)} of ${money(s.limit)} spent in the last 24 hours, for all your Video cards. ${s.model.name} gets the prompt and the pictures, and Google keeps them and the clip for a while.`;
      }
      const l = s?.leave,
        others = s?.agents || [],
        theirs = JSON.stringify(others);
      if (whom.dataset.list !== theirs) {
        const had = whom.value;
        whom.dataset.list = theirs;
        fill(whom, options(el, [['', 'No'], ...others.map((a) => [a.conn, named(a.name, true)])]));
        whom.value = others.some((a) => a.conn === had) ? had : '';
      }
      who.hidden = !!l || !others.length;
      much.hidden = long.hidden = allow.hidden = who.hidden || !whom.value;
      allow.textContent = `Let it spend up to ${money(Number(upTo.value) || 0)}`;
      leave.hidden = !l;
      const lets = l
        ? `${named(l.name, true)} may press Make until ${when(l.until)}. ${money(l.spent)} of ${money(l.most)} used. `
        : '';
      if (leave.dataset.says !== lets) {
        leave.dataset.says = lets;
        fill(leave, lets, l ? el('button', { type: 'button', onclick: () => endLeave() }, 'End') : null);
      }
      const lacks = !s || (s.hasKey && !s.keyNo) ? '' : s.hasKey ? s.keyNo : 'This card needs your Google API key. ';
      need.hidden = !lacks;
      if (lacks && need.dataset.says !== lacks) {
        need.dataset.says = lacks;
        fill(need, lacks, s.hasKey ? null : el('button', { type: 'button', onclick: () => addKey(p.id) }, 'Add a key'));
      }
      const word = now ? 'Stop' : s ? ['Make · ', el('span', {}, 'about '), money(about)] : 'Make',
        key = now ? 'Stop' : `Make ${about}`;
      if (go.dataset.says !== key) {
        go.dataset.says = key;
        fill(go, word);
      }
      go.title =
        now || !s
          ? ''
          : `One clip of ${s.secs} seconds from ${s.model.name}, about ${money(about)}, paid with your Google key`;
      go.disabled = !s || starting;
      go.toggleAttribute('aria-busy', false);
      if (starting) go.setAttribute('aria-busy', 'true');
      list.hidden = !past;
      out.hidden = past;
      if (past) drawPast();
      setIcon(back, past ? 'back' : 'history', past ? 'Back to the clip' : 'Content version history');
      back.disabled = !s?.runs.length && !past;
      down.disabled = !hasClip || past;
      out.classList.toggle('stale', !!now);
      if ((s?.shown || '') !== shown && s) {
        shown = s.shown;
        film.hidden = !shown;
        empty.hidden = !!shown;
        empty.textContent = 'The clip shows here.';
        if (shown) film.src = address(shown);
        else film.removeAttribute('src');
      }
      const lost = !now && last?.problem ? last.problem : '',
        wrong = trouble || lost;
      bad.hidden = !wrong;
      if (bad.dataset.says !== `${wrong}${last?.id}`) {
        bad.dataset.says = `${wrong}${last?.id}`;
        fill(
          bad,
          el('span', {}, wrong),
          !trouble && last?.again
            ? el(
                'button',
                {
                  type: 'button',
                  title: 'Asks Google for the same clip. It costs nothing',
                  onclick: () => again(last),
                },
                'Look again',
              )
            : null,
        );
      }
      const seen = s?.runs.find((r) => r.id === s.shown);
      said.textContent = now
        ? now.state === 'asking'
          ? 'Sending it…'
          : `Making it, ${Math.max(0, Math.round((Date.now() - now.at) / 1000))} s so far…`
        : wrong
          ? ''
          : seen
            ? `${when(seen.at)} · ${money(seen.cost ?? seen.about)}`
            : s?.waits
              ? `An AI is sending ${s.waits === 1 ? 'a picture' : `${s.waits} pictures`}…`
              : s?.byAgent && !s.runs.length
                ? 'Filled in by an AI'
                : '';
      root.closest('.pane')?.classList.toggle('working', !!now);
    }
    let asked = 0;
    async function refresh() {
      clearTimeout(timer);
      const mine = ++asked,
        busy = !!going(),
        before = sent,
        r = await call(`/cards/${p.id}`);
      if (mine !== asked) return;
      if (r.ok && s && (sending || sent !== before)) {
        timer = setTimeout(tick, 1000);
        return;
      }
      if (r.ok) {
        const typed = saving || unsaved || document.activeElement === ask;
        s = { ...r, ...(typed && s ? { ask: s.ask } : {}) };
        if (!typed && ask.value !== s.ask) words.set(s.ask);
        if (busy && !going()) used();
      } else if (r.code === 404 && !s) {
        await flush();
        timer = setTimeout(refresh, 1500);
        return;
      } else if (!s) trouble = r.error;
      draw();
      if (root.isConnected) v.seen = true;
      if (root.isConnected || !v.seen) timer = setTimeout(tick, going() ? 3000 : 60_000);
    }
    function tick() {
      if (!root.isConnected && v.seen) return views.delete(v);
      if (document.hidden) {
        timer = setTimeout(tick, 5000);
        return;
      }
      refresh();
    }
    const v = {
      id: p.id,
      root,
      refresh,
      draw,
      seen: false,
      sent: null,
      saves: () => (saving ? save() : v.sent),
      put(back) {
        sent++;
        if (s) Object.assign(s, back);
        if ('ask' in back) words.set(back.ask);
        trouble = '';
        draw();
      },
    };
    views.add(v);
    draw();
    setTimeout(refresh);
    changed();
    return root;
  }
  /** Put a card's prompt or settings back as they were (undo). It pays for nothing: a clip is made only by a press on Make. */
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
    if ('ask' in back && (pane(id)?.title || '') === titled(now.ask))
      by(() => set(id, { title: titled(back.ask) || undefined })); // a name from where the words came from stays
    return { now: { ...step, words: wordsTurned(step.words) } };
  }
  /** What a card's cords bring now. A made picture gets an id of its own on this card, so that it's offered until it's here, and again once it's taken out. */
  async function bring(id, { text, pictures }) {
    const key = JSON.stringify([text, pictures]);
    if (came.get(id)?.key === key || (!text.length && !pictures.length && !came.has(id))) return;
    const now = { key, text, pictures: pictures.map((x) => ({ ...x })) };
    came.set(id, now);
    for (const x of now.pictures)
      if (x.drawn && x.picture)
        x.id = [
          ...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${id} ${x.picture}`))),
        ]
          .slice(0, 16)
          .map((n) => n.toString(16).padStart(2, '0'))
          .join('');
    for (const v of views) if (v.id === id) v.draw();
  }
  return { view, refresh: refreshAll, rewrite, bring };
}
