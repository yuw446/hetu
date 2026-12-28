// The Repo card: type a repository's name, see what's in it and what naming its parts would cost, press a button, and get a
// board of its parts (map.js). A part's code can be opened from there: one file at a time, as it was at the board's commit.
// This server never runs any of it. A file that needs nothing else can run in the browser, sealed (code-run.js).
//
// Reading: only GET requests, only to GitHub, and the code comes as one archive that's read as text in a program of its own
// (repo-child.js). A private repository needs a GitHub token from Settings (keys.js), which goes to api.github.com and
// nowhere else: not to the page, a card, an agent or an AI. Naming is one request to an AI without tools; it can only answer
// with words, which repo-map.js holds to the real files. Without it, the names come from the code's own files and comments.
import { MAX_BOARDS } from '../../desk/boards/layout.js';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { mapOf, named, NAMING, FEW } from './repo-map.js';
import { clean, laid } from '../boards/map.js';
import { renewParts, renewBoard, markParts } from './repo-renew.js';
import { priceOf } from '../agents/usage.js';

export const API = 'https://api.github.com',
  ARCHIVES = 'codeload.github.com';
const MAX_JSON = 8 * 1024 * 1024,
  MAX_ARCHIVE = 40 * 1024 * 1024,
  MAX_FOUND = 6 * 1024 * 1024,
  MAX_KNOWN = 1.25 * 1024 * 1024,
  HEAP_MB = 64,
  READ_MS = 120_000,
  FETCH_MS = 30_000,
  KEEP_MS = 60 * 60_000,
  KEPT = 5,
  MAX_SHOWN = 1_000_000,
  KEPT_FILES = 20,
  KEPT_TEXT = 4_000_000,
  ASK_MS = 10 * 60_000,
  AGAIN_MS = 20_000,
  ASIDE_MS = 30_000;
const HOME = fileURLToPath(new URL('../..', import.meta.url)),
  CHILD = fileURLToPath(new URL('./repo-child.js', import.meta.url)),
  INSIDE = fileURLToPath(new URL('./repo-inside-child.js', import.meta.url));
const THINKS = { usual: 5000, most: 16_000 }; // tokens an answer takes, thinking included; the most is ai.js's own limit
const NAME = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/,
  REPO = /^(?!\.{1,2}$)[A-Za-z0-9._-]{1,100}$/;

/** A failure to show on the card. */
export class Trouble extends Error {}

