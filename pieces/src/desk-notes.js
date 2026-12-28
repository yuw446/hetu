// The desk's notes: what each address under /desk/notes does with the store. server.js answers with it, and so does Hetu on a person's own computer
// (auth/home/notes.js), which has no service beside it. So this uses only files beside it and Node, and never the kit.
//
// The same store as Claude's tools, each save a version. A save names the version it was made on; if the note moved on since (Claude, another
// device), it answers 409 with the note as it is now, and the desk decides.
import { NotFound, Invalid, splitNote, joinNote } from './store.js';
import { edited } from './edits.js';

const noteOf = (store) => (p) => {
  const { title, body } = splitNote(p.content);
  return {
    id: p.id,
    type: p.type,
    title,
    body,
    tags: p.tags,
    version: p.version,
    created: p.created,
    updated: p.updated,
    ...store.draftNow(p),
    ...(p.meta?.newest ? { newest: true } : {}),
    ...(p.meta?.visited ? { visited: true } : {}),
    ...(p.entries ? { entries: p.entries } : {}),
    ...(p.binned ? { binned: p.binned } : {}),
  };
};
/** owner: whose notes. by: who a version made here is by. Answers (method, path, query, read) => { status, body }: query as URLSearchParams, read() the JSON that was sent. */
export function deskNotes(store, owner, by) {
  const say = (status, body) => ({ status, body }),
    deskNote = noteOf(store);
  return async (method, p, query, read) => {
    const m =
      /^\/desk\/notes(?:\/([A-Za-z0-9]{4,64})(?:\/(history|versions\/(\d+)|restore|bin|unbin|order|entries|keep|draft|check|link|edit|visit))?)?$/.exec(
        p,
      );
    if (!m) return say(404, { error: 'Not found' });
    const [, id, act, n] = m;
    try {
      if (!id && method === 'GET')
        return say(200, {
          notes: store.search(owner, {
            query: query.get('q') || '',
            limit: 200,
            binned: query.get('bin') === '1',
          }),
        });
      if (!id && method === 'POST') {
        const b = (await read()) || {};
        if (!String(b.title ?? '').trim()) return say(400, { error: 'A note needs a title.' });
        return say(201, {
          note: deskNote(
            store.createNote(owner, {
              text: joinNote(b.title, b.body),
              tags: b.tags,
              by,
              ...(b.linked === true ? { meta: { linked: true }, note: 'From a link' } : {}),
            }),
          ),
        });
      }
      if (id && !act && method === 'GET') return say(200, { note: deskNote(store.get(owner, id, { binned: true })) });
      if (id && !act && method === 'PUT') {
        const b = (await read()) || {};
        const cur = store.get(owner, id);
        if (b.version !== undefined && Number(b.version) !== cur.version)
          return say(409, { error: 'This note changed since you opened it.', note: deskNote(cur) });
        const was = splitNote(cur.content);
        const text =
          b.title === undefined && b.body === undefined
            ? undefined
            : joinNote(b.title ?? was.title, b.body ?? was.body);
        const from =
          b.from && /^[a-f0-9]{24}$/.test(b.from.run)
            ? { run: b.from.run, note: `saved in ${String(b.from.program).slice(0, 40)}` }
            : typeof b.card === 'string' && b.card.trim()
              ? { note: `ticked in the card “${b.card.trim().slice(0, 60)}”` }
              : {};
        const out = store.saveNote(owner, id, { text, tags: b.tags, by, ...from });
        return say(200, { note: deskNote(out), ...(out.unchanged ? { unchanged: true } : {}) });
      }
      // Whether its versions are as they were signed, with the entries that show it.
      if (act === 'check' && method === 'GET')
        return say(200, { check: await store.check(owner, id), ...store.entries(owner, id) });
      // At which version of another note this one links to it, or since when it links to a card on a board.
      if (act === 'link' && method === 'GET') {
        const g = (k) => query.get(k) || '',
          l = g('card')
            ? store.linkToCard(owner, id, g('card'))
            : store.link(owner, id, g('to'), g('title'), Math.trunc(Number(g('v'))) || 0);
        return l ? say(200, l) : say(404, { error: 'That link isn’t saved yet.' });
      }
      if (act === 'history' && method === 'GET') return say(200, store.history(owner, id));
      if (n && method === 'GET') {
        const v = store.version(owner, id, Number(n));
        const { title, body } = splitNote(v.content);
        return say(200, { version: { ...v, content: undefined, title, body } });
      }
      // What Claude Code suggested in a Work chat (auth/src/agents/note-offers.js): with try it only says what would change, and otherwise it's saved
      // as Claude's. It's for that server alone, which gives the desk's page no way here. A note on a sensitive card is refused here too.
      if (act === 'edit' && method === 'POST') {
        const b = (await read()) || {},
          cur = store.get(owner, id);
        if (store.heldFrom(owner, id)) return say(423, { error: 'This note is on a card that’s locked or private.' });
        const { text, parts } = edited(cur.content, b, store.growth(cur));
        if (b.try) return say(200, { note: deskNote(cur), parts });
        // seen: what its owner read before the press. When it would come out different by now, they read it anew.
        if (b.seen !== undefined && JSON.stringify(b.seen) !== JSON.stringify(parts))
          return say(409, { error: 'The note changed since.', parts });
        const out = store.saveNote(owner, id, { text, by: 'Claude' });
        return say(200, { note: deskNote(out), parts, before: cur.version });
      }
      // A friend wrote in it during a live show (auth/src/friends/writing.js), which says what they may. Like edit, the desk's page gets no way here.
      if (act === 'visit' && method === 'POST') {
        const b = (await read()) || {};
        if (!Number.isInteger(b.only) || typeof b.body !== 'string' || !/^[a-f0-9]{24}$/.test(b.run))
          return say(400, { error: 'Not like that.' });
        if (store.heldFrom(owner, id)) return say(423, { error: 'This note is on a card that’s locked or private.' });
        const out = store.visit(owner, id, { only: b.only, body: b.body, by: `visitor:${b.visitor}`, run: b.run });
        return out
          ? say(200, { note: deskNote(out), ...(out.unchanged ? { unchanged: true } : {}) })
          : say(409, { error: 'The note changed since.', note: deskNote(store.get(owner, id)) });
      }
      if (act === 'restore' && method === 'POST') {
        const b = (await read()) || {},
          cur = store.get(owner, id);
        if (b.only !== undefined && Number(b.only) !== cur.version)
          return say(409, { error: 'The note changed since.', note: deskNote(cur) });
        return say(200, { note: deskNote(store.restore(owner, id, Number(b.version), by)) });
      }
      // A version kept as a draft, with a line on why, or not one any more (off).
      if (act === 'draft' && method === 'POST') {
        const b = (await read()) || {},
          v =
            b.off === true
              ? store.dropDraft(owner, id, Number(b.version))
              : store.keepDraft(owner, id, Number(b.version), b.why);
        return say(200, { version: { ...v, content: undefined } });
      }
      // Newest or oldest first, and a text that goes where new ones go (order.js).
      if (act === 'order' && method === 'PUT') {
        const b = (await read()) || {};
        return say(200, { note: deskNote(store.setOrder(owner, id, b.newest === true, by)) });
      }
      if (act === 'entries' && method === 'PUT') {
        const b = (await read()) || {};
        return say(200, { note: deskNote(store.showEntries(owner, id, b.newest === true)) });
      }
      if (act === 'keep' && method === 'POST') {
        const b = (await read()) || {};
        return say(200, { note: deskNote(store.addText(owner, id, b.text, by)) });
      }
      if (act === 'bin' && method === 'POST') return say(200, store.toBin(owner, id));
      if (act === 'unbin' && method === 'POST') return say(200, { note: deskNote(store.fromBin(owner, id)) });
      return say(405, { error: 'Not here.' });
    } catch (e) {
      if (e instanceof NotFound) return say(404, { error: e.message });
      if (e instanceof Invalid) return say(400, { error: e.message });
      throw e;
    }
  };
}
