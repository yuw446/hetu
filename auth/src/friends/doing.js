// What somebody who works together on a board (together.js) does there: the one way in from their page to their host's board.
//   - Their page sends small steps, never a board: { do: 'set', card, … }, 'add', 'close', 'cord' or 'uncord'. A step is made anew from what may.js names. All else in it is left out, and a
//     step that isn't known is refused.
//   - Cards go by the ids they have in the show. Whatever isn't shown can't be named, so it can't be touched either.
//   - A value or a cord counts only where everything it leads to is harmless, on every board, looked at again each time.
//   - What passes goes into the board as it's saved at that moment, by the same way as any save, with its locks and limits. It's kept who did what until the show is over, to be taken back.
import crypto from 'node:crypto';
import { LEAD_KINDS } from '../../desk/agents/level-kinds.js';
import { risksAhead } from '../../desk/agents/risks.js';
import { ahead } from '../../desk/agents/uses.js';
import { joined } from '../../desk/boards/nest.js';
import { circles, plugged, portsOf, refusal, sameCord } from '../../desk/cords/patch.js';
import { DIAL_SETS, dialOf, plainDial, writtenIn } from '../../desk/cards/dial-rules.js';
import { ADDS, CORDS, HARMLESS, LIMITS, LOOKS, OWN, PLACE, SETS, STANDS } from './may.js';
import { settled } from './setting.js';

const MINUTE = 60_000,
  THEIR_ID = /^p-[a-z0-9]{8,36}$/,
  PORT = /^[a-z][a-z0-9_-]{0,19}$/,
  bad = (status, error) => ({ status, error });
const pick = (from, names) => Object.fromEntries(names.filter((k) => Object.hasOwn(from, k)).map((k) => [k, from[k]]));
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const setDial = (p, dial) => void (dial ? (p.dial = dial) : delete p.dial);
/** Plain values only: a number, a short text or a yes. */
const isPlain = (v) =>
  v === null ||
  typeof v === 'boolean' ||
  (typeof v === 'string' && v.length <= 80) ||
  (typeof v === 'number' && Number.isFinite(v));

/** desk: boards/desk.js. made: custom/made.js. together: together.js. newNote(email): a new, empty note, its id. binNote(email, id): that one goes to the bin. noteAdded(show): it's among the show's now.
 *  allows(show, who): what this person may do here at all, { use, notes, change, add }: asked anew each time. */