/** "owner/name", from that or from a GitHub address; '' when it's neither. */
export function repoName(said) {
  const t = String(said ?? '')
      .trim()
      .replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, '')
      .replace(/[?#].*$/, ''),
    [owner = '', name = ''] = t.split('/');
  const repo = name.replace(/\.git$/, '');
  return NAME.test(owner) && REPO.test(repo) ? `${owner}/${repo}` : '';
}

/**
 * Read an archive (its bytes, as they come) in a program of its own: { facts, parts, asked }. It has no settings, may read
 * only Hetu's own code and write no files, and is stopped when it takes too long or answers too much.
 */
export const readArchive = (bytes, repo, ms = READ_MS) => aside(CHILD, bytes, repo, ms);
/** Take a part of a repository apart, in a program as closed off as that one (repo-inside-child.js). how: { names } with an archive, {} with what's asked, as JSON.
 *  The first answer is kept and only handed on to the next program, so it stays text, and is held to MAX_KNOWN. */
export const takeApart = (bytes, how, ms = READ_MS) =>
  aside(INSIDE, bytes, how, ms, how.names ? { most: MAX_KNOWN, asText: true } : {});
async function aside(program, bytes, how, ms, { most = MAX_FOUND, asText = false } = {}) {
  const child = spawn(
    process.execPath,
    [
      '--permission',
      `--allow-fs-read=${HOME}`,
      '--allow-fs-write=/proc/self/oom_score_adj',
      `--max-old-space-size=${HEAP_MB}`,
      '--max-semi-space-size=2',
      program,
      JSON.stringify(how),
    ],
    { env: {}, cwd: '/', stdio: ['pipe', 'pipe', 'ignore'] },
  );
  const got = [];
  let size = 0,
    late = false,
    trouble = null;
  const stop = setTimeout(() => {
    late = true;
    child.kill('SIGKILL');
  }, ms);
  child.stdout.on('data', (c) => {
    if ((size += c.length) > most) child.kill('SIGKILL');
    else got.push(c);
  });
  const ended = new Promise((done) => {
    child.once('error', () => done(-1));
    child.once('close', (code, signal) => done(code ?? signal));
  });
  // It may stop listening before the end, when it has read enough; only a failure of the download itself counts.
  pipeline(bytes, child.stdin).catch((e) => {
    if (e instanceof Trouble) {
      trouble = e;
      child.kill('SIGKILL');
    }
  });
  const code = await ended;
  clearTimeout(stop);
  if (trouble) throw trouble;
  if (late) throw new Trouble('That repo took too long to read.');
  if (code === 0)
    try {
      const said = Buffer.concat(got).toString('utf8'),
        read = JSON.parse(said);
      return asText ? said : read;
    } catch {
      /* as below */
    }
  console.error('repo card: reading ended with', code);
  throw new Trouble(
    ['SIGKILL', 'SIGABRT', 'SIGTRAP', 134, 133].includes(code)
      ? 'That repo is too big for Hetu to read.'
      : 'That repo couldn’t be read.',
  );
}

const NO_REPO = 'GitHub has no repo by that name that Hetu can see. If it’s private, add a GitHub token in Settings.',
  NOT_NOW = 'GitHub couldn’t answer just now. Try again in a minute.';
/** get(url, token, kind, right): one GET to GitHub. The token goes to its API only: an archive's address carries its own short-lived pass.
 *  right: what the token has to be allowed to read, for the card to say so. Such a refusal has denied: true. */
export const askGitHub = (fetchImpl = fetch) =>
  async function get(url, token, kind = 'json', right = 'Contents') {
    let r,
      at = url;
    for (let hops = 0; ; hops++) {
      const u = new URL(at),
        api = u.origin === API;
      if (u.protocol !== 'https:' || (!api && u.host !== ARCHIVES) || hops > 3)
        throw new Trouble('GitHub sent an answer Hetu doesn’t follow.');
      try {
        r = await fetchImpl(at, {
          redirect: 'manual',
          signal: AbortSignal.timeout(kind === 'json' ? FETCH_MS : READ_MS),
          headers: {
            accept: 'application/vnd.github+json',
            'user-agent': 'repo-card',
            ...(api ? { 'x-github-api-version': '2022-11-28' } : {}),
            ...(api && token ? { authorization: `Bearer ${token}` } : {}),
          },
        });
      } catch {
        throw new Trouble('GitHub can’t be reached just now.');
      }
      if (![301, 302, 307, 308].includes(r.status)) break;
      at = new URL(r.headers.get('location') || '', at).href;
    }
    if (r.status === 401)
      throw new Trouble('GitHub didn’t accept your token. It may have expired: replace it in Settings.');
    if (r.status === 404 || r.status === 451) throw Object.assign(new Trouble(NO_REPO), { missing: true });
    if (r.status === 429 || (r.status === 403 && r.headers.get('x-ratelimit-remaining') === '0'))
      throw new Trouble(
        token
          ? 'GitHub wants a pause. Try again in an hour.'
          : 'GitHub wants a pause. Try again in an hour, or add a GitHub token in Settings.',
      );
    if (r.status === 403)
      throw Object.assign(
        new Trouble(
          token
            ? `Your GitHub token can’t read this. It needs “${right}: Read-only” for the repo.`
            : 'GitHub doesn’t show this without a token. Add one in Settings.',
        ),
        { denied: true },
      );
    if (r.status === 409) throw new Trouble('That repo is empty.');
    if (!r.ok) throw new Trouble(NOT_NOW);
    if (kind === 'json') {
      let text = '',
        size = 0;
      const read = new TextDecoder();
      try {
        for await (const c of r.body) {
          if ((size += c.length) > MAX_JSON) throw new Trouble('GitHub’s answer was too long to read.');
          text += read.decode(c, { stream: true });
        }
        return JSON.parse(text + read.decode());
      } catch (e) {
        throw e instanceof Trouble ? e : new Trouble(NOT_NOW);
      }
    }
    return (async function* bytes() {
      let size = 0;
      try {
        for await (const c of r.body) {
          if ((size += c.length) > MAX_ARCHIVE) throw new Trouble('That repo is too big: 40 MB is the most, packed.');
          yield c;
        }
      } catch (e) {
        throw e instanceof Trouble ? e : new Trouble('GitHub stopped partway. Try again.');
      }
    })();
  };

/**
 * maps: map.js. tokenFor(email): the GitHub token from Settings, or ''. ai: ai.js, or null; it asks with the person's own key.
 * One repository is read at a time, so this never takes the server away from signing people in.
 */
export function makeRepos({
  maps,
  desk = null,
  tokenFor = () => '',
  ai = null,
  fetchImpl = fetch,
  read = readArchive,
  apart = takeApart,
  now = Date.now,
}) {
  const cards = new Map(); // email + card → what it shows, and what it read
  const files = new Map(); // the last files opened
  let reading = false,
    working = 0; // working: how many parts are being taken apart
  const keyOf = (email, card) => `${String(email).toLowerCase()} ${card}`;
  const get = askGitHub(fetchImpl);

  /** The newest commit of a branch: { commit, day }. */
  async function newest(repo, branch, token) {
    const head = await get(`${API}/repos/${repo}/commits/${encodeURIComponent(branch)}`, token),
      commit = String(head.sha || '');
    if (!/^[a-f0-9]{40}$/.test(commit)) throw new Trouble('GitHub couldn’t answer just now. Try again in a minute.');
    return { commit, day: String(head.commit?.committer?.date || '').slice(0, 10) };
  }
  /** Read a repository as it is now: { facts, parts, asked, info, secret }. */
  async function readNow(email, repo) {
    const token = tokenFor(email),
      about = await get(`${API}/repos/${repo}`, token),
      name = repoName(about.full_name) || repo,
      branch = String(about.default_branch || 'main');
    const info = { name, url: `https://github.com/${name}`, branch, ...(await newest(name, branch, token)) };
    const got = await read(await get(`${API}/repos/${name}/tarball/${info.commit}`, token, 'archive'), info);
    if (!Object.keys(got.facts.files).length)
      throw new Trouble(
        'There’s no JavaScript or TypeScript in it that Hetu can read. Other languages can’t be read yet.',
      );
    return { ...got, info, secret: about.private === true };
  }

  /** What naming the parts costs, in dollars: { about, most }, or null when it can't be done or has no price here. */
  function costOf(email, asked) {
    const price = ai?.canAsk(email) ? priceOf(ai.model) : null;
    if (!price) return null;
    const said = asked.prompt + NAMING,
      wide = said.length - said.replace(/[^\x00-\x7f]/g, '').length;
    const tokens = (said.length - wide) / 3 + wide * 1.5,
      cost = (out) => (tokens * price[0] + out * price[1]) / 1e6; // code is about 3 characters a token, Chinese under one
    return { about: cost(THINKS.usual + asked.most * 60), most: cost(THINKS.most) };
  }

  /** The last board made of a repo, and whether it can be brought up to what was just read; or null. */
  function before(email, s) {
    const b = maps.last(email, s.repo),
      have = b && boardFor(email, b.id);
    return (
      b && { ...b, behind: !!have && have.map.source.name === s.repo && have.map.source.code.commit !== s.info.commit }
    );
  }
  /** What the card shows. Nothing of the code goes to the page here, only counts. */
  function state(email, card) {
    const s = cards.get(keyOf(email, card));
    if (!s) return { status: 200, step: '' };
    const { repo, step, problem, found, cost, board } = s;
    return {
      status: 200,
      repo,
      step,
      problem,
      found,
      cost,
      board,
      token: !!tokenFor(email),
      ...(step === 'read' && !board ? { before: before(email, s) } : {}),
    };
  }

  /** Read a repository. Answers at once; the card asks how it goes. */
  function look(email, card, said) {
    const repo = repoName(said),
      k = keyOf(email, card);
    if (!repo) return { status: 400, error: 'Type it as owner/name, or paste its address on GitHub.' };
    if (reading || ['reading', 'naming'].includes(cards.get(k)?.step))
      return { status: 409, error: 'A repo is being read already. Try again in a moment.' };
    const s = { repo, step: 'reading', problem: '', at: now() };
    cards.delete(k);
    cards.set(k, s);
    reading = true;
    for (const [id, x] of cards)
      if ((cards.size > KEPT || now() - x.at > KEEP_MS) && x !== s && x.step !== 'naming') cards.delete(id);
    s.work = (async () => {
      const { facts, parts, asked, info, secret } = await readNow(email, repo),
        files = Object.values(facts.files),
        { name, commit, day } = info;
      Object.assign(s, {
        repo: name,
        facts,
        parts,
        info,
        asked,
        cost: costOf(email, asked),
        step: 'read',
        found: {
          commit: commit.slice(0, 7),
          day,
          private: secret,
          files: files.length,
          lines: files.reduce((n, f) => n + f.lines, 0),
          programs: facts.programs.length,
          parts: parts.length,
          cut: facts.cut,
          left: facts.left,
        },
      });
    })()
      .catch((e) => {
        if (!(e instanceof Trouble)) console.error('repo card:', e);
        Object.assign(s, { step: 'failed', problem: e instanceof Trouble ? e.message : 'Something went wrong here.' });
      })
      .finally(() => {
        reading = false;
      });
    return state(email, card);
  }

  /** Make the board of what was read. ask: have an AI name the parts first, which costs money. */
  function make(email, card, { ask = false, board = '' } = {}) {
    const s = cards.get(keyOf(email, card));
    if (s?.step === 'naming') return { status: 409, error: 'It’s being made already.' };
    if (s?.step !== 'read') return { status: 409, error: 'Read the repo again first.' };
    if (!maps.room(email)) return { status: 400, error: `${MAX_BOARDS} boards is the most. Delete one first.` };
    const put = (parts) => {
      const r = maps.make(email, mapOf(s.facts, parts, s.info));
      if (r.status !== 200) throw new Trouble(r.error);
      s.board = { ...r.board, cards: r.cards, cords: r.cords, links: r.links };
    };
    s.problem = '';
    delete s.board;
    if (!ask) {
      try {
        put(s.parts);
      } catch (e) {
        if (!(e instanceof Trouble)) throw e;
        return { status: 400, error: e.message };
      }
      return state(email, card);
    }
    if (!s.cost) return { status: 409, error: 'Add an Anthropic API key in Settings first.' };
    s.step = 'naming';
    s.work = (async () => {
      const r = await ai.ask(email, { board, card, system: NAMING, prompt: s.asked.prompt });
      if (r.problem) throw new Trouble(r.problem);
      const parts = named(s.facts, s.parts, r.answer);
      if (!parts)
        throw new Trouble(
          'The answer couldn’t be used. The run was paid for; you can still make the board without AI.',
        );
      put(parts);
    })()
      .catch((e) => {
        if (!(e instanceof Trouble)) console.error('repo card:', e);
        s.problem = e instanceof Trouble ? e.message : 'Something went wrong here.';
      })
      .finally(() => {
        s.step = 'read';
      });
    return state(email, card);
  }

  // ---------- a board whose repo has moved on ----------
  const heads = new Map(); // person + repo → the newest commit, as GitHub last said, for a while: opening a board asks
  const plans = new Map(); // person + board → what bringing it up to date would do
  const boardFor = (email, id) => {
    const b = desk?.list(String(email).toLowerCase()).find((x) => x.id === id),
      on = b && maps.on(email, b.layout);
    return on ? { b, ...on } : null;
  };
  const none = {
    status: 404,
    error:
      'This board isn’t made of a repo, or it’s from before Hetu kept its files. Make it again with the Repo card.',
  };

  /** Whether the repo a board was made of has a newer commit: { repo, commit, day, was, behind }. again: they asked, so GitHub is asked now. */
  async function moved(email, id, again = false) {
    const have = boardFor(email, id);
    if (!have) return none;
    const from = have.map.source.code,
      k = keyOf(email, from.repo),
      had = heads.get(k);
    let head = had && now() - had.at < (again ? AGAIN_MS : ASK_MS) ? had : null;
    if (!head) {
      head = await newest(from.repo, from.branch || 'HEAD', tokenFor(email)).then(
        (x) => ({ ...x, at: now() }),
        (e) => {
          if (!(e instanceof Trouble)) throw e;
          return { problem: e.message, at: now() };
        },
      );
      heads.delete(k);
      heads.set(k, head);
      while (heads.size > 200) heads.delete(heads.keys().next().value);
    }
    return head.problem
      ? { status: again ? 502 : 200, error: head.problem, repo: from.repo, behind: false }
      : {
          status: 200,
          repo: from.repo,
          commit: head.commit,
          day: head.day,
          was: have.map.source.at,
          behind: head.commit !== from.commit,
        };
  }

  /** Read the repo again, and work out what would change on the board. Changes nothing. Answers at once; the page asks how it goes. */
  function renew(email, id) {
    const have = boardFor(email, id),
      k = keyOf(email, id);
    if (!have) return none;
    if (plans.get(k)?.step === 'reading') return plan(email, id);
    if (reading) return { status: 409, error: 'A repo is being read already. Try again in a moment.' };
    const s = { step: 'reading', at: now(), was: have.id };
    plans.delete(k);
    plans.set(k, s);
    reading = true;
    for (const [x, p] of plans) if ((plans.size > KEPT || now() - p.at > KEEP_MS) && p !== s) plans.delete(x);
    s.work = (async () => {
      const from = have.map.source.code,
        got = await readNow(email, from.repo),
        code = have.map.parts.flatMap((p) => p.code || []);
      heads.set(keyOf(email, from.repo), { commit: got.info.commit, day: got.info.day, at: now() });
      // How each file was then. A board from before that was kept has its old commit read too, or goes by how long the files were.
      let was = new Map(code.map((x) => [x.file, x.sha]));
      s.guess = false;
      if (code.some((x) => !x.sha)) {
        was =
          (await get(`${API}/repos/${from.repo}/tarball/${from.commit}`, tokenFor(email), 'archive')
            .then((a) => read(a, got.info))
            .then(
              (x) => new Map(Object.entries(x.facts.files).map(([f, y]) => [f, y.sha])),
              (e) => {
                if (!(e instanceof Trouble)) throw e;
                s.guess = true;
                return null;
              },
            )) ||
          new Map(
            code.map((x) => [x.file, got.facts.files[x.file]?.lines === x.lines ? got.facts.files[x.file].sha : '']),
          );
      }
      const { facts, parts, from: back, changed } = renewParts(got.facts, got.parts, have.map, was);
      if (!parts.length)
        throw new Trouble('None of this board’s files are in the repo any more. Make a new board of it.');
      Object.assign(s, {
        step: 'ready',
        id: maps.newId(),
        info: got.info,
        map: clean(markParts(mapOf(facts, parts, got.info), changed, from.commit.slice(0, 7))),
        back,
        changed,
        dirs: parts.map((p) => p.program.dir),
      });
    })()
      .catch((e) => {
        if (!(e instanceof Trouble)) console.error('repo board:', e);
        Object.assign(s, { step: 'failed', problem: e instanceof Trouble ? e.message : 'Something went wrong here.' });
      })
      .finally(() => {
        reading = false;
      });
    return plan(email, id);
  }

  /** The board as it would be, from how it is this moment; null when it isn't the one that was read for any more. */
  function next(email, id, s) {
    const have = boardFor(email, id);
    return have?.id === s.was
      ? { have, ...renewBoard(have.b.layout, s.was, s.id, have.map, s.map, s.back, s.dirs) }
      : null;
  }
  /** What bringing a board up to date would do: { step, problem }, and once it's read { repo, commit, day, news, cords, layout }. */
  function plan(email, id) {
    const s = plans.get(keyOf(email, id));
    if (!s) return { status: 200, step: '' };
    if (s.step !== 'ready') return { status: 200, step: s.step, problem: s.problem };
    const r = next(email, id, s);
    if (!r) return { status: 200, step: 'failed', problem: 'This board changed meanwhile. Look again.' };
    const row = (n) => {
      const c = s.changed[n];
      return {
        name: r.cards.of.get(n)?.title || s.map.parts[n].name,
        card: r.cards.of.get(n)?.id || '',
        files: { new: c?.new.length || 0, changed: c?.changed.length || 0, gone: c?.gone.length || 0 },
        says: (!c?.all && s.map.parts[n].facts.find(([k]) => k.startsWith('Since '))?.[1]) || s.map.parts[n].says,
      };
    };
    const all = s.map.parts.map((_, n) => n),
      is = (kind) => all.filter((n) => s.map.parts[n].news === kind),
      fresh = r.cards.new;
    return {
      status: 200,
      step: 'ready',
      repo: s.info.name,
      commit: s.info.commit.slice(0, 7),
      day: s.info.day,
      was: r.have.map.source.at,
      guess: s.guess,
      news: {
        new: fresh.map(row),
        changed: is('changed').map(row),
        gone: r.cards.gone.map((p) => ({ name: p.title || 'Part', card: p.id })),
        noRoom: r.cards.noRoom.map(row),
      },
      cords: r.cords,
      layout: r.layout,
    };
  }
  /** Do it: { board }. */
  function update(email, id) {
    const s = plans.get(keyOf(email, id)),
      r = s?.step === 'ready' ? next(email, id, s) : null;
    if (!r) return { status: 409, error: 'This board changed meanwhile. Look again.' };
    const done = maps.swap(email, r.have.b, s.id, s.map, r.layout);
    if (done.status !== 200)
      return { status: done.status, error: done.error || 'That didn’t work. Try again in a moment.' };
    plans.delete(keyOf(email, id));
    return { status: 200, board: done.board };
  }

  /** A file as it was at a board's commit: { text, sha }. from: the map's { repo, commit }. */
  async function fileAt(email, from, file) {
    const k = `${String(email).toLowerCase()} ${from.repo} ${from.commit} ${file}`;
    if (!files.has(k)) {
      const got = await get(addressOf(from, file, from.commit), tokenFor(email));
      if (got.type !== 'file' || got.encoding !== 'base64' || got.size > MAX_SHOWN)
        throw new Trouble('That file is too long to show here. Open it on GitHub.');
      const bytes = Buffer.from(String(got.content), 'base64');
      files.set(k, {
        text: bytes.toString('utf8'),
        sha: crypto.createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex'),
      });
      let all = 0;
      for (const x of files.values()) all += x.text.length;
      for (const [old, x] of files)
        if (old !== k && (files.size > KEPT_FILES || all > KEPT_TEXT)) {
          files.delete(old);
          all -= x.text.length;
        }
    }
    return files.get(k);
  }
  const addressOf = (from, file, ref) =>
    `${API}/repos/${from.repo}/contents/${file.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(ref)}`;
  /** What to answer when that failed. */
  const unread = (e) => {
    if (!(e instanceof Trouble)) throw e;
    return {
      status: 502,
      error:
        e.message === NO_REPO
          ? 'GitHub doesn’t have that file at this commit any more, or your token can’t see it.'
          : e.message,
    };
  };
  /**
   * One file of a part's, as it was at the board's commit: { text, now }. now: 'same', 'changed' or 'gone' on GitHub since, or
   * '' when that can't be told. Only a file the map names can be asked for.
   */
  async function code(email, id, part, file) {
    const m = maps.get(email, id),
      from = m.map?.source.code,
      mine = m.map?.parts[part]?.code;
    if (!from || !mine?.some((x) => x.file === file || x.run?.files.includes(file)))
      return { status: 404, error: 'This board doesn’t have that file. Make the board again.' };
    try {
      const had = await fileAt(email, from, file);
      const now = await get(addressOf(from, file, from.branch || 'HEAD'), tokenFor(email)).then(
        (x) => (x.sha === had.sha ? 'same' : 'changed'),
        (e) => (e instanceof Trouble && e.message === NO_REPO ? 'gone' : ''),
      );
      return { status: 200, text: had.text, now };
    } catch (e) {
      return unread(e);
    }
  }

  const known = new Map(); // the last parts that were looked into: how their files hang together (survey() in repo-inside.js), as text
  /** Read the archive once more, for one part. It's kept a while, as a promise, so that asking twice reads it once. */
  function surveyed(email, id, n, from, mine) {
    const k = `${keyOf(email, id)} ${n}`,
      had = known.get(k);
    if (had) {
      known.delete(k);
      known.set(k, had);
      return had;
    } // the last one used goes last
    if (reading) throw new Trouble('A repo is being read already. Try again in a moment.');
    reading = true;
    const work = (async () => {
      const names = Buffer.from(JSON.stringify(mine)),
        bytes = await get(`${API}/repos/${from.repo}/tarball/${from.commit}`, tokenFor(email), 'archive');
      return apart(
        (async function* all() {
          yield names;
          yield* bytes;
        })(),
        { names: names.length },
      );
    })().finally(() => {
      reading = false;
    });
    known.set(k, work);
    work.catch(() => known.delete(k));
    while (known.size > KEPT) known.delete(known.keys().next().value);
    return work;
  }
  /**
   * What's inside a part, one level at a time, laid out to look at (laid() in map.js). want, from the card that's opened: { files, page?, fn? }, or nothing for the
   * part itself. A part of many files gives those, a few files give their functions, and a function its steps. Nothing is kept as a board, and no AI is asked.
   */
  async function inside(email, id, n, want = {}) {
    const m = maps.get(email, id),
      from = m.map?.source.code,
      mine = m.map?.parts[n]?.code?.map((x) => x.file),
      all = new Set(mine);
    if (!from || !mine) return { status: 404, error: 'This part has no code to look into. Make the board again.' };
    const list = want?.files === undefined ? mine : Array.isArray(want.files) ? [...new Set(want.files)] : [],
      fn = want?.fn === undefined ? '' : String(want.fn).slice(0, 200),
      page = Math.min(1000, Math.max(0, Math.trunc(Number(want?.page)) || 0));
    if (!list.length || !list.every((f) => all.has(f)) || (fn && list.length > 1))
      return { status: 404, error: 'This part doesn’t have that file.' };
    if (working >= 2) return { status: 429, error: 'Hetu is looking into something else. Try again in a moment.' };
    working++;
    try {
      const ask = {},
        few = list.length <= FEW;
      const known = fn ? '' : await surveyed(email, id, n, from, mine);
      if (few) ask.texts = await Promise.all(list.map(async (f) => [f, (await fileAt(email, from, f)).text]));
      if (fn) ask.fn = fn;
      else if (few) ask.page = page;
      else ask.files = list;
      const got = await apart(
        [Buffer.from(known ? `{"known":${known},${JSON.stringify(ask).slice(1)}` : JSON.stringify(ask))],
        {},
        ASIDE_MS,
      );
      if (!got?.parts.length)
        return {
          status: 422,
          error:
            few && !fn
              ? 'There are no functions in here that Hetu can read. Its code can still be opened.'
              : 'Hetu can’t read this one. Its code can still be opened.',
        };
      return { status: 200, ...laid(got, all) };
    } catch (e) {
      return unread(e);
    } finally {
      working--;
    }
  }
  /** For tests: wait until a card's work is over. */
  const settled = (email, card) => cards.get(keyOf(email, card))?.work;
  const renewed = (email, id) => plans.get(keyOf(email, id))?.work;
  return { state, look, make, code, inside, moved, renew, plan, update, settled, renewed };
}
