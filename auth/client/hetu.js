// The line to Hetu. The client calls out and keeps the call open; jobs come down it, and answers go back as small posts.
// Nothing here listens, so nothing on the network can reach this computer through it.
import crypto from 'node:crypto';
import { ENGINES } from './engines/index.js';
import { chunks } from './engines/chunks.js';
import { Trouble } from './engines/trouble.js';

const BODY = 48 * 1024,
  PIECE = 4000; // Hetu's web server takes 64 KB at once
// This computer's own limits. Hetu has limits too, but these hold even if someone else got hold of its server.
const LIMITS = { jobs: 20, ms: 10 * 60_000, text: 400_000, line: 12 * 1024 * 1024 };
const wait = (ms, signal) =>
  new Promise((r) => {
    const t = setTimeout(done, ms);
    function done() {
      clearTimeout(t);
      signal?.removeEventListener('abort', done);
      r();
    }
    signal?.addEventListener('abort', done, { once: true });
  });

/** An address Hetu may be at: https, or this computer itself, for trying things out. */
export function hetuAddress(text) {
  let u;
  try {
    u = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    u = null;
  }
  if (!u || u.username || !(u.protocol === 'https:' || ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)))
    throw new Error('Hetu’s address has to start with https://');
  return u.origin;
}
export async function pairWith(hetu, body) {
  const r = await fetch(`${hetu}/desk/client/pair`, {
    method: 'POST',
    redirect: 'error',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `Hetu answered ${r.status}.`);
  return d;
}

/**
 * Stay connected and do jobs until told to stop. settings(): what's shared, read afresh each time. log(text): a line to show.
 * Resolves to why it ended: 'removed' (cut off in Settings), 'replaced' (started again elsewhere) or 'stopped'.
 */
export async function stay({
  settings,
  version,
  log = () => {},
  signal,
  engines = ENGINES,
  every = 60_000,
  look = 2000,
  gather = 1500,
  quiet = 60_000,
  back = 1000,
  limits = {},
}) {
  const most = { ...LIMITS, ...limits },
    { hetu, token } = settings(),
    run = crypto.randomBytes(8).toString('hex');
  const headers = { authorization: `Bearer ${token}` };
  const ended = new AbortController();
  let why = 'stopped';
  const end = (reason) => {
    why = reason;
    ended.abort();
  };
  signal?.addEventListener('abort', () => ended.abort(), { once: true });
  /** A controller that also goes off when the client ends. */
  function linked() {
    const c = new AbortController(),
      off = () => c.abort();
    if (ended.signal.aborted) off();
    else ended.signal.addEventListener('abort', off, { once: true });
    return { signal: c.signal, abort: off, free: () => ended.signal.removeEventListener('abort', off) };
  }
  async function post(path, body) {
    const c = linked(),
      late = setTimeout(c.abort, 20_000);
    try {
      const r = await fetch(`${hetu}/desk/client/${path}`, {
        method: 'POST',
        redirect: 'error',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: c.signal,
      });
      return { status: r.status, ok: r.ok, body: await r.json().catch(() => ({})) };
    } finally {
      clearTimeout(late);
      c.free();
    }
  }

  // ---------- answers ----------
  // Pieces wait in out until the next post. Text of one answer that is side by side goes as one piece. Each piece gets its
  // number as it's sent, so when a post has to be repeated, Hetu hears it once.
  const jobs = new Map(),
    out = [];
  let sending = false;
  const say = (id, what) => {
    const job = jobs.get(id);
    if (job) {
      out.push({ id, job, what });
      send();
    }
  };
  function nextPost() {
    const says = [];
    let size = 0;
    while (out.length && says.length < 100) {
      const { id, job, what } = out[0],
        last = says.at(-1),
        n = Buffer.byteLength(JSON.stringify(what)) + 80;
      if (says.length && size + n > BODY) break;
      out.shift();
      size += n;
      if (what.text && last?.job === id && last.text) last.text += what.text;
      else says.push({ job: id, n: job.n++, ...what });
    }
    return says;
  }
  async function send() {
    if (sending) return;
    sending = true;
    while (out.length && !ended.signal.aborted) {
      const says = nextPost();
      for (let tries = 0; ; tries++) {
        try {
          const r = await post('say', { says });
          if (r.status === 401) {
            end('removed');
            break;
          }
          if (r.status === 429 || r.status >= 500) throw new Error(`Hetu answered ${r.status}`);
          for (const id of r.body.gone || []) drop(id);
          break;
        } catch {
          if (ended.signal.aborted) break;
          if (tries >= 7) {
            for (const s of says) drop(s.job);
            break;
          } // Hetu gave up on these long ago
          await wait(Math.min(back * 2 ** tries, 15_000), ended.signal);
        }
      }
      if (out.length && !out.some((s) => s.what.done || s.what.error)) await wait(gather, ended.signal);
    }
    sending = false;
  }
  function drop(id) {
    jobs.get(id)?.stop.abort();
    jobs.delete(id);
    for (let i = out.length - 1; i >= 0; i--) if (out[i].id === id) out.splice(i, 1);
  }

  // ---------- jobs ----------
  let turn = Promise.resolve(); // one at a time: two models side by side would crowd each other out of memory
  function take(d) {
    const engine = Object.hasOwn(engines, String(d.engine)) ? engines[d.engine] : null,
      job = String(d.job);
    if (jobs.has(job)) return;
    const stop = new AbortController(),
      full = jobs.size >= most.jobs;
    jobs.set(job, { n: 0, stop });
    if (full) {
      say(job, { error: `This computer has ${most.jobs} questions waiting already.`, offline: true });
      jobs.delete(job);
      return;
    }
    say(job, { took: true });
    turn = turn.then(async () => {
      if (stop.signal.aborted) return;
      const s = settings(),
        what = s.shared.find((x) => x.id === d.id)?.model || d.engine,
        at = Date.now();
      let size = 0,
        over = '';
      const enough = (why) => {
          over ||= why;
          stop.abort();
        },
        late = setTimeout(enough, most.ms, 'It took too long, so this computer stopped it.');
      try {
        if (!engine) throw new Trouble('That needs a newer Hetu client.', true);
        const r = await engine.run({
          id: String(d.id),
          request: d.request,
          settings: s,
          signal: stop.signal,
          say: (text) => {
            size += text.length;
            if (size > most.text) return enough('The answer got too long, so this computer stopped it.');
            if (!over) for (let i = 0; i < text.length; i += PIECE) say(job, { text: text.slice(i, i + PIECE) });
          },
        });
        if (over) throw new Trouble(over);
        say(job, { done: true, tokens: r.tokens, cut: r.cut });
        log(`Answered with ${what} in ${((Date.now() - at) / 1000).toFixed(1)} s.`);
      } catch (e) {
        if (over) {
          say(job, { error: over });
          log(over);
          return;
        }
        if (stop.signal.aborted) return;
        const known = e instanceof Trouble;
        say(job, {
          error: known ? e.message : 'Something went wrong in the Hetu client.',
          ...(e.offline ? { offline: true } : {}),
        });
        log(known ? e.message : `Something went wrong: ${e.stack || e}`);
      } finally {
        clearTimeout(late);
        jobs.delete(job);
      }
    });
  }

  // ---------- what's shared ----------
  let told = '';
  async function tellOffers(always = false) {
    const offers = (
        await Promise.all(
          Object.entries(engines).map(async ([engine, e]) =>
            (await e.offers(settings())).map((o) => ({ ...o, engine })),
          ),
        )
      ).flat(),
      text = JSON.stringify(offers);
    if (!always && text === told) return;
    const r = await post('offer', { offers, version });
    if (r.status === 401) end('removed');
    else if (r.ok) {
      if (told && told !== text) log(`Sharing ${offers.length === 1 ? '1 model' : `${offers.length} models`} now.`);
      told = text;
    }
  }
  let shared = JSON.stringify(settings().shared);
  const soon = setInterval(() => {
    try {
      const now = JSON.stringify(settings().shared);
      if (now !== shared) {
        shared = now;
        tellOffers().catch(() => {});
      }
    } catch (e) {
      log(e.message);
    }
  }, look);
  const minute = setInterval(() => tellOffers(true).catch(() => {}), every);

  // ---------- the call ----------
  let tries = 0;
  while (!ended.signal.aborted) {
    const line = linked();
    let heard = Date.now(),
      up = false;
    const watch = setInterval(
      () => {
        if (Date.now() - heard > quiet) line.abort();
      },
      Math.min(quiet / 4, 5000),
    ); // after sleep, or a network that went away
    try {
      const r = await fetch(`${hetu}/desk/client/jobs?run=${run}`, { headers, redirect: 'error', signal: line.signal });
      if (r.status === 401) {
        end('removed');
        break;
      }
      if (!r.ok) throw new Error(`Hetu answered ${r.status}`);
      const decoder = new TextDecoder();
      let rest = '';
      for await (const chunk of chunks(r, line.signal)) {
        heard = Date.now();
        const lines = (rest + decoder.decode(chunk, { stream: true })).split('\n');
        rest = lines.pop();
        if (rest.length > most.line) throw new Error('too long');
        for (const l of lines) {
          if (!l.startsWith('data: ')) continue;
          const d = JSON.parse(l.slice(6));
          if (d.type === 'hello') {
            up = true;
            tries = 0;
            log(
              `Connected to ${new URL(hetu).host} as ${d.name}.${d.latest && d.latest !== version ? ` Version ${d.latest} is out; this is ${version}. Get it in Hetu’s Settings.` : ''}`,
            );
            tellOffers(true).catch(() => {});
          } else if (d.type === 'job') take(d);
          else if (d.type === 'stop') drop(String(d.job));
          else if (d.type === 'removed' || d.type === 'replaced') end(d.type);
        }
      }
    } catch {
      /* tried again below */
    } finally {
      clearInterval(watch);
      line.free();
    }
    if (ended.signal.aborted) break;
    if (up) log('Lost the connection. Trying again.');
    else if (!tries) log('Can’t reach Hetu just now. Trying again until it answers.');
    await wait(Math.min(back * 2 ** tries++, 60_000) * (0.5 + Math.random() / 2), ended.signal);
  }
  clearInterval(soon);
  clearInterval(minute);
  for (const id of [...jobs.keys()]) drop(id);
  return why;
}
