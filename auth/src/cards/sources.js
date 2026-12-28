// Source cards (app 'source'): a card fed by something outside Hetu, which is asked again each time the card's Check inlet is
// triggered. A Timer card does that with the page closed too, and a Webhook card as soon as the other side has news. The card
// keeps what it read last, and hands on only what's new: when nothing changed, nothing after it runs.
//
// This file has the pattern, and KINDS what can be read. A new one is an entry there, and in SOURCES (desk/cards/source-rules.js):
//   read({ email, pane }) → the source as it is now, as plain data without the time of asking, or it throws Trouble with words for the card;
//   news(was, now) → what's different, a line each, for someone to read.
// It only ever reads. What it reads comes from outside Hetu, so uses.js and sends.js treat the card's text that way, and
// private.js keeps it from agents, as it does a Records card's rows.
import { askGitHub, API, Trouble } from '../repos/repo.js';
import { OPEN_GATE } from '../system/gate.js';
import { SOURCES, sourceKey } from '../../desk/cards/source-rules.js';
export { Trouble };

const MAX_LINES = 30,
  MAX_TITLE = 200,
  PAGE = 25,
  PAGES = 2,
  MERGED = 25,
  CLOSED = 25,
  RUNS = 30;
const GAP = 30_000; // ms between two looks of one card, unless someone presses its button: a webhook may call far more often

/** A title from outside, as one line that Markdown leaves as it is. */
const one = (s) =>
  String(s ?? '')
    .replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ')
    .trim()
    .slice(0, MAX_TITLE);
const plain = (s) => one(s).replace(/[\\`*_[\]<>|~#]/g, '\\$&');

/** GitHub: a repo's open pull requests, those merged last, and its deploys (Actions workflows with "deploy" in their name or file). */
export function github({ tokenFor = () => '', fetchImpl = fetch }) {
  const get = askGitHub(fetchImpl);
  return {
    async read({ email, pane }) {
      if (!pane.repo) throw new Trouble('Type a repo as owner/name first.');
      const token = tokenFor(email),
        at = `${API}/repos/${pane.repo}`,
        about = await get(at, token),
        branch = String(about.default_branch || 'main');
      const web = `https://github.com/${pane.repo}`;
      // Each comes with its whole description, which can be long: a small page at a time, and only the few fields wanted are kept.
      const pulls = async (q) => {
        const got = new Map();
        for (let page = 1; page <= PAGES; page++) {
          const r = await get(
            `${at}/pulls?${q}&direction=desc&per_page=${PAGE}&page=${page}`,
            token,
            'json',
            'Pull requests',
          );
          if (!Array.isArray(r)) throw new Trouble('GitHub sent something Hetu can’t read.');
          for (const p of r)
            got.set(Number(p.number), {
              is: {
                number: Number(p.number),
                title: one(p.title),
                url: `${web}/pull/${Number(p.number)}`,
                branch: one(p.head?.ref),
              },
              into: one(p.base?.ref),
              draft: p.draft === true,
              since: p.created_at,
              merged: p.merged_at,
            });
          if (r.length < PAGE) break;
        }
        return [...got.values()];
      };
      const open = await pulls('state=open&sort=created'),
        closed = await pulls('state=closed&sort=updated');
      // A token that can't read Actions still gives the pull requests: then the deploys aren't known, which isn't the same as none.
      const runs = await get(
        `${at}/actions/runs?branch=${encodeURIComponent(branch)}&per_page=${RUNS}`,
        token,
        'json',
        'Actions',
      ).catch((e) => {
        if (e.denied) return null;
        throw e;
      });
      const deploys =
        runs &&
        (Array.isArray(runs.workflow_runs) ? runs.workflow_runs : [])
          .filter((r) => /deploy/i.test(`${r.name} ${r.path}`))
          .map((r) => ({
            id: Number(r.id),
            state:
              r.status !== 'completed'
                ? 'running'
                : r.conclusion === 'success'
                  ? 'done'
                  : ['cancelled', 'skipped'].includes(r.conclusion)
                    ? 'stopped'
                    : 'failed',
            title: one(r.display_title),
            commit: String(r.head_sha || '').slice(0, 7),
            started: r.created_at,
            ...(r.status === 'completed' ? { ended: r.updated_at } : {}),
            url: `${web}/actions/runs/${Number(r.id)}`,
          }));
      const last = deploys?.find((d) => d.state === 'done');
      return {
        source: 'github',
        repo: pane.repo,
        url: web,
        branch,
        open: open.map((p) => ({ ...p.is, draft: p.draft, since: p.since })),
        // live: whether a deploy that worked began after it was merged into the main branch. null: that can't be told.
        merged: closed
          .filter((p) => p.merged)
          .sort((a, b) => (a.merged < b.merged ? 1 : -1))
          .slice(0, MERGED)
          .map((p) => ({
            ...p.is,
            at: p.merged,
            into: p.into,
            live: !last || p.into !== branch ? null : p.merged <= last.started,
          })),
        closed: closed
          .filter((p) => !p.merged)
          .slice(0, CLOSED)
          .map((p) => p.is.number), // without being merged
        deploys: deploys && deploys.slice(0, 5),
      };
    },
    news(was, now) {
      const out = [],
        had = new Map(was.open.map((p) => [p.number, p])),
        merged = new Map(was.merged.map((p) => [p.number, p])),
        name = (p) => `[#${p.number}](${p.url}) ${plain(p.title)}`;
      for (const p of now.open) {
        const b = had.get(p.number);
        if (!b) out.push(`New${p.draft ? ', a draft' : ''}: ${name(p)}`);
        else if (b.draft !== p.draft) out.push(`${p.draft ? 'A draft again' : 'Ready for review'}: ${name(p)}`);
      }
      for (const p of now.merged) {
        const b = merged.get(p.number);
        if (p.live && (b ? !b.live : had.has(p.number))) out.push(`Live: ${name(p)}`);
        else if (!b && had.has(p.number)) out.push(`Merged: ${name(p)}`);
      }
      for (const p of was.open) if (now.closed.includes(p.number)) out.push(`Closed: ${name(p)}`);
      const known = new Map((was.deploys || []).map((d) => [d.id, d.state]));
      if (was.deploys)
        for (const d of now.deploys || [])
          if (d.state === 'failed' && known.get(d.id) !== 'failed')
            out.push(`A deploy failed: [${plain(d.title) || d.commit}](${d.url})`);
      return out;
    },
  };
}

