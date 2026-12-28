// Travel mode: for some days, an owner's own computers open Browser cards without anyone there saying yes (../../client-go/travel.go).
//
// - Nothing is decided here. A passkey signs a text, the computer checks it, and this only passes both on. So whoever breaks into this server can't turn it on.
// - What a computer said last is kept, to show it and to know which ones haven't heard yet that it's off.
// - Turning it off needs no passkey. It goes to each computer at once, or when it's there again.
import crypto from 'node:crypto';
import { NO_TRAIL } from './trail.js';

const WAIT = 15_000, // for a computer's answer
  DAY = /^\d{4}-\d{2}-\d{2}$/,
  LONG = 6000;

/** Its row in the list of all that's allowed (../agents/allowed.js), one for each computer. */
export const TRAVEL = {
  rows: ({ browsers }, e) =>
    (browsers?.travel?.state(e).computers ?? [])
      .filter((c) => c.until)
      .map((c) => ({
        id: c.id,
        is: c.until,
        until: Date.parse(`${c.until}T23:59:59`),
        what: `Travel mode: Browser cards open on “${c.name.replace(/["“”]/g, ' ')}” without a yes there`,
        says: 'Only from a device where you used your passkey that day. AIs still need a yes there.',
      })),
  end: ({ browsers }, e, r) => browsers.travel.off(e, r.id),
};

