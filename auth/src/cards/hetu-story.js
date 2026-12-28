// The story of Hetu's own kinds of card: what changed on each, and what's built but not live yet. What changed is written in the files in story/, one for
// each pull request that touches a card, so a file that main doesn't have yet is a change that's on its way: for an owner with a GitHub token those are
// read from the open pull requests. README.md in this folder's desk page ("The story of Hetu's own cards") says how to write one.
import { readFileSync, readdirSync } from 'node:fs';
import { KINDS } from '../../desk/agents/kinds-of-change.js';
import { API, Trouble, askGitHub } from '../repos/repo.js';

const REPO = '',
  FOLDER = 'auth/src/cards/story';
const HERE = new URL('./story/', import.meta.url);
const MOST = { files: 300, bytes: 200_000, text: 300, asked: 600, ways: 6 }; // of what a pull request can bring
const FRESH = 60_000; // ms that what GitHub said is used again
const NAME = /^[\w.-]{1,120}\.json$/;

const cut = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
/** What a file says: [{ at, pr, cards: { kind: { kind, text, asked } } }]. A pull request can hold anything, so only what fits is taken. */
export function readStory(text) {
  let all;
  try {
    all = JSON.parse(text);
  } catch {
    return [];
  }
  return (Array.isArray(all) ? all : [all]).flatMap((x) => {
    if (!x || typeof x !== 'object' || !x.cards || typeof x.cards !== 'object') return [];
    const cards = {};
    for (const [app, line] of Object.entries(x.cards)) {
      const [, kind, said] = /^([a-z]+): ([^]+)$/.exec(cut(line, MOST.text)) || [];
      if (!/^[a-z]{1,20}$/.test(app) || !Object.hasOwn(KINDS, kind)) continue;
      const asked = cut(typeof x.asked === 'string' ? x.asked : x.asked?.[app], MOST.asked);
      cards[app] = { kind, text: said, ...(asked ? { asked } : {}) };
    }
    return [{ at: Date.parse(x.at) || 0, pr: Number.isSafeInteger(x.pr) && x.pr > 0 ? x.pr : 0, cards }];
  });
}
/** Those files in a folder: { name: [entries] }. */
export const storiesIn = (dir = HERE) =>
  Object.fromEntries(
    readdirSync(dir)
      .filter((f) => NAME.test(f))
      .map((f) => [f, readStory(readFileSync(new URL(f, dir), 'utf8'))]),
  );

