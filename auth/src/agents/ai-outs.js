// What the Connected AIs card gives other cards: each call an AI made, and that one waits for a yes. The page only shows it: what goes
// off is decided here, from what the graph reported (live.js), also with no page open.
//
// An AI can set this off just by calling a tool, so whatever it sets off counts as started by an agent. When that could spend a run, send
// something out or change rows, nothing leaves the card until the person says yes to that one time (reachOf in desk/agents/ais-out.js).
// It carries the name the person gave the AI, or "AI 1", the tool's name from Hetu's own list, how it ended and when. Never what was
// said, and never what a program calls itself.
//
// Nothing in a chain on the desk calls Hetu's MCP, so a card can't set itself off from here. An AI elsewhere that reads a chain's answer
// could still go round, so it goes off at most once a minute and 30 times an hour. That's counted for the person, over all their cards
// and through a restart, and what's over is dropped. A yes that's waited for has a count of its own: a busy AI can't silence the chime.
import crypto from 'node:crypto';
import { reachOf, startsOf, OUTS } from '../../desk/agents/ais-out.js';
import { offAt } from '../../desk/boards/layers.js';
import { joined } from '../../desk/boards/nest.js';
import { running } from '../../desk/agents/board-ai.js';
import { feeders } from '../../desk/agents/uses.js';
import { armedOn } from './armed.js';
import { NO_TRAIL } from '../system/trail.js';

const MINUTE = 60_000,
  HOUR = 60 * MINUTE,
  AN_HOUR = 30;
/** What a yes doesn't look at in a card: where it sits, how it looks, and a knob that's turned. */
export const ASIDE = new Set([
  'x',
  'y',
  'w',
  'h',
  'fits',
  'collapsed',
  'sockets',
  'folded',
  'column',
  'arrange',
  'folder',
  'open',
  'view',
  'faces',
  'front',
  'names',
  'icon',
  'colour',
  'edge',
  'edgeColour',
  'value',
  'knob',
  'frozen',
  'keeps',
]);
const sha = (x) => crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex');
const ENDS = { done: 'it worked', failed: 'it didn’t work' };