/** keysOf(email): their passkeys and this address (../people/check.js). changed(email): what's shown is another. */
export function makeTravel({ db, clients, keysOf, trail = NO_TRAIL, changed = () => {}, wait = WAIT }) {
  // leaving: it was turned off here, and the computer hasn't said yet that it is.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_travel (
    computer TEXT PRIMARY KEY, ready INTEGER NOT NULL DEFAULT 0, waits INTEGER NOT NULL DEFAULT 0, until TEXT NOT NULL DEFAULT '', leaving INTEGER NOT NULL DEFAULT 0)`);
  const q = {
    get: db.prepare('SELECT * FROM desk_travel WHERE computer = ?'),
    put: db.prepare(
      'INSERT INTO desk_travel (computer, ready, waits, until) VALUES (?, ?, ?, ?) ON CONFLICT (computer) DO UPDATE SET ready = excluded.ready, waits = excluded.waits, until = excluded.until',
    ),
    leave: db.prepare('UPDATE desk_travel SET leaving = ? WHERE computer = ?'),
    clean: db.prepare('DELETE FROM desk_travel WHERE computer NOT IN (SELECT id FROM desk_computers)'),
  };
  const who = (email) => String(email).toLowerCase();
  const asked = new Map(); // number → { computer, done }

  /** Ask one computer something, and wait for its answer: { ok, error, … }. */
  function ask(email, computer, what) {
    const n = crypto.randomBytes(12).toString('hex');
    return new Promise((done) => {
      const end = (r) => {
        clearTimeout(timer);
        asked.delete(n);
        done(r);
      };
      const timer = setTimeout(() => end({ ok: false, error: 'It didn’t answer. Try again.' }), wait);
      asked.set(n, { computer, end });
      if (!clients.tellOne(email, computer, { type: 'travel', job: n, do: what }))
        end({ ok: false, error: 'It isn’t connected just now.' });
    });
  }
  /** A computer's answer. */
  function heard(row, b) {
    clients.hears(row.id);
    const a = asked.get(String(b?.n));
    if (a?.computer === row.id)
      a.end({
        ok: b.ok === true,
        error: String(b.error || '').slice(0, 300),
        numbers: (Array.isArray(b.numbers) ? b.numbers : []).slice(0, 2).map(String),
        today: DAY.test(b.today) ? b.today : '',
        fresh: b.fresh === true,
      });
    return { status: 200 };
  }
  /** What a computer says of it with all it offers. Answers which passkeys there still are, so that it drops the others. */
  function offered(row, t) {
    if (!t || typeof t !== 'object') return {};
    const was = q.get.get(row.id),
      is = { ready: t.ready ? 1 : 0, waits: t.waits ? 1 : 0, until: DAY.test(t.until) ? t.until : '' };
    if (!was) q.clean.run();
    if (!was || was.ready !== is.ready || was.waits !== is.waits || was.until !== is.until) {
      q.put.run(row.id, is.ready, is.waits, is.until);
      if (!is.until && was?.until) trail.tell({ do: 'travel-over', who: row.email, computer: row.id }, 'grant');
      changed(row.email);
    }
    if (was?.leaving) {
      if (is.until) ask(row.email, row.id, { do: 'off' });
      else {
        q.leave.run(0, row.id);
        changed(row.email);
      }
    }
    return { passkeys: keysOf(who(row.email)).passkeys.map((k) => k.id) };
  }

  /** The computers that know travel mode, as it is there. */
  const computers = (email) =>
    clients.computers(email).flatMap((c) => {
      const t = q.get.get(c.id);
      return t
        ? [
            {
              id: c.id,
              name: c.name,
              on: c.on,
              ready: !!t.ready,
              waits: !!t.waits,
              until: t.leaving ? '' : t.until,
              leaving: !!t.leaving,
            },
          ]
        : [];
    });
  const until = (email, id) => computers(email).find((c) => c.id === id && c.on)?.until || '';
  const state = (email) => {
    const { hostname, origin, passkeys } = keysOf(who(email));
    return { computers: computers(email), hostname, origin, passkeys: passkeys.map(({ id, ways }) => ({ id, ways })) };
  };
  const theirs = (email, ids) =>
    computers(email).filter((c) => c.on && Array.isArray(ids) && ids.slice(0, 20).includes(c.id));

  /** Numbers to sign, from each of these computers: { numbers: { computer: { numbers, today, fresh } } }. device: the public half of its key. */
  async function numbers(email, b) {
    const all = await Promise.all(
      theirs(email, b?.computers).map(async (c) => [
        c.id,
        await ask(email, c.id, { do: 'number', device: String(b.device || '').slice(0, 200) }),
      ]),
    );
    const got = all.filter(([, r]) => r.ok);
    if (!got.length) return { status: 409, error: 'That computer isn’t there just now.' };
    return {
      status: 200,
      numbers: Object.fromEntries(got.map(([id, { numbers: n, today, fresh }]) => [id, { numbers: n, today, fresh }])),
    };
  }
  /** Something a passkey signed, for each computer it names. do: 'key' (that computer may be opened with it), 'on' or 'day'. */
  async function signed(email, b) {
    const p = b?.proof,
      proof = p && { id: p.id, client: p.client, data: p.data, sig: p.sig };
    if (
      !['key', 'on', 'day'].includes(b?.do) ||
      ![b.said, ...Object.values(proof || {}), proof ? 'x' : null].every(
        (x) => typeof x === 'string' && x.length < LONG,
      )
    )
      return { status: 400, error: 'That can’t be passed on.' };
    const key = keysOf(who(email)).passkeys.find((k) => k.id === proof.id);
    if (!key) return { status: 400, error: 'That passkey isn’t one of yours here.' };
    const to = theirs(email, b.computers);
    if (!to.length || (b.do === 'key' && to.length > 1))
      return { status: 409, error: 'That computer isn’t there just now.' };
    const all = await Promise.all(
      to.map(async (c) => ({
        ...c,
        r: await ask(email, c.id, { do: b.do, said: b.said, proof, ...(b.do === 'key' ? { key: key.key } : {}) }),
      })),
    );
    for (const { id, r } of all) {
      if (r.ok && b.do === 'on') q.leave.run(0, id);
      if (r.ok) trail.tell({ do: `travel-${b.do}`, who: who(email), computer: id }, 'grant');
    }
    changed(who(email));
    const no = all.filter((x) => !x.r.ok);
    if (no.length === all.length) return { status: 409, error: `${no[0].name}: ${no[0].r.error}` };
    return { status: 200, not: no.map((x) => ({ name: x.name, error: x.r.error })) };
  }
  /** Turn it off on all of them, or on one. Those that aren't there hear it when they come back. */
  function off(email, id = '') {
    const all = computers(email).filter((c) => c.until && (!id || c.id === id));
    for (const c of all) {
      q.leave.run(1, c.id);
      ask(email, c.id, { do: 'off' });
      trail.tell({ do: 'travel-off', who: who(email), computer: c.id }, 'grant');
    }
    if (all.length) changed(who(email));
    return { status: 200, count: all.length };
  }
  return {
    heard,
    offered,
    state,
    until,
    numbers,
    signed,
    off,
    /** Everything stopped (../agents/halt.js), or signed out everywhere. */
    allOver: (email) => off(email).count,
    stopFor: () => 0, // no AI has any of it
  };
}