/** files: storiesIn(). tokenFor(email): the GitHub token of an owner, or ''. */
export function makeHetuStory({ db, files = storiesIn(), tokenFor = () => '', fetchImpl, now = Date.now }) {
  db.exec('CREATE TABLE IF NOT EXISTS desk_hetu_story (file TEXT PRIMARY KEY, at INTEGER NOT NULL)');
  const get = askGitHub(fetchImpl);
  // A file without a date came with the update that's starting now, or with the one that first had it.
  const note = db.prepare('INSERT OR IGNORE INTO desk_hetu_story (file, at) VALUES (?, ?)'),
    seen = db.prepare('SELECT at FROM desk_hetu_story WHERE file = ?');
  for (const f of Object.keys(files)) note.run(f, now());
  const lines = Object.entries(files)
    .flatMap(([f, entries]) => entries.map((x) => ({ ...x, at: x.at || seen.get(f).at })))
    .sort((a, b) => b.at - a.at || b.pr - a.pr);

  const entry = ({ at, pr, cards }, app, whole) => {
    const { asked, ...x } = cards[app];
    return {
      ...(at ? { at } : {}),
      ...x,
      ...(whole && asked ? { asked } : {}),
      ...(whole && pr ? { pr, url: `https://github.com/${REPO}/pull/${pr}` } : {}),
    };
  };
  /** What changed on a kind of card, newest first. whole: for an owner, with what was asked for and the pull request. */
  const of = (app, whole = false) => lines.filter((x) => Object.hasOwn(x.cards, app)).map((x) => entry(x, app, whole));

  /** What came to it after a time, for its owner: with a card made theirs, what Hetu's own gained since. */
  const since = (app, at) => of(app, true).filter((x) => x.at > at);
  /** The same for an agent: a day instead of a time. */
  const toRead = (app) =>
    of(app).map(({ at, kind, text }) => ({ day: new Date(at).toISOString().slice(0, 10), kind, text }));

  const read = new Map(); // a commit or a file on GitHub → what it holds: neither ever changes
  let last = { at: 0, email: '', all: null };
  async function once(key, ask) {
    if (!read.has(key)) {
      if (read.size > 2000) read.clear();
      read.set(key, await ask());
    }
    return read.get(key);
  }
  /** The files in the folder that one commit has and this Hetu doesn't: [{ name, sha }]. */
  const added = (commit, token) =>
    once(`c:${commit}`, async () => {
      let list;
      try {
        list = await get(`${API}/repos/${REPO}/contents/${FOLDER}?ref=${commit}`, token);
      } catch (e) {
        if (e.missing) return []; // it began before there was such a folder
        throw e;
      }
      return (Array.isArray(list) ? list : [])
        .filter((f) => NAME.test(f.name) && !Object.hasOwn(files, f.name) && f.size <= MOST.bytes)
        .slice(0, MOST.files)
        .map((f) => ({ name: f.name, sha: String(f.sha) }));
    });
  const inside = (sha, token) =>
    once(`f:${sha}`, async () => {
      const { content } = await get(`${API}/repos/${REPO}/git/blobs/${encodeURIComponent(sha)}`, token);
      return readStory(Buffer.from(String(content), 'base64').toString('utf8'));
    });
  async function onTheWay(token) {
    const open = [];
    for (let page = 1; page <= 3; page++) {
      const some = await get(`${API}/repos/${REPO}/pulls?state=open&per_page=100&page=${page}`, token);
      open.push(...some);
      if (some.length < 100) break;
    }
    // Only the repository's own branches: anyone could open one from a copy. A joined release holds the files of others, so the oldest one with a file has it.
    const pulls = open
      .filter((x) => x.head?.repo?.full_name === REPO && /^[a-f0-9]{40}$/.test(x.head.sha))
      .sort((a, b) => a.number - b.number);
    const found = new Array(pulls.length);
    let next = 0;
    await Promise.all(
      Array.from({ length: MOST.ways }, async () => {
        while (next < pulls.length) {
          const i = next++;
          found[i] = await added(pulls[i].head.sha, token);
        }
      }),
    );
    const names = new Set(),
      all = [];
    for (const [i, list] of found.entries())
      for (const f of list) {
        if (names.has(f.name)) continue;
        names.add(f.name);
        for (const x of await inside(f.sha, token)) all.push({ ...x, at: 0, pr: pulls[i].number });
      }
    return all.sort((a, b) => b.pr - a.pr);
  }
  /** What's built for a kind of card and not live yet: { coming }, with needs: 'key' without a GitHub token, or error. */
  async function coming(email, app) {
    if (!REPO) return { coming: [] }; // a copy of Hetu that says no repository (deploy/public)
    try {
      if (!last.all || last.email !== email || now() - last.at > FRESH) {
        const token = tokenFor(email);
        if (!token) return { coming: [], needs: 'key' };
        const all = onTheWay(token);
        last = { at: now(), email, all };
        all.catch(() => {
          if (last.all === all) last.all = null;
        });
      }
      const all = await last.all;
      return { coming: all.filter((x) => Object.hasOwn(x.cards, app)).map((x) => entry(x, app, true)) };
    } catch (e) {
      if (!(e instanceof Trouble)) console.error('hetu-story', String(e?.message || e));
      return { coming: [], error: e instanceof Trouble ? e.message : 'GitHub couldn’t answer just now.' };
    }
  }
  return { of, since, toRead, coming };
}