/** run(email, board, card, why, text, again, outlet): ai.js. promptOf(email, card): what a Semantic card is asked. readNote(email, id): a note, or null. nameOf(email, conn). paused(email, conn). told(email): the open pages hear of it. */
export function makeAiOuts({
  db,
  desk,
  made,
  run = null,
  promptOf = () => '',
  readNote = async () => null,
  trail = NO_TRAIL,
  allowed = () => true,
  nameOf = () => 'An AI',
  paused = () => false,
  told = () => {},
  now = Date.now,
}) {
  db.exec('CREATE TABLE IF NOT EXISTS ai_outs (email TEXT NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL)');
  const q = {
    since: db.prepare('SELECT at FROM ai_outs WHERE email = ? AND kind = ? AND at > ? ORDER BY at DESC'),
    add: db.prepare('INSERT INTO ai_outs (email, kind, at) VALUES (?, ?, ?)'),
    trim: db.prepare('DELETE FROM ai_outs WHERE at <= ?'),
  };
  const who = (e) => String(e ?? '').toLowerCase(),
    gave = new Map(),
    questions = new Map(); // `<email> <card>` → { call, waits }: what it last gave out; and the one question that's open
  let count = now(); // so a page that was open through a restart doesn't take an old number for a new one

  const hosts = (e) => (p) => (p.made && made?.reach(e, p.made)?.hosts) || [];
  /** Every one of a person's cards: { b, p, boards }, boards being all of theirs with the cords of those joined by board cards,
   *  and each card as it runs, so that a yes is for the AI that was asked about, also when that's the board's choice. */
  function cardsOf(e) {
    const boards = desk.list(e).map(running);
    if (!boards.some((b) => b.layout.panes.some((p) => p.app === 'ais'))) return [];
    const whole = joined(boards);
    return boards.flatMap((b) => b.layout.panes.filter((p) => p.app === 'ais').map((p) => ({ b, p, boards: whole })));
  }
  const reach = (e, x, outs) => reachOf(x.boards, x.p.id, outs, hosts(e), armedOn(desk.list(e)));
  /**
   * All that a yes is for: { stamp, notes }. Every card it reaches and every card whose words can reach one of those, on any board: what
   * each is, its code, what it's asked and the cords into it. notes: the notes among them, whose text is read apart (textOf).
   */
  function covers(e, x, outs) {
    const past = (b, p) => offAt(b.layout, new Set([p.id])); // also with the stack it's in
    const by = new Map(
      reach(e, x, outs)
        .cards.flatMap((c) => feeders(x.boards, c.pane.id))
        .map((c) => [c.pane.id, c]),
    );
    const cards = [...by.values()].map(({ board, pane: p }) => [
      p.id,
      board.id,
      Object.entries(p)
        .filter(([k]) => !ASIDE.has(k))
        .sort(([a], [z]) => (a < z ? -1 : 1)),
      p.made ? (made?.get(e, p.made)?.stamp ?? null) : null,
      promptOf(e, p.id),
      board.layout.cables
        .filter((c) => c.to === p.id)
        .map((c) => [c.from, c.out, c.in].join(' '))
        .sort(),
      ...(past(board, p).length ? [{ past: past(board, p) }] : []),
    ]);
    return {
      stamp: sha(cards.sort((a, z) => (a[0] < z[0] ? -1 : 1))),
      notes: [...new Set([...by.values()].map((c) => c.pane.piece).filter(Boolean))].sort(),
    };
  }
  /** Stands for what these notes say, or '' when one can't be read. */
  async function textOf(e, notes) {
    const read = await Promise.all(notes.map((id) => Promise.resolve(readNote(e, id)).catch(() => null)));
    return read.every(Boolean) ? sha(read.map((n, i) => [notes[i], n.title, n.body])) : '';
  }

  /** Whether it may go off once more, and that it does. */
  function room(e, kind) {
    const t = now(),
      had = q.since.all(e, kind, t - HOUR);
    if (had.length >= AN_HOUR || (had.length && had[0].at > t - MINUTE)) return false;
    q.trim.run(t - HOUR);
    q.add.run(e, kind, t);
    return true;
  }
  const wants = (p, call) => !p.calls || (p.calls === 'changes' ? call.effect !== 'looks' : p.calls === call.title);
  const time = () => `${new Date(now()).toISOString().slice(0, 16).replace('T', ' ')} UTC`;

  /** An AI's call is over: { conn, title, effect, state }. */
  const called = (email, call) =>
    happened(
      who(email),
      'call',
      call.conn,
      (p) => wants(p, call),
      () =>
        `${nameOf(who(email), call.conn)} used “${call.title || 'an unknown tool'}”: ${ENDS[call.state] || 'no answer'} (${time()})`,
    );
  /** An AI began to wait for a yes. */
  const waits = (email, conn) =>
    happened(
      who(email),
      'waits',
      conn,
      () => true,
      () => '',
    );

  function happened(e, kind, conn, fits, words) {
    if (!e || !allowed(e) || paused(e, conn)) return;
    const outs = OUTS[kind],
      cards = cardsOf(e).filter(
        (x) => x.p.on && fits(x.p) && x.b.layout.cables.some((c) => c.from === x.p.id && outs.includes(c.out)),
      );
    if (!cards.length || !room(e, kind)) return;
    const text = words();
    for (const x of cards) {
      const { need } = reach(e, x, outs),
        c = need.length ? covers(e, x, outs) : null;
      // One question at a time: the newest takes the place of the one before.
      if (need.length)
        questions.set(`${e} ${x.p.id}`, {
          id: crypto.randomUUID(),
          kind,
          conn,
          text: text || `${nameOf(e, conn)} waits for your yes`,
          gives: text,
          at: now(),
          need,
          stamp: c.stamp,
          says: textOf(e, c.notes),
        });
      else give(e, x, kind, text);
    }
    told(e);
  }
  function give(e, x, kind, text) {
    const key = `${e} ${x.p.id}`;
    gave.set(key, { ...gave.get(key), [kind]: { n: ++count, at: now(), ...(text ? { text } : {}) } });
    if (!run || !startsOf(x.b.layout, x.p.id, kind).length) return '';
    const r = run(e, x.b.id, x.p.id, 'ais', text, null, kind);
    return r.status === 200 ? '' : r.error;
  }

  /** The open question of a card, if it's still to be asked. */
  function open(e, card) {
    const key = `${e} ${card}`,
      k = questions.get(key);
    if (k && (k.at < now() - HOUR || paused(e, k.conn))) {
      questions.delete(key);
      return null;
    }
    return k || null;
  }
  /** The person's yes or no: { card, id, yes }. */
  async function answer(email, b) {
    const e = who(email),
      card = String(b?.card ?? ''),
      key = `${e} ${card}`,
      k = open(e, card),
      gone = { status: 409, error: 'That question is over.' };
    if (!k || k.id !== b.id || typeof b.yes !== 'boolean') return gone;
    const find = () => cardsOf(e).find((c) => c.p.id === card),
      changed = () => {
        questions.delete(key);
        told(e);
        return { status: 409, error: 'Something changed since it asked, so nothing ran. It asks again the next time.' };
      };
    let x = find();
    if (b.yes) {
      if (!x?.p.on) return changed();
      const was = await k.says,
        is = await textOf(e, covers(e, x, OUTS[k.kind]).notes);
      if (open(e, card) !== k) return gone; // answered, replaced or paused while the notes were read
      if (!was || !is)
        return {
          status: 503,
          error: 'A note this would use can’t be read, so nothing ran. Try again, or unplug it if it was deleted.',
        };
      x = find();
      if (!x?.p.on || is !== was || covers(e, x, OUTS[k.kind]).stamp !== k.stamp) return changed();
    }
    const entry = {
      do: 'answer',
      by: 'person',
      who: e,
      card,
      ...(x ? { board: x.b.id } : {}),
      question: k.id,
      about: ['connected-ai', ...new Set(k.need.map((n) => n.why))],
      said: b.yes ? 'yes' : 'no',
      asked: k.at,
      answered: now(),
    };
    if (b.yes)
      try {
        trail.act(entry);
      } catch (err) {
        if (err.unwritten) return { status: 503, error: err.message };
        throw err;
      }
    else trail.tell(entry);
    questions.delete(key);
    const no = b.yes ? give(e, x, k.kind, k.gives) : '';
    told(e);
    return no ? { status: 409, error: no } : { status: 200 };
  }
  /** That connection was paused: nothing more is asked about it. */
  function stopFor(email, conn) {
    for (const [key, k] of questions) if (k.conn === conn && key.startsWith(`${who(email)} `)) questions.delete(key);
  }

  /** For the open pages, by card: what it last gave out, its question, and whether its number may go on. */
  function state(email) {
    const e = who(email),
      out = {};
    for (const x of cardsOf(e)) {
      const k = x.p.on ? open(e, x.p.id) : null,
        key = `${e} ${x.p.id}`;
      // A number moves by itself, too often to ask about each time: it doesn't go where something could be sent, run or changed.
      out[x.p.id] = {
        ...(gave.get(key) || {}),
        busy: !reach(e, x, OUTS.busy).need.length,
        ...(k ? { ask: { id: k.id, conn: k.conn, text: k.text, at: k.at, need: k.need } } : {}),
      };
    }
    return out;
  }
  return { called, waits, answer, stopFor, state };
}

/** Why an agent's change to a board isn't allowed, or '': only the person places the card that shows what their AIs do, and plugs cords into or out of it. */
export function aisKept(was, next) {
  const ids = (l) =>
    l.panes
      .filter((p) => p.app === 'ais')
      .map((p) => JSON.stringify([p.id, p.on || false, p.calls || '']))
      .sort()
      .join('\n');
  const cords = (l) => {
    const own = new Set([...was.panes, ...next.panes].filter((p) => p.app === 'ais').map((p) => p.id));
    return l.cables.filter((c) => own.has(c.from) || own.has(c.to));
  };
  const same = (a, b) => a.from === b.from && a.out === b.out && a.to === b.to && a.in === b.in;
  return ids(was) !== ids(next) || cords(next).some((c) => !cords(was).some((x) => same(x, c)))
    ? 'Only the person whose board it is adds, changes and plugs in a Connected AIs card, on the desk.'
    : '';
}
