// Their things from the Invento app, copied into the inventory here: a page over the Boxes card (inventory-boxes.js) that says first what will come. The server copies the
// boxes and the items (src/cards/from-invento.js); the photos come through here one by one, made smaller like any other. Invento keeps everything as it is.
import { api } from '../shared/api.js';
import { AT, MOST, boxTitle, countOf } from './inventory-rules.js';
import { unread } from './photo.js';

const TRIES = 5; // Invento lets so many questions through in a minute, and the photos wait for the next one
const LONG = () => ({ signal: AbortSignal.timeout(120_000) }); // someone else's may come first
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** What's coming, for every Boxes card of this page. on: a card's page is open. plan: what would come. run: { n, of, name } while photos are on their way. */
export function makeBring(kit, may) {
  const it = { may, plan: null, bad: '', busy: false, run: null, came: null, go, see };
  const { call, look, sendPhoto, items, draw } = kit;

  async function see() {
    if (it.busy) return;
    Object.assign(it, { plan: null, bad: '', came: null, busy: true });
    draw();
    const r = await call('/invento', 'GET', null, LONG());
    Object.assign(it, r.ok ? { plan: r } : { bad: r.error }, { busy: false });
    draw();
  }
  /** One photo as Invento has it: { of, id, file }, { of } when it can't come, or { error }. */
  async function photo(item, n) {
    for (let i = 1; ; i++) {
      try {
        const r = await api(`${AT}/invento/photo?item=${item}&n=${n}`, { signal: AbortSignal.timeout(60_000) }),
          id = r.headers.get('x-photo');
        if (r.ok && id) return { id, of: Number(r.headers.get('x-photos')), file: await r.blob() };
        const said = await r.json().catch(() => ({}));
        if (r.ok) return { of: said.of, rest: said.rest };
        if (i >= TRIES || r.status < 500) return { error: said.error || 'That didn’t work. Try again in a moment.' };
      } catch {
        if (i >= TRIES) return { error: 'Hetu can’t be reached just now.' };
      }
      await wait(4000 * i);
    }
  }
  /** All of one item's photos. Answers { left }, how many had to stay behind, { gone } or { error }. */
  async function photosOf(item) {
    let left = 0;
    for (let n = 0, of = 1; n < of; n++) {
      const here = () => items().find((x) => x.id === item)?.photos;
      if (!here()) await look(); // the page may not have heard of it yet
      const has = here();
      if (!has) return kit.failed() ? { error: 'Hetu can’t be reached just now.' } : { gone: true }; // or it was removed here meanwhile
      if (n >= MOST.photos) return { left: left + of - n };
      const got = await photo(item, n);
      if (got.error) return got;
      if (got.rest) return { left: left + got.of - n };
      of = got.of;
      if (n >= of || (got.id && has.includes(got.id))) continue;
      if (!got.file || has.length >= MOST.photos) {
        left++;
        continue;
      }
      const no = await sendPhoto(item, got.file, got.id);
      if (no === unread(got.file)) left++;
      else if (no) return { error: no };
    }
    return { left };
  }
  async function go() {
    if (it.busy) return;
    Object.assign(it, { busy: true, bad: '' });
    draw();
    const r = await call('/invento', 'POST', {}, LONG());
    if (r.ok) {
      await look();
      const came = { boxes: r.boxes, items: r.items, cut: r.cut, left: 0, missing: [] };
      for (const [n, x] of r.photos.entries()) {
        it.run = { n, of: r.photos.length, name: x.name };
        draw();
        const got = await photosOf(x.id);
        if (got.error) {
          it.bad = `${got.error} What’s here stays, and you can go on from there.`;
          break;
        }
        if (got.gone) continue; // once it's put back, its photos can still come
        came.left += got.left;
        if (got.left) came.missing.push(x.name || 'No name');
        await call('/invento', 'POST', { done: x.id });
      }
      if (!it.bad) it.came = came;
    } else it.bad = r.error;
    Object.assign(it, { busy: false, run: null });
    if (it.bad && r.ok) {
      const next = await call('/invento', 'GET', null, LONG());
      if (next.ok) it.plan = next;
    }
    draw();
  }
  return it;
}

