// The note an agent writes with each version of a custom card, like a commit's message: its kind, what's different and why. It goes in the card's Story (story.js).
//
// - It's written with the change, in artifact_make and artifact_update, or right after it by a call with the note alone.
// - It stays with the change: one that waits for Fran has its note wait too, and it's in the Story once Fran uses that change.
// - answers names a message on the card that the agent has taken. Hetu copies Fran's words from it, and says it's done once the new code went well.
//   What Fran asked in a chat of the agent's own is the agent's account (asked), and is always shown as that.
import { KINDS } from '../../desk/agents/kinds-of-change.js';

const TOOLS = ['artifact_make', 'artifact_update'],
  NOTE = ['kind', 'changes', 'so_far', 'why', 'asked', 'answers'],
  BESIDE = ['artifact', 'from_version'];
/** The kinds an agent may use. "back" is Hetu's own. */
export const FOR_AGENTS = Object.keys(KINDS).filter((k) => k !== 'back');
const LED = new RegExp(`^(${FOR_AGENTS.join('|')}):\\s*`, 'i');
const ASK =
  'This version has no note yet. Call artifact_update with only artifact, kind, changes and why, so the card version history says what’s different and why. That makes no new version.';

/** story, wishes, made: as in server.js. locked(email, artifact): why nobody may change it now, as { error }, or null (boards/locks.js).
 *  taken(email, r, args, conn): puts a change in at once where Fran chose that (new-versions.js), and answers r as it is then. */
export function makeVersionNotes({ story, wishes, made, locked = () => null, taken = null }) {
  /** What's wrong with a call's note, or what it says: { problem } or { note }, note being null when there is none. */
  function read(email, tool, a, conn) {
    // Why a card is new though others are close (custom/find.js) goes in the Story too, with a note of its own if there's no other.
    const fresh =
      tool === 'artifact_make' && typeof a.why_new === 'string' ? a.why_new.replace(/\s+/g, ' ').trim() : '';
    if (fresh)
      a = NOTE.some((k) => a[k] !== undefined)
        ? { ...a, why: [a.why, fresh].filter(Boolean).join(' ') }
        : { ...a, kind: 'new', changes: String(a.about || a.name || 'A new card'), why: fresh };
    const has = (k) => a[k] !== undefined;
    if (!NOTE.some(has)) return { note: null };
    const bad = NOTE.find((k) => has(k) && typeof a[k] !== 'string');
    if (bad) return { problem: `${bad} has to be a text.` };
    let what = (a.changes || '').replace(/\s+/g, ' ').trim(),
      kind = a.kind;
    const led = LED.exec(what);
    if (led) {
      kind ??= led[1].toLowerCase();
      what = what.slice(led[0].length);
    }
    if (!what)
      return { problem: 'changes is needed with a note: what’s different for whoever uses the card, in one line.' };
    kind ??= tool === 'artifact_make' ? 'new' : undefined;
    if (!FOR_AGENTS.includes(kind)) return { problem: `kind is one of: ${FOR_AGENTS.join(', ')}.` };
    let from = null;
    if (has('answers')) {
      from = wishes?.heldBy(email, a.answers, conn) || null;
      if (!from)
        return {
          problem:
            'answers is the id of a message on a card, from pending_messages, that you have taken with wish_take. Take it first, or leave answers out.',
        };
      if (tool === 'artifact_update' && from.made !== String(a.artifact).trim())
        return { problem: 'That message is on another card. Leave answers out, and say in asked what Fran asked.' };
    }
    return {
      note: {
        kind,
        what,
        why: a.why,
        soFar: a.so_far,
        ...(from ? { said: from.text, card: from.card, wish: a.answers } : { asked: a.asked }),
      },
    };
  }
  const place = (r) => r.card || r.cards?.[0]?.card || '';

  /** Run one of the tools for cards, with its note. go(): the tool. Answers what it does, and settle(told): called with that answer once it's known how the new code went. */
  async function around(email, tool, args, conn, go) {
    const a = args && typeof args === 'object' ? args : {},
      plain = { settle: (told) => told };
    if (!TOOLS.includes(tool)) return { r: await go(), ...plain };
    const { problem, note } = read(email, tool, a, conn);
    if (problem) return { r: { status: 400, message: problem }, ...plain };
    const id = typeof a.artifact === 'string' ? a.artifact.trim() : '',
      had = id ? made.get(email, id) : null;
    // The note by itself, for the version this agent has just made.
    if (note && had && Object.keys(a).every((k) => a[k] === undefined || NOTE.includes(k) || BESIDE.includes(k))) {
      const v = made.versionsOf(email, id).at(-1);
      const no =
        v.by !== 'claude' || v.conn !== conn
          ? 'You didn’t make the version that’s there now, so its note isn’t yours to write.'
          : story.has(email, id, v.n)
            ? `Version ${v.n} has its note already. Only Fran changes it.`
            : locked(email, id)?.error || '';
      if (no) return { r: { status: 400, message: no }, ...plain };
      story.saved(email, { artifact: id, version: v.n, card: note.card || made.cardOf(email, id), ...note });
      return {
        r: { status: 200, artifact: id, version: v.n, note: 'saved' },
        settle: (told) => close(email, conn, note, told),
      };
    }
    const r = await go();
    if (r.status !== 200 || !r.artifact) return { r, ...plain };
    if (r.suggested) {
      const offer = made.waitsOn(email, r.artifact)?.id;
      if (note && offer)
        story.suggested(email, {
          ...note,
          artifact: r.artifact,
          card: note.card || made.cardOf(email, r.artifact),
          offer,
        });
      return { r: taken && !a.as_one ? await taken(email, r, a, conn) : r, ...plain };
    }
    if (had && r.version === had.version) return { r, ...plain }; // only its how-to
    if (note) story.saved(email, { artifact: r.artifact, version: r.version, card: note.card || place(r), ...note });
    else if (Number.isSafeInteger(a.restore_version)) story.wentBack(email, r.artifact, a.restore_version, r.version);
    else return { r: { ...r, note: ASK }, ...plain };
    return { r, settle: (told) => (note ? close(email, conn, note, told) : told) };
  }
  /** The message a version answers is done, unless its code had a problem. */
  function close(email, conn, note, told) {
    if (!note.wish || told.status !== 200) return told;
    if (told.problem)
      return {
        ...told,
        message_answered: 'Its message stays open, since the new code has a problem. Call wish_done once that’s fixed.',
      };
    const answer = `${note.what}${note.why ? `\n\n${note.why}` : ''}`,
      done = wishes.tool(email, 'wish_done', { wish: note.wish, answer }, conn);
    return done.status === 200
      ? { ...told, message_answered: 'The message is done, with your note as its answer. Don’t call wish_done for it.' }
      : { ...told, message_answered: `The message is still open: ${done.message || done.error || 'call wish_done'}` };
  }
  return { around };
}
