// Why a custom card asks for what it asks for, in its maker's words: Fran reads it beside each question (desk/custom/why.js). An agent has to say it when it makes a card,
// or gives one code that asks for more: a site, room to keep things (hetu.room), the microphone. Why the code runs at all is the card's "about".
// It's a claim, and never what a yes goes by: Hetu works out by itself what is asked, and the reason isn't in the stamp that a yes is for.
import { soundRole } from '../../desk/sound/synth-rules.js';

export const MAX_REASON = 120,
  STORAGE = 'storage',
  MICROPHONE = 'microphone';
const CHANGES = ['code', 'inlets', 'outlets', 'hosts'], // what can make a card ask for more
  ALONE = [
    'artifact',
    'reasons',
    'from_version',
    'author',
    'conn',
    'agent',
    'kind',
    'changes',
    'why',
    'asked',
    'so_far',
  ];

/** What a version asks for: its sites, then 'storage' and 'microphone'. Code can hide that it wants room. Then the question says that no reason was given. */
export const asksIn = ({ code, ports, hosts }) => [
  ...hosts,
  ...(/\bhetu\s*\??\.\s*room\s*\(/.test(code) ? [STORAGE] : []),
  ...(soundRole({ app: 'made', ports }) === 'mic' ? [MICROPHONE] : []),
];

/** One line of plain text, without characters that aren't seen or that turn the writing round. It's shown in double quotes, so it has none that could end them. */
const line = (x) =>
  x
    .replace(/[“„‟«〝]/g, '‘')
    .replace(/["”»〞〟＂″]/g, '’')
    .replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, ' ')
    .replace(/\p{Cf}/gu, '')
    .trim();

/** get(email, id): an artifact. unseen(e, id): why an agent may not know what's in it, or nothing. mayTell(e, id): why it may not change it. */
export function makeReasons({ db, now, get, unseen, mayTell }) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_made_reasons (email TEXT NOT NULL, id TEXT NOT NULL, what TEXT NOT NULL, why TEXT NOT NULL, at INTEGER NOT NULL,
      PRIMARY KEY (email, id, what));
    CREATE TRIGGER IF NOT EXISTS desk_made_reasons_gone AFTER DELETE ON desk_made BEGIN
      DELETE FROM desk_made_reasons WHERE email = OLD.email AND id = OLD.id; END;`);
  const q = {
    all: db.prepare('SELECT what, why FROM desk_made_reasons WHERE email = ? AND id = ?'),
    put: db.prepare(
      'INSERT INTO desk_made_reasons (email, id, what, why, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET why = excluded.why, at = excluded.at',
    ),
    add: db.prepare('INSERT OR IGNORE INTO desk_made_reasons (email, id, what, why, at) VALUES (?, ?, ?, ?, ?)'),
  };
  const kept = (e, id) => Object.fromEntries(q.all.all(e, id).map((r) => [r.what, r.why]));
  /** The reasons for what this version asks: { reasons: { [what]: why } }, or {} when there are none. */
  function of(e, id, version) {
    const all = kept(e, id),
      its = asksIn(version).filter((x) => Object.hasOwn(all, x));
    return its.length ? { reasons: Object.fromEntries(its.map((x) => [x, all[x]])) } : {};
  }
  const no = (message) => ({ status: 400, message });
  function read(given) {
    if (given === undefined) return { said: {} };
    if (!given || typeof given !== 'object' || Array.isArray(given))
      return no('reasons is an object, like { "api.example.com": "Gets today’s weather" }.');
    const said = {};
    for (const [k, v] of Object.entries(given)) {
      const what = k.trim().toLowerCase(),
        why = typeof v === 'string' ? line(v) : '';
      if (!why || why.length > MAX_REASON)
        return no(`reasons: say what "${line(k).slice(0, 80)}" is for in one line, up to ${MAX_REASON} characters.`);
      said[what] = why;
    }
    return { said };
  }
  /** Before an agent's artifact_make or artifact_update: { status, message } to refuse it, { alone } when it only gives reasons, or { save(r) }, for once it's done. */
  function before(e, name, a) {
    const got = read(a.reasons);
    if (got.message) return got;
    const { said } = got,
      had = name === 'artifact_update' ? get(e, String(a.artifact ?? '').trim()) : null;
    if (name === 'artifact_update' && !had) return { save() {} }; // the tool says so
    // First of all, since every answer below tells something of the card.
    const hidden = had && unseen(e, had.id);
    if (hidden) return no(hidden);
    const alone =
      !!had && a.reasons !== undefined && Object.keys(a).every((k) => a[k] === undefined || ALONE.includes(k));
    const shut = alone && mayTell(e, had.id);
    if (shut) return no(shut);
    const next = {
      code: String(a.code ?? had?.code ?? ''),
      ports: { in: a.inlets ?? had?.ports.in ?? [], out: a.outlets ?? had?.ports.out ?? [] },
      hosts: Array.isArray(a.hosts)
        ? [...new Set(a.hosts.map((h) => String(h).trim().toLowerCase()))]
        : had && a.hosts === undefined
          ? had.hosts
          : [],
    };
    for (const side of ['in', 'out'])
      next.ports[side] = Array.isArray(next.ports[side])
        ? next.ports[side].filter((x) => x && typeof x === 'object')
        : [];
    const asks = asksIn(next),
      other = Object.keys(said).find((x) => !asks.includes(x));
    if (other !== undefined && a.restore_version === undefined)
      return no(
        `reasons: this card doesn’t ask for "${line(other).slice(0, 80)}". ${asks.length ? `It asks for: ${asks.join(', ')}.` : 'It asks for nothing.'}`,
      );
    if (alone) {
      if (had.given) return no('Someone else wrote this card, so its reasons aren’t yours to give.');
      for (const [what, why] of Object.entries(said)) q.put.run(e, had.id, what, why, now());
      return { alone: { status: 200, artifact: had.id, version: had.version, reasons: 'saved' } };
    }
    // Going back to an older version is never refused.
    if (a.restore_version === undefined && (!had || CHANGES.some((k) => a[k] !== undefined))) {
      if (!had && !String(a.about ?? '').trim())
        return no(
          'about is needed: one line on what the card does. Fran reads it where a browser asks whether its code may run.',
        );
      const known = had ? kept(e, had.id) : {},
        missing = asks.filter((x) => !said[x] && !known[x]);
      if (missing.length)
        return no(
          `reasons is needed: say in one line what the card uses ${missing.join(' and ')} for, like reasons: { "${missing[0]}": "…" }. Fran reads it beside the question. Nothing was saved.`,
        );
    }
    return {
      save(r) {
        if (r.status !== 200 || !r.artifact) return;
        // A change that waits for Fran doesn't alter the words of a question that stands there now.
        const put = r.suggested ? q.add : q.put;
        for (const [what, why] of Object.entries(said)) put.run(e, r.artifact, what, why, now());
      },
    };
  }
  /** Run one of the tools, go(), with what its call says of reasons. Only an agent has to give them: what Fran pastes or writes themselves needs none. */
  function around(e, name, a, by, go) {
    if (by !== 'claude' || !['artifact_make', 'artifact_update'].includes(name)) return go();
    const said = before(e, name, a);
    if (said.message || said.alone) return said.alone || said;
    const r = go();
    said.save(r);
    return r;
  }
  return { of, around };
}