export function makeDoing({
  desk,
  made,
  together,
  newNote = null,
  binNote = async () => {},
  noteAdded = async () => {},
  allows = () => ({ use: true, notes: true, change: true, add: true }),
  most = LIMITS.adds,
  now = Date.now,
}) {
  /** Whether all that this card leads to is harmless, itself too: a kind of card that's named in may.js, and none of the risks that the board's window says
   *  people can't start (desk/agents/risks.js). layout: the board as it would be. */
  function harmless(s, layout, id) {
    if (!HARMLESS.has(layout.panes.find((p) => p.id === id)?.app)) return false; // a stack counts by its cards further on, and may have none
    const e = s.email,
      boards = joined(
        desk.list(e).map((b) => (b.id === s.board ? { ...b, layout } : b)),
        true,
      ),
      shut = new Set([...desk.privateCards(e), ...desk.rowCards(e), ...desk.locks.list(e)]),
      facts = { hosts: (p) => made.reach(e, p.made)?.hosts ?? null };
    if (risksAhead(boards, id, facts, { fed: true }).some((r) => r.kind === 'unknown' || LEAD_KINDS.includes(r.kind)))
      return false;
    return ahead(boards, id).every(({ pane: p }) => {
      if (!HARMLESS.has(p.app) || shut.has(p.id)) return false;
      if (p.app !== 'made') return true;
      const a = made.get(e, p.made);
      return !!a && !a.hosts.length && !p.api;
    });
  }
  const hostOf = (s) => s.by || 'Whoever shares this board';

  /** One step on this layout. Answers { did } or { no }. did: { kind, card, was, is }, by the cards' real ids. */
  function step(s, layout, who, x, notes, may) {
    const known = (id) => s.cards.find((c) => c.id === id),
      paneOf = (c) => c && layout.panes.find((p) => p.id === c.real),
      mine = (c) => c.by === who;
    if (x.do === 'set') {
      const c = known(x.card) || s.stacks?.find((y) => y.id === x.card),
        p = paneOf(c);
      if (!p) return { no: 'That card isn’t here any more.' };
      const to = pick(x, [
        ...PLACE,
        ...(STANDS[p.app] || []),
        ...(SETS[p.app] || []),
        ...(mine(c) ? OWN[p.app] || [] : []),
      ]);
      if (Object.keys(to).some((k) => !((SETS[p.app] || []).includes(k) ? may.use : may.change)))
        return { no: `${hostOf(s)} lets you look here, not change it.` };
      const set = settled(p, pick(to, SETS[p.app] || []));
      if (!set) return { no: 'It can’t be set to that.' };
      Object.assign(to, set);
      if (!Object.keys(to).length || !Object.entries(to).every(([k, v]) => k in set || isPlain(v)))
        return { no: `Only ${hostOf(s)} can change that.` };
      for (const k of ['x', 'y', 'w', 'h'])
        if (k in to && typeof to[k] !== 'number') return { no: 'That isn’t a place.' };
      if (Object.keys(to).some((k) => !LOOKS.has(k)) && !harmless(s, layout, p.id))
        return { no: `This one sets more than you see, so only ${hostOf(s)} can move it.` };
      const inDial = p.app === 'slider' ? DIAL_SETS.filter((k) => k in to) : [],
        had = dialOf(p) || {},
        was = Object.fromEntries(Object.keys(to).map((k) => [k, (inDial.includes(k) ? had[k] : p[k]) ?? null]));
      if (inDial.length) {
        if (inDial.some((k) => ['label', 'unit'].includes(k))) p.guest = true;
        setDial(p, writtenIn(p, { ...had, ...pick(to, inDial) }, true));
        for (const k of inDial) to[k] = p.dial?.[k] ?? null; // as it was taken
      }
      for (const [k, v] of Object.entries(to))
        if (inDial.includes(k)) continue;
        else if (v === null || v === false || v === '') delete p[k];
        else p[k] = v;
      return { did: { kind: 'set', card: p.id, was, is: to, ...(had.theirs ? { theirs: had.theirs } : {}) } };
    }
    if (x.do === 'add') {
      const id = String(x.card ?? '');
      if (!may.add) return { no: `${hostOf(s)} doesn’t let you add cards here.` };
      if (!ADDS.has(x.app)) return { no: 'That kind of card can’t be added here yet.' };
      if (!THEIR_ID.test(id) || known(id) || s.gone.includes(id)) return { no: 'That card is here already.' };
      // A note was counted before it was made.
      if ((x.app === 'note' && !s.trial ? !notes.length : true) && addedBy(s, who) >= most)
        return { no: `That’s as many cards as you can add ${s.stays ? 'today' : 'this time'}.` };
      if (s.stays && s.cards.filter((c) => c.by).length >= LIMITS.addsOpen)
        return { no: 'That’s as many added cards as fit on a shared board.' };
      if (x.app === 'note' && !notes.length) return { no: 'A new note can’t be made just now.' };
      const at = pick(x, ['x', 'y', 'w', 'h']);
      if (!['x', 'y', 'w', 'h'].every((k) => typeof at[k] === 'number' && Number.isFinite(at[k])))
        return { no: 'That isn’t a place.' };
      const real = `p-${crypto.randomBytes(8).toString('hex')}`,
        p = {
          id: real,
          app: x.app,
          ...at,
          ...(x.app === 'note' ? { piece: notes.shift(), title: 'Untitled note' } : {}),
          ...(x.app === 'slider' ? { guest: true } : {}),
        };
      layout.panes.push(p);
      if (Array.isArray(layout.deck)) layout.deck.push(real);
      return { did: { kind: 'add', card: real, out: id, app: x.app, ...(p.piece ? { piece: p.piece } : {}) } };
    }
    if (x.do === 'close') {
      const c = known(x.card),
        p = paneOf(c);
      if (!p) return { did: null };
      if (!mine(c)) return { no: `Only ${hostOf(s)} can close this card.` };
      const seen = together.cordsOf(s, layout).map(([cord]) => cord),
        cords = layout.cables.filter((y) => y.from === p.id || y.to === p.id);
      if (cords.some((y) => !seen.includes(y))) return { no: `${hostOf(s)} uses this card, so it stays.` };
      if (cords.some((y) => !harmless(s, layout, y.to)))
        return { no: `That leads on to something only ${hostOf(s)} can change.` };
      layout.panes = layout.panes.filter((y) => y !== p);
      layout.cables = layout.cables.filter((y) => !cords.includes(y));
      if (Array.isArray(layout.deck)) layout.deck = layout.deck.filter((y) => y !== p.id);
      return { did: { kind: 'close', card: p.id, out: c.id, pane: p, cords } };
    }
    if (x.do === 'cord' || x.do === 'uncord') {
      if (!may.change) return { no: `${hostOf(s)} lets you look here, not change it.` };
      const [a, b] = [known(x.from), known(x.to)],
        [from, to] = [paneOf(a), paneOf(b)];
      if (!from || !to || !PORT.test(String(x.out)) || !PORT.test(String(x.in)))
        return { no: 'That card isn’t here any more.' };
      const cord = { from: from.id, out: x.out, to: to.id, in: x.in },
        seen = together.cordsOf(s, layout).map(([c]) => c);
      if (x.do === 'uncord') {
        const has = seen.find((c) => sameCord(c, cord));
        if (!has) return { did: null };
        if (!harmless(s, layout, to.id)) return { no: `That leads on to something only ${hostOf(s)} can change.` };
        layout.cables = layout.cables.filter((c) => c !== has);
        return { did: { kind: 'uncord', card: to.id, cord: has } };
      }
      if (seen.some((c) => sameCord(c, cord))) return { did: null };
      const type = portsOf(from).out.find((o) => o.name === cord.out)?.type,
        no = !CORDS.has(type)
          ? 'That cord can’t be plugged in here.'
          : refusal(layout, cord) || (circles(layout, cord) ? 'That would make a loop.' : '');
      if (no) return { no };
      const cables = plugged(layout, cord),
        off = layout.cables.filter((c) => !cables.includes(c));
      if (off.some((c) => !seen.includes(c))) return { no: `${hostOf(s)} has something plugged in there already.` };
      if (!harmless(s, { ...layout, cables }, from.id))
        return { no: `That leads on to something only ${hostOf(s)} can change.` };
      layout.cables = cables;
      return { did: { kind: 'cord', card: to.id, cord, off } };
    }
    return { no: 'That can’t be done here.' };
  }

  function often(s, who) {
    const key = `do ${who}`,
      times = (s.times.get(key) || []).filter((t) => now() - t < MINUTE);
    s.times.set(key, [...times, now()]);
    return times.length >= LIMITS.often;
  }
  /** Changes of the same fields of one card that follow each other are one thing they did, from how it was at first. */
  function note(s, who, did) {
    // A card of their own that's closed again leaves nothing to take back.
    if (did.kind === 'close' && s.did.some((d) => d.kind === 'add' && d.card === did.card)) {
      s.did = s.did.filter((d) => d.card !== did.card && d.cord?.from !== did.card);
      return;
    }
    const last = s.did.findLast((d) => d.who === who && d.card === did.card);
    if (
      did.kind === 'set' &&
      last?.kind === 'set' &&
      same(Object.keys(last.is), Object.keys(did.is)) &&
      now() - last.at < 2 * MINUTE
    )
      return Object.assign(last, { is: did.is, at: now() });
    s.did.push({ ...did, who, n: (s.didN = (s.didN || 0) + 1), at: now() });
    if (s.did.length > 500) s.did.shift();
  }
  /** How many cards they added, also those that are gone again: a note that's made stays among its owner's. */
  const addedBy = (s, who) => s.adds.get(who) || 0;
  /** What the show knows of its cards, after these steps. */
  function follow(s, who, dids) {
    const { what } = s; // so that an Update keeps what they added
    for (const d of dids) {
      if (d.kind === 'add') {
        if (d.app !== 'note' || s.trial) s.adds.set(who, addedBy(s, who) + 1);
        what.cards = [...(what.cards || []), d.card];
        if (d.piece) what.writes = [...(what.writes || []), d.card];
        s.cards.push({
          ...{
            id: d.out,
            real: d.card,
            kind: d.app,
            by: who,
            kinds: new Map(),
            ends: new Map(),
            limits: { low: 0, high: 1 },
          },
          ...{ include: true, knew: [], held: false, page: '', out: { id: d.out, kind: d.app, name: '', saved: null } },
          ...(d.piece ? { piece: d.piece, may: true } : {}),
        });
      }
      if (d.kind === 'close') {
        s.cards = s.cards.filter((c) => c.real !== d.card);
        what.cards = what.cards.filter((id) => id !== d.card);
        what.writes = (what.writes || []).filter((id) => id !== d.card);
        s.gone.push(d.out);
      }
    }
  }
  function save(s, b, layout) {
    const r = desk.put(s.email, b.id, { ...b, layout }, 'friend');
    return r.status === 200 ? null : r;
  }

  /** What one of them did: { steps }. Answers { status, refused: [why], board }, the board as they get it now. */
  async function act({ s, guest }, body) {
    if (!s.what.together) return bad(403, 'This board is only to look at.');
    if (guest.owner) return bad(403, 'This is your own preview. Your friends can change things here.');
    if (!s.people.has(guest.who)) return bad(403, 'You can’t change anything here any more.');
    const steps = Array.isArray(body.steps) ? body.steps.filter((x) => x && typeof x === 'object') : [];
    if (!steps.length || steps.length > LIMITS.steps) return bad(400, 'Not like that.');
    if (often(s, guest.who)) return bad(429, 'That’s often in a short time.');
    const here = together.boardOf(s);
    if (!here) return bad(404, 'The board isn’t there any more.');
    // The steps are tried on a copy first. Only for a note that would come onto the board one is made, and it counts from here on, whatever becomes of it.
    const notes = [],
      wants = newNote ? tried(s, here.layout, guest.who, steps) : 0;
    s.adds.set(guest.who, addedBy(s, guest.who) + wants);
    for (let i = 0; i < wants; i++) {
      const id = await newNote(s.email).catch(() => null);
      if (id) notes.push(id);
    }
    try {
      return await done(s, guest, steps, notes);
    } finally {
      for (const id of notes) await binNote(s.email, id).catch(() => {}); // those that no card took
    }
  }
  /** How many notes these steps would put on the board. Nothing of the show or the board is changed. */
  function tried(s, was, who, steps) {
    const copy = {
        ...s,
        ...{ trial: true, cards: [...s.cards], gone: [...s.gone], did: [], adds: new Map(s.adds), what: { ...s.what } },
      },
      layout = structuredClone(was),
      may = allows(s, who);
    let n = 0;
    for (const x of steps) {
      const { did } = step(copy, layout, who, x, ['trial'], may);
      if (did?.kind === 'add') follow(copy, who, [did]);
      if (did?.kind === 'add' && did.app === 'note') n++;
    }
    return n;
  }
  /** The steps, for good. notes: new ones, for the cards that want one. Those that are left stay in it. */
  async function done(s, guest, steps, notes) {
    // From here on nothing is waited for: the board can't change between being read and being saved.
    if (!s.people.has(guest.who) || s.until <= now()) return bad(403, 'You can’t change anything here any more.');
    const b = together.boardOf(s);
    if (!b) return bad(404, 'The board isn’t there any more.');
    const layout = structuredClone(b.layout),
      may = allows(s, guest.who),
      refused = [],
      dids = [];
    for (const x of steps) {
      const { no, did } = step(s, layout, guest.who, x, notes, may);
      if (no) refused.push(no);
      if (did) dids.push(did);
      if (did?.kind === 'add') follow(s, guest.who, [did]); // so that the next step can name it
    }
    if (dids.length) {
      const no = save(s, b, layout);
      if (no) {
        const added = new Set(dids.filter((d) => d.kind === 'add').map((d) => d.card));
        s.cards = s.cards.filter((c) => !added.has(c.real));
        notes.push(...dids.flatMap((d) => (d.kind === 'add' && d.piece) || []));
        for (const k of ['cards', 'writes']) s.what[k] = (s.what[k] || []).filter((id) => !added.has(id));
        return {
          status: 200,
          refused: [no.error && no.status !== 409 ? 'That couldn’t be saved.' : 'Try again.'],
          board: together.now(s),
        };
      }
      follow(
        s,
        guest.who,
        dids.filter((d) => d.kind !== 'add'),
      );
      for (const d of dids) note(s, guest.who, d);
      if (dids.some((d) => d.piece)) await noteAdded(s);
      together.send(s);
    }
    return { status: 200, refused: [...new Set(refused)], board: together.now(s) };
  }

  /** What they did, for its owner: [{ who, n, at, kind, card, app }], the newest first. */
  const did = (s) =>
    s.did
      .map(({ who, n, at, kind, card, app, is, cord }) => ({
        ...{ who, n, at, kind, card },
        ...(app ? { app } : {}),
        ...(is ? { what: Object.keys(is) } : {}),
        ...(cord ? { from: cord.from } : {}),
      }))
      .reverse();
  /** Take back what one of them did, or only one thing (n): the last first, and only what's still as they left it. Answers how many. */
  function back(s, who, n = 0) {
    const b = together.boardOf(s),
      layout = b && structuredClone(b.layout),
      all = s.did.filter((d) => d.who === who && (!n || d.n === n)).reverse();
    if (!b || !all.length) return bad(404, 'There’s nothing to take back any more.');
    let done = 0;
    const has = (id) => layout.panes.find((p) => p.id === id);
    for (const d of all) {
      const p = has(d.card);
      if (d.kind === 'set' && p) {
        for (const [k, v] of Object.entries(d.was))
          if (p.app === 'slider' && DIAL_SETS.includes(k)) {
            if (!same(dialOf(p)?.[k], d.is[k])) continue;
            setDial(p, writtenIn(p, { ...plainDial(p), [k]: v }, !!d.theirs?.includes(k)));
            done++;
          } else if (same(p[k], d.is[k] || null)) {
            if (v === null) delete p[k];
            else p[k] = v;
            done++;
          }
      } else if (d.kind === 'add' && p) {
        layout.panes = layout.panes.filter((x) => x !== p);
        layout.cables = layout.cables.filter((c) => c.from !== p.id && c.to !== p.id);
        if (Array.isArray(layout.deck)) layout.deck = layout.deck.filter((x) => x !== p.id);
        done++;
      } else if (d.kind === 'close' && !p) {
        layout.panes.push(d.pane);
        layout.cables.push(...d.cords.filter((c) => has(c.from) && has(c.to)));
        done++;
      } else if (d.kind === 'cord' && layout.cables.some((c) => sameCord(c, d.cord))) {
        layout.cables = [
          ...layout.cables.filter((c) => !sameCord(c, d.cord)),
          ...d.off.filter((c) => has(c.from) && has(c.to)),
        ];
        done++;
      } else if (d.kind === 'uncord' && has(d.cord.from) && p && !refusal(layout, d.cord)) {
        layout.cables = plugged(layout, d.cord);
        done++;
      }
    }
    const no = done && save(s, b, layout);
    if (no) return bad(no.status, no.error || 'The board changed just now. Try again.');
    s.did = s.did.filter((d) => !all.includes(d));
    return { status: 200, back: done };
  }
  return { act, did, back, harmless };
}
