// "Check the history" of a board: whether its versions, those of the custom cards on it and those of its notes are as they were signed
// (seal.js), and the proof file somebody can keep elsewhere. What it shows and what it can't: desk/boards/keeping.md, "The signed history".
//
// The notes are kept by the pieces service, which signs them with a key of its own and checks them itself. Its keys go in the proof
// this Hetu signs, which is how it vouches for them.
const AT_ONCE = 4,
  MOST = 300,
  THING = /^(?:card|note):[A-Za-z0-9]{4,64}$/;

/** notesFor(email): whether the notes are theirs to read here. */
export function makeChecked({ desk, made, seals, pieces = null, notesFor = () => false, fetchImpl = fetch }) {
  const running = new Map(); // one at a time for each person and board: a long history takes a moment
  async function note(email, id) {
    try {
      const r = await fetchImpl(`${pieces.url}/desk/notes/${id}/check`, {
        headers: { authorization: `Bearer ${pieces.token}`, 'x-pieces-email': email },
        signal: AbortSignal.timeout(20_000),
      });
      return r.ok ? await r.json() : null;
    } catch {
      return null;
    }
  }
  const sum = (thing, r) => ({ thing, versions: r.versions, problems: r.problems, from: r.from, signers: r.signers });

  /** also: things an older proof had ('card:…', 'note:…') that may not be on the board any more. They come with the proof, so that it can be compared. */
  async function look(email, id, also = []) {
    const board = desk.list(email).find((b) => b.id === id);
    if (!board) return { status: 404, error: 'There’s no board by that id.' };
    const own = await desk.history.check(email, id);
    if (!own) return { status: 404, error: 'Versions aren’t signed here.' };
    const cards = [],
      chains = [],
      keys = {},
      ids = (k) => [
        ...new Set(
          board.layout.panes.map((p) => p[k]).filter((x) => typeof x === 'string' && /^[A-Za-z0-9]{4,64}$/.test(x)),
        ),
      ];
    let unread = 0;
    for (const a of ids('made')) {
      const r = await made.checkHistory(email, a);
      if (r) cards.push({ card: a, ...sum(made.thing(a), r) });
      else if (seals.isOff(made.thing(a))) unread++;
    }
    const notes = [],
      want = ids('piece');
    if (!pieces || !notesFor(email)) unread += want.length;
    else
      for (let k = 0; k < want.length; k += AT_ONCE)
        for (const [i, r] of (await Promise.all(want.slice(k, k + AT_ONCE).map((n) => note(email, n)))).entries()) {
          if (!r?.check) {
            unread++;
            continue;
          }
          notes.push({ note: want[k + i], ...sum(`note:${want[k + i]}`, r.check) });
          chains.push(...r.chains);
          Object.assign(keys, r.keys);
        }
    const more = [...new Set(also)]
        .filter((x) => THING.test(x) && ![...cards, ...notes].some((c) => c.thing === x))
        .slice(0, MOST),
      old = more.filter((x) => x.startsWith('note:')).map((x) => x.slice(5));
    if (pieces && notesFor(email))
      for (let k = 0; k < old.length; k += AT_ONCE)
        for (const r of await Promise.all(old.slice(k, k + AT_ONCE).map((n) => note(email, n))))
          if (r) {
            chains.push(...r.chains);
            Object.assign(keys, r.keys);
          }
    return {
      status: 200,
      node: seals.node,
      board: sum(desk.history.thing(id), own),
      cards,
      notes,
      unread,
      more: { keys, chains },
      old: more.filter((x) => x.startsWith('card:')),
    };
  }
  function check(email, id) {
    const key = `${email} ${id}`;
    if (!running.has(key))
      running.set(
        key,
        look(email, id).finally(() => running.delete(key)),
      );
    return running.get(key).then(({ more, old, ...r }) => r);
  }
  /** The same as a file: { status, proof }. It holds no words of the board, only fingerprints, times and ids. */
  async function proof(email, id, also = []) {
    const r = await look(email, id, also);
    if (r.status !== 200) return r;
    return {
      status: 200,
      proof: seals.proof(
        [
          { email, thing: r.board.thing },
          ...[...r.cards.map((c) => c.thing), ...r.old].map((thing) => ({ email, thing })),
        ],
        r.more,
      ),
    };
  }
  return { check, proof };
}