/** kinds: { name: { read, news } }, by what a card is set to read (its pane's from). A kind may also have: gap, ms between two looks of one card; lane(email), who waits for whom, where it isn't
 *  everyone for everyone; same(was, now), whether two readings count as one; about(email, pane), more for the card to show; kept(email, pane, is), told once a reading is saved; tidy(email, on);
 *  and holds: ms after which what it read is forgotten, with emptied(is), what stays of it.
 *  way: what holds for all that goes out (system/gate.js). A kind whose site differs from card to card asks it itself, each time it goes out. */
export function makeSources({ db, kinds, way = OPEN_GATE, now = Date.now }) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_sources (email TEXT NOT NULL, card TEXT NOT NULL, what TEXT NOT NULL, doc TEXT NOT NULL, news TEXT NOT NULL DEFAULT '',
      checked_at INTEGER NOT NULL, changed_at INTEGER NOT NULL, PRIMARY KEY (email, card))`);
  const q = {
    get: db.prepare('SELECT * FROM desk_sources WHERE email = ? AND card = ?'),
    all: db.prepare('SELECT card FROM desk_sources WHERE email = ?'),
    old: db.prepare(
      "SELECT * FROM desk_sources WHERE substr(what, 1, ?) = ? AND (checked_at < ? OR (changed_at < ? AND news != ''))",
    ),
    empty: db.prepare('UPDATE desk_sources SET doc = ?, news = ? WHERE email = ? AND card = ?'),
    drop: db.prepare('DELETE FROM desk_sources WHERE email = ? AND card = ?'),
    seen: db.prepare('UPDATE desk_sources SET checked_at = ? WHERE email = ? AND card = ?'),
    put: db.prepare(
      'INSERT INTO desk_sources (what, doc, news, checked_at, changed_at, email, card) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (email, card) DO UPDATE SET what = excluded.what, doc = excluded.doc, news = excluded.news, checked_at = excluded.checked_at, changed_at = excluded.changed_at',
    ),
  };
  // One look at a time, for everyone: Timers go off together, and what comes back can be large. A kind with lanes of its own has one at a time in each.
  const turns = new Map(); // lane → its last look
  const kindOf = (pane) => (Object.hasOwn(kinds, pane.from ?? '') ? kinds[pane.from] : null);
  const begun = new Map(); // when each card looked last, and at what
  /** Whether a card looked at the same thing only a moment ago. */
  const early = (email, pane) => {
    const b = begun.get(`${email} ${pane.id}`);
    return !!b && b.what === sourceKey(pane) && now() - b.at < (kindOf(pane)?.gap ?? GAP);
  };
  /** What's left of a reading, for a kind that keeps it only for a while: { doc, news }. */
  function left(r, kind) {
    if (!kind?.holds) return r;
    const since = now() - kind.holds;
    return {
      doc: r.checked_at < since ? JSON.stringify(kind.emptied(JSON.parse(r.doc))) : r.doc,
      news: r.changed_at < since ? '' : r.news,
    };
  }
  /** Forget for good what's older than its kind keeps it, everyone's. rounds.js calls it each hour. */
  function expire() {
    for (const [from, kind] of Object.entries(kinds)) {
      if (!kind.holds) continue;
      const since = now() - kind.holds,
        begins = `${from} `;
      for (const r of q.old.all(begins.length, begins, since, since)) {
        const is = left(r, kind);
        q.empty.run(is.doc, is.news, r.email, r.card);
      }
    }
  }
  /** What a card read last, if that's what it's set to now: { text, news, checkedAt, changedAt }, or null. */
  function last(email, pane) {
    const r = q.get.get(email, pane.id);
    if (r?.what !== sourceKey(pane)) return null;
    const is = left(r, kindOf(pane));
    return { text: is.doc, news: is.news, checkedAt: r.checked_at, changedAt: r.changed_at };
  }
  /** Ask a card's source. Answers { changed, text, news }: news is empty the first time, when there's nothing to compare with. Throws Trouble. still(): whether to keep it. */
  function check(email, pane, still = () => true) {
    const lane = `${pane.from} ${kindOf(pane)?.lane?.(email) ?? ''}`;
    const mine = (turns.get(lane) ?? Promise.resolve()).then(() => {
      if (!still()) throw new Trouble('Stopped.');
      return look(email, pane, still);
    });
    const over = mine
      .catch(() => {})
      .then(() => {
        if (turns.get(lane) === over) turns.delete(lane);
      });
    turns.set(lane, over);
    return mine;
  }
  async function look(email, pane, still) {
    const kind = kindOf(pane);
    if (!kind) throw new Trouble('This card has no source Hetu knows.');
    const { host } = SOURCES[pane.from],
      shut = host && way.no(email, host, pane.id);
    if (shut) throw new Trouble(shut);
    begun.set(`${email} ${pane.id}`, { what: sourceKey(pane), at: now() });
    const is = await kind.read({ email, pane });
    if (!still()) throw new Trouble('Stopped.');
    const had = last(email, pane),
      text = JSON.stringify(is);
    if (had && (had.text === text || kind.same?.(JSON.parse(had.text), is))) {
      // What is kept only for a while has to be the reading of now: the time it's kept begins anew.
      if (kind.holds) q.put.run(sourceKey(pane), text, had.news, now(), had.changedAt, email, pane.id);
      else q.seen.run(now(), email, pane.id);
      kind.kept?.(email, pane, is);
      return { changed: false, text: kind.holds ? text : had.text, news: had.news };
    }
    const lines = had ? kind.news(JSON.parse(had.text), is) : [],
      more = lines.length - MAX_LINES;
    // Something small moved that's worth no words, such as a title: the data goes on, and the last news stays.
    const said = lines.length
      ? [...lines.slice(0, MAX_LINES).map((l) => `- ${l}`), ...(more > 0 ? [`- And ${more} more`] : [])].join('\n')
      : '';
    q.put.run(sourceKey(pane), text, said || had?.news || '', now(), now(), email, pane.id);
    kind.kept?.(email, pane, is);
    return { changed: true, text, news: said };
  }
  /** Forget the cards that are on no board. on: the ids that are. */
  function tidy(email, on) {
    for (const k of Object.values(kinds)) k.tidy?.(email, on);
    for (const r of q.all.all(email))
      if (!on.has(r.card)) {
        q.drop.run(email, r.card);
        begun.delete(`${email} ${r.card}`);
      }
  }
  const about = (email, pane) => kindOf(pane)?.about?.(email, pane) ?? {};
  return { check, early, last, tidy, about, expire };
}