/** The page of it on one Boxes card, the button that opens it and the bar under it. changed(): it was opened or closed. */
export function bringPart(kit, changed) {
  const { h, bring } = kit,
    { el, fill, iconButton } = h;
  let on = false,
    was = '';
  const turn = (v) => {
    on = v;
    changed();
    (on ? close : open).focus({ preventScroll: true });
  };
  const open = iconButton('download', 'Bring in your things from Invento', () => {
      if (!bring.busy) bring.see();
      turn(true);
    }),
    close = iconButton('back', 'Back to the boxes', () => turn(false)),
    start = el('button', {
      type: 'button',
      class: 'card-go',
      onclick: () => (bring.plan ? bring.go() : bring.see()),
    }),
    figure = el('p', { class: 'card-figure', role: 'status' });
  // While there's nothing here yet, the way in is said in words, where the boxes will be.
  const first = el(
    'button',
    { type: 'button', class: 'inv-first', onclick: () => open.click() },
    'Bring in from Invento',
  );
  const bar = el('div', { class: 'inv-bring-bar' }, close, figure, start),
    root = el('div', { class: 'inv-bring' });

  /** What the page says: { title, lines, rows, bad } */
  function words() {
    const { plan: p, came, run, busy, bad } = bring;
    if (run)
      return {
        title: 'Bringing in the photos',
        lines: [run.name || 'No name', 'Keep Hetu open until they’re here. If it closes, you can go on later.'],
      };
    if (came)
      return {
        title: came.items || came.boxes ? 'Everything is here' : 'The photos are here',
        lines: [
          came.items || came.boxes
            ? `${countOf(came.items, 'item')} and ${countOf(came.boxes, 'box', 'boxes')} came in.`
            : '',
          came.left
            ? `${countOf(came.left, 'photo')} couldn’t come, too large or more than ${MOST.photos} on one item: ${came.missing.slice(0, 5).join(', ')}${came.missing.length > 5 ? '…' : ''}.`
            : '',
          came.cut.length ? `Changed a little to fit: ${came.cut.join(', ')}.` : '',
          'Invento still has its own. A change in one doesn’t show in the other.',
        ],
      };
    if (!p) return { title: 'From Invento', lines: [bad || (busy ? 'Looking in Invento…' : '')], bad: !!bad };
    if (!p.items && !p.boxes.length && !p.waiting)
      return {
        title: 'Nothing new in Invento',
        lines: [p.here ? `${countOf(p.here, 'item')} came in before.` : 'You have no items there.'],
      };
    return {
      title: 'From Invento',
      rows: [
        ...p.boxes.map((b) => [boxTitle(b), b.name ? b.code : '', b.items]),
        ...(p.loose ? [['In no box', '', p.loose]] : []),
      ],
      lines: [
        bad,
        p.waiting ? `${countOf(p.waiting, 'item')} still ${p.waiting === 1 ? 'misses' : 'miss'} photos.` : '',
        p.more ? 'You have more there than can come. These are the ones changed last.' : '',
        p.here
          ? `${countOf(p.here, 'item')} came in before and ${p.here === 1 ? 'stays' : 'stay'} as ${p.here === 1 ? 'it is' : 'they are'} here.`
          : '',
        'They’re copied, with their photos. Invento keeps its own, and a change in one won’t show in the other.',
      ],
      bad: !!bad,
    };
  }
  function draw() {
    const none = kit.ready() && !kit.boxes().length && !kit.items().length;
    first.hidden = on || !none || !bring.may();
    open.hidden = on || !first.hidden || !bring.may();
    bar.hidden = root.hidden = !on;
    if (!on) return;
    const { plan: p, came, run, busy, bad } = bring,
      { title, lines, rows = [], bad: wrong } = words(),
      key = JSON.stringify([title, lines, rows, wrong]);
    if (key !== was) {
      was = key;
      fill(
        root,
        el('p', { class: 'inv-bring-title' }, title),
        rows.length
          ? el(
              'ul',
              {},
              rows.map(([name, code, n]) =>
                el('li', {}, el('span', {}, name, code ? el('small', {}, code) : null), el('small', {}, String(n))),
              ),
            )
          : null,
        lines.filter(Boolean).map((l, i) => el('p', { class: wrong && !i ? 'bad' : '' }, l)),
      );
    }
    const some = p && (p.items || p.boxes.length || p.waiting);
    start.hidden = !!came || busy || !(some || bad);
    start.textContent = !p ? 'Try again' : p.items || p.boxes.length ? 'Bring in' : 'Go on';
    fill(
      figure,
      run
        ? [el('b', {}, `${run.n + 1}`), ' ', el('span', {}, `of ${run.of}`)]
        : some && !came
          ? [
              el('b', {}, String(p.items || p.waiting)),
              ' ',
              el('span', {}, (p.items || p.waiting) === 1 ? 'item' : 'items'),
            ]
          : [],
    );
  }
  return { root, bar, open, first, draw, shown: () => on };
}
