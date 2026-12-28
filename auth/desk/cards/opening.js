// "Open with": a file in the card that fits it, the default card for its type or another one (open-rules.js). The file stays in the note its File card had. The
// card it's open in changes in its place, with its name, look and the cords that still fit, and it gives out the file as well.
//
// A note works on the file's text: going back to the File card, or on to another, keeps what was written as the file's next version. A Sample, a Pd patch and a
// custom card only read it.
//
// The desk hands over what it needs, by the names it has there.
import { api, OPEN } from '../shared/api.js';
import { endOf, kindOf, MOST, typeOf } from './file-ends.js';
import { asking, openerFor, OPENERS, openersOf, typeFor, typeName, TYPES } from './open-rules.js';
import { become, loose } from '../basics/owning.js';
import { portsOf } from '../cords/patch.js';
import { get } from '../shared/parts.js';
import { typeIcon } from './dress.js';

const stem = (name) => name.replace(/\.[^.]{1,10}$/, '') || name;
const plain = (text) => text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
const PRIVATE = 'This file is private, so it stays on its File card.';
const same = (a, b) => plain(a).trimEnd() === plain(b).trimEnd();
const hash = (text) => {
  let a = 0x811c9dc5,
    b = 0x1b873593;
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 0x01000193);
    b = Math.imul(b ^ text.charCodeAt(i), 0x5bd1e995);
  }
  return [a, b].map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
};
const send = async (path, method = 'GET', body = null) => {
  try {
    const r = await api(`/desk/api${path}`, {
      method,
      ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
    });
    return { ...(await r.json().catch(() => ({}))), ok: r.ok };
  } catch {
    return { ok: false, error: 'You seem to be offline.' };
  }
};
const patches = () => get('sound/pd-patch.js'); // only once there's a patch
/** Whether a patch uses another of these files. records: how pd-patch.js reads one. */
const usesPatch = (records, text, name) => {
  const as = stem(name);
  return records(text).some((r) => r[1] === 'obj' && (r[4] === as || (r[4] === 'clone' && r.includes(as))));
};
/** How long a sound is, in seconds, or 0 when the browser can't say. */
function secondsOf(file) {
  const url = URL.createObjectURL(file),
    a = document.createElement('audio');
  return new Promise((done) => {
    a.preload = 'metadata';
    a.onloadedmetadata = () => done(Number.isFinite(a.duration) ? a.duration : 0);
    a.onerror = () => done(0);
    setTimeout(() => done(0), 5000);
    a.src = url;
  }).finally(() => {
    a.removeAttribute('src');
    URL.revokeObjectURL(url);
  });
}

export function makeOpening(desk) {
  const { S, board, touch, flash, redraw, held, paneById, filed, noteText, nameStep } = desk,
    may = () => !!S.notes && !OPEN && !S.home,
    known = new Map(), // the note a file is kept in → what fileOf answers of it, or null while that's asked
    busy = new Set();
  const own = () => (S.keys && S.makes ? S.made || [] : []),
    chosen = () => S.settings.openers || null;
  const madeOf = (to) => (to.startsWith('made:') ? own().find((m) => m.id === to.slice(5)) : null);
  const called = (to) => OPENERS[to] || madeOf(to)?.name || 'Custom card';
  const nameOf = (p) => (p.app === 'file' ? filed.here && filed.fileOf(p.id)?.name : p.opened?.title) || p.title || '';
  /** What a card's file is open in now. */
  const openIn = (p) => (p.app === 'made' ? `made:${p.made}` : p.app);

  /** The file a note keeps: { note, name, url }, or { error }. */
  async function kept(piece) {
    const [r, { onlyFile }] = await Promise.all([send(`/notes/${piece}`), get('cards/file-kinds.js')]),
      f = r.ok && !r.note.binned && onlyFile(r.note.body);
    if (!r.ok) return { error: r.error || 'That file can’t be reached just now.' };
    return f ? { note: r.note, name: f.name, url: f.href.split('#')[0] } : { error: 'The file of this card is gone.' };
  }
  const aboutOf = ({ name, url }) => ({ id: url.split('/')[3], name, type: typeOf(name), url });
  async function textAt(url, most) {
    const r = await fetch(url).catch(() => null);
    if (!r?.ok) return { error: 'That file can’t be reached just now.' };
    if (Number(r.headers.get('content-length')) > most) {
      r.body?.cancel();
      return { error: 'That file is too big for this card.' };
    }
    const text = await r.text();
    return text.includes('\0') ? { error: 'That file isn’t text.' } : { text };
  }

  // ---------- making each kind ready, before anything changes on the board ----------
  async function toNote(p, got) {
    // A note is the file's words once more, and only the saved board ties the two. So never for a file no AI may read, which the server looks at again below.
    if (desk.closedToAi(p)) return { error: PRIVATE };
    if (!(await desk.settled())) return { error: 'This board isn’t saved yet. Try again in a moment.' };
    const r = await textAt(got.url, MOST.text);
    if (r.error) return r;
    const body = plain(r.text),
      title = stem(got.name),
      had = p.asNote && (await send(`/notes/${p.asNote}`)); // the note it was open in before, so there's one note for a file and not one for each time
    if (had?.ok && !had.note.binned) {
      const { version } = had.note;
      const put = same(had.note.body, body)
        ? { ok: true }
        : await send(`/notes/${p.asNote}`, 'PUT', { title: had.note.title, body, version });
      if (put.ok) return { next: { app: 'note', piece: p.asNote, title: had.note.title } };
    }
    const made = await send('/notes', 'POST', { title, body, of: got.note.id });
    return made.ok
      ? { next: { app: 'note', piece: made.note.id, title } }
      : { error: made.error || 'The note couldn’t be made just now.' };
  }
  /** A patch, with the files it uses that are on File cards of this board. */
  async function toPd(p, got) {
    const { MAX_PATCH, patchFiles, readPatch, records } = await patches(),
      r = await textAt(got.url, MAX_PATCH * 4);
    if (r.error) return r;
    const files = { [got.name]: r.text },
      near = board().layout.panes.filter(
        (x) => x.app === 'file' && x.id !== p.id && x.piece && endOf(nameOf(x)) === 'pd',
      );
    for (let more = true; more;) {
      more = false;
      for (const x of near) {
        const name = nameOf(x);
        if (Object.hasOwn(files, name) || !Object.values(files).some((text) => usesPatch(records, text, name)))
          continue;
        const f = await kept(x.piece),
          t = f.error ? f : await textAt(f.url, MAX_PATCH * 4);
        if (t.error) return t;
        files[name] = t.text;
        more = true;
      }
    }
    const doc = patchFiles(files, got.name);
    if (doc.problem) return { error: doc.problem };
    return {
      next: { app: 'pd', title: stem(got.name), ports: readPatch(doc).ports },
      after: async () => (await desk.pdPart().come()).use(p.id, doc.files, got.name),
    };
  }
  const ready = {
    file: (p, got) => ({
      next: {
        app: 'file',
        piece: got.note.id,
        title: got.note.title,
        file: kindOf(got.name),
        asNote: p.app === 'note' ? p.piece : undefined,
      },
    }),
    note: toNote,
    pd: toPd,
    sample: (p, got) => ({ next: { app: 'sample', title: stem(got.name) } }),
  };
  const toMade = (m) => ({
    next: { app: 'made', made: m.id, title: m.name, ports: m.ports, fits: 0, ...(m.api ? { api: true } : {}) },
  });

  const sizeOf = (p) => {
    if (p.app === 'file') return [desk.FILE_W, desk.FILE_H];
    if (p.app === 'pd') return [480, 360];
    if (p.app === 'made') return S.made.find((m) => m.id === p.made)?.size || [480, 360];
    const { w, h } = desk.cardSize(p.app);
    return [w, h];
  };
  /** The card in its place, as the other kind. Cords go to the socket of the same name, or else to one of the same type. */
  function swap(p, next, says) {
    const b = board(),
      { layout } = b,
      [w, h] = sizeOf(p),
      given = portsOf(p),
      gives = portsOf(next);
    for (const c of loose(layout, p, next)) {
      const out = c.from === p.id,
        type = given[out ? 'out' : 'in'].find((x) => x.name === c[out ? 'out' : 'in'])?.type,
        to = out && gives.out.find((x) => x.type === type);
      if (to && !layout.cables.some((x) => x !== c && x.from === c.from && x.to === c.to && x.in === c.in))
        c.out = to.name;
      else layout.cables = layout.cables.filter((x) => x !== c);
    }
    if (p.app === 'file') filed.gone(p.id);
    if (p.w === w && p.h === h) [next.w, next.h] = sizeOf(next); // nobody gave it a size of its own
    for (const k of Object.keys(p)) if (!(k in next)) delete p[k];
    Object.assign(p, next);
    if (says) nameStep({ says });
    touch(b);
    redraw(p);
    desk.drawCords();
    desk.flowSoon();
  }

  /** What was written in the note a file is open in, when it isn't in the file yet, or null. */
  async function written(p, got) {
    const text = noteText.get(p.piece) ?? (await send(`/notes/${p.piece}`)).note?.body;
    if (typeof text !== 'string') return null;
    const was = await textAt(got.url, MOST.text);
    return was.error || same(was.text, text) ? null : text;
  }
  /** Open a card's file in another kind of card. byItself: it was just let go on the board, so that's one step with the drop. Answers whether it did. */
  async function openWith(id, to, { byItself = false } = {}) {
    const from = paneById(id),
      piece = from?.app === 'file' ? from.piece : from?.opened?.piece;
    if (!piece || busy.has(id) || held(id) || openIn(from) === to) return false;
    busy.add(id);
    try {
      const got = await kept(piece),
        no = (text) => (flash(text), false);
      if (got.error) return no(got.error);
      const m = madeOf(to);
      if (!m && !Object.hasOwn(ready, to)) return no('That card is gone.');
      const wrote = from.app === 'note' ? await written(from, got) : null,
        by = wrote !== null && to !== 'file' ? 'file' : to, // it goes by the File card, which keeps what was written
        r = by === to && m ? toMade(m) : await ready[by](from, got);
      if (r.error) return no(`${r.error}${byItself ? ' It’s on a File card.' : ''}`);
      const p = paneById(id);
      if (!p || openIn(p) !== openIn(from) || held(id)) return false; // it changed meanwhile
      const opened = { piece, file: kindOf(got.name), title: got.name };
      known.delete(piece);
      swap(
        p,
        become(p, { ...r.next, ...(by === 'file' ? {} : { opened }) }),
        byItself ? '' : `opened ${got.name} in ${called(to)}`,
      );
      await r.after?.();
      if (wrote !== null) {
        const file = new File([wrote], got.name, { type: typeOf(got.name) });
        await new Promise((done) => {
          filed.bring(id, file, got.note, done);
          if (by === to) done();
        });
      }
      if (by === to) return true;
    } finally {
      busy.delete(id);
    }
    return openWith(id, to, { byItself });
  }

  /** Files that were just let go, each kept on its File card now: [{ id, file }]. Each opens in the card for its type. A patch that another of them uses stays a
   *  file, and goes into that one. */
  async function openAll(all) {
    const pds = all.filter((x) => endOf(x.file.name) === 'pd'),
      { MAX_PATCH, records } = pds.length ? await patches() : {},
      texts = new Map(
        await Promise.all(pds.map(async (x) => [x, x.file.size > MAX_PATCH * 4 ? '' : await x.file.text()])),
      );
    for (const x of all) {
      const { name } = x.file;
      if (pds.some((o) => o !== x && o.file.name !== name && texts.has(x) && usesPatch(records, texts.get(o), name)))
        continue;
      const seconds = kindOf(name) === 'audio' ? await secondsOf(x.file) : 0,
        silent = kindOf(name) === 'audio' && !seconds, // this browser finds no sound in it, so there's nothing to play
        fits = silent ? 'file' : openerFor(name, { seconds, chosen: chosen(), made: own() }),
        to = fits === 'note' && desk.closedToAi(paneById(x.id)) ? 'file' : fits;
      if (to !== 'file') await openWith(x.id, to, { byItself: true });
      else {
        const could = asking(own(), chosen()).find(({ types }) => types.includes(typeFor(name)));
        if (could) flash(`${could.m.name} can open this: “Open with” in the card’s menu.`);
      }
    }
  }

  // ---------- the file of a card ----------
  /** { id, name, type, url } of the file a card gives out, or undefined until it's known. A note gives its text as it is now, as text and not by an address. */
  function fileOf(id) {
    const p = board().layout.panes.find((x) => x.id === id);
    if (!p?.opened) return filed.here ? filed.fileOf(id) : undefined;
    const { piece, title } = p.opened;
    if (p.app === 'note') {
      const text = noteText.get(p.piece);
      return typeof text === 'string' ? { id: hash(text), name: title, type: typeOf(title), text } : undefined;
    }
    if (!known.has(piece)) {
      known.set(piece, null);
      kept(piece).then((got) => {
        if (got.error) return setTimeout(() => known.delete(piece), 10_000);
        known.set(piece, aboutOf(got));
        desk.flowSoon();
      });
    }
    return known.get(piece) || undefined;
  }

  // ---------- choosing ----------
  /** Keep a choice from Settings or "Always": { types, opener } or { no }. Answers whether that worked. */
  async function choose(change) {
    const r = await send('/settings', 'PUT', { opens: change });
    if (!r.ok) return false;
    if (r.settings.openers) S.settings.openers = r.settings.openers;
    else delete S.settings.openers;
    desk.cacheSave?.();
    return true;
  }
  const iconFor = (to) => (madeOf(to) ? desk.iconOf({ app: 'made', made: madeOf(to).id }) : typeIcon(to));
  /** "Open with", for a card's menu. */
  function items(p) {
    if (p.app === 'note' && !p.opened)
      return desk.justFile(p)
        ? [{ fix: true, label: 'Show the file as a card', icon: 'clip', onSelect: () => desk.noteToFile(p) }]
        : [];
    if (!may() || !(p.app === 'file' ? p.piece : p.opened)) return [];
    const name = nameOf(p),
      now = openIn(p),
      can = openersOf(name, own()).filter((to) => to !== 'note' || now === 'note' || !desk.closedToAi(p)),
      type = typeFor(name),
      usual = openerFor(name, { chosen: chosen(), made: own() });
    if (can.length < 2 && now === 'file') return [];
    return [
      {
        fix: true,
        label: 'Open with',
        icon: 'clip',
        disabled: S.offline,
        items: () => [
          ...can.map((to) => ({
            label: called(to),
            icon: iconFor(to),
            one: true,
            checked: to === now,
            says: [to === now && 'Now', to === usual && 'Default'].filter(Boolean).join(', '),
            onSelect: () => openWith(p.id, to),
          })),
          'sep',
          now === usual || !can.includes(now)
            ? null
            : {
                label: `Always for ${inWords(type)}`,
                icon: 'pin',
                onSelect: async () =>
                  flash(
                    (await choose({ types: [type], opener: now }))
                      ? `${typeName(type)} open in ${called(now)} from now on.`
                      : 'That didn’t save. Try again in a moment.',
                  ),
              },
          { label: 'Files open in…', icon: 'tune', onSelect: () => desk.settings({ at: 'Files' }) },
        ],
      },
    ];
  }
  /** Its name inside a sentence: "Pd patches" and "PDFs" keep their capitals. */
  const inWords = (type) => {
    const name = typeName(type);
    return /^(?:Pd|PDF|\.|3D)/.test(name) ? name : name[0].toLowerCase() + name.slice(1);
  };
  /** For the page in Settings: a row for each type, { type, name, now, can: [{ to, name }] }, and the custom cards that ask. */
  function forSettings() {
    if (!may()) return null;
    const made = own(),
      others = [
        ...new Set(
          made.flatMap((m) => (m.ports?.in || []).flatMap((x) => x.opens || [])).map((e) => typeFor(`x.${e}`)),
        ),
      ]
        .filter((t) => !Object.hasOwn(TYPES, t))
        .sort();
    return {
      rows: () =>
        [...Object.keys(TYPES), ...others].map((type) => {
          const mine = made.filter((m) =>
              (m.ports?.in || []).some((x) => x.opens?.some((e) => alike(type, typeFor(`x.${e}`)))),
            ),
            hetus = TYPES[type]?.app,
            can = ['file', ...(hetus ? [hetus] : []), ...mine.map((m) => `made:${m.id}`)],
            set = chosen()?.by?.[type];
          return {
            type,
            name: typeName(type),
            now: can.includes(set) ? set : TYPES[type]?.first ? hetus : 'file',
            can: can.map((to) => ({ to, name: called(to) })),
          };
        }),
      asks: () =>
        asking(made, chosen()).map(({ m, types }) => ({
          id: m.id,
          name: m.name,
          types,
          asksWeb: !!m.api,
          ends: [...new Set(m.ports.in.flatMap((x) => x.opens || []))].map((e) => `.${e}`),
        })),
      choose,
    };
  }
  /** A long sound has the endings of a short one. */
  const alike = (a, b) => a === b || (a === 'long' && b === 'sound');
  return { openWith, openAll, fileOf, items, forSettings };
}
