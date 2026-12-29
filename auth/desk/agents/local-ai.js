// Semantic cards on the open board, for someone who hasn't signed in: this page asks the AI itself, with a key of theirs that is
// kept in this browser and goes only to the company it's from. Hetu's server sees neither the key nor what's asked. It answers the
// requests that ai.js and keys.js make (/desk/api/ai, /desk/api/keys) the way the server does (src/agents/ai.js, src/people/keys.js),
// with less: Semantic cards, and a Button to start them. A chain runs while its page is open.
import { FORMATS, MINDS, SYSTEM, events, listed, listing, promptFor, refusal } from './minds.js';
import { SERVICES, FOR_ALL, KEYS } from '../custom/services.js';
import { nextInLine, passing, reaches, ready, setOff, sources, texts } from '../cords/patch.js';
import { blanksIn } from './blanks.js';
import { askKeeping, goesBy, outOf, pluggedBlocks } from './going-out.js';
import { askAgain, unfit, unfitSaid } from './given-outputs.js';
import { inShape } from './strict.js';
import { outputsOf } from '../cords/block-ports.js';
import { filledWith } from './field-rules.js';
import { calledIn, calledWith } from '../cards/dress.js';

// The keys' own entry, KEYS, isn't among the boards and notes, so a saved copy can't have one in it.
const RUNS = 'hetu-open:runs',
  PER_DAY = 100; // when an AI was asked: the visitor pays, so something has to end what runs away
const MAX_ASK = 4000,
  MAX_IN = 200_000,
  MAX_ANSWER = 400_000,
  MAX_TOKENS = 16_000,
  MAX_MS = 5 * 60_000,
  KEPT = 5,
  AT_ONCE = 3,
  QUEUE = 5,
  DAY = 864e5;
const RETRY = [3000, 20_000]; // as on the server, before asking an AI again when it's busy
const CARD = /^[a-z0-9][a-z0-9-]{0,39}$/,
  STILLS = { capture: 'Capture', media: 'An image or video' };
/** OpenRouter's place among the AIs, always the same, so its cards find it again after its key was replaced. */
const OPENROUTER = 'key-000000000001';
const ALL = {
  ...MINDS,
  [OPENROUTER]: {
    name: 'OpenRouter',
    company: 'OpenRouter',
    service: 'openrouter',
    format: 'chat',
    base: `https://${SERVICES.openrouter.host}${SERVICES.openrouter.base}`,
    models: [],
  },
};

class Trouble extends Error {}
const free = (text, again = false) => Object.assign(new Trouble(text), { again });

/** What was asked of the cards and answered, from a stored or opened copy, without what isn't that: { card: { ask, answer, … } }. */
export function cleanCards(all) {
  const words = (v, max) => String(v ?? '').slice(0, max),
    time = (v) => (Number(v) > 0 ? Number(v) : null),
    out = {};
  for (const [id, c] of Object.entries(all && typeof all === 'object' && !Array.isArray(all) ? all : {})) {
    if (!CARD.test(id) || !c || typeof c !== 'object') continue;
    const runs = (Array.isArray(c.runs) ? c.runs : [])
      .filter((r) => r && typeof r === 'object')
      .slice(0, KEPT)
      .map((r) => ({
        id: time(r.id) || 1,
        at: time(r.at) || 1,
        ended: time(r.ended) || 1,
        why: words(r.why, 10),
        ask: words(r.ask, MAX_ASK),
        answer: words(r.answer, MAX_ANSWER),
        by: words(r.by, 60),
        problem: words(r.problem, 500),
        tokens: Number(r.tokens) || 0,
        cameIn: (Array.isArray(r.cameIn) ? r.cameIn : []).slice(0, 40).map((x) => ({
          title: words(x?.title, 300),
          text: words(x?.text, MAX_IN),
          ...(x?.into ? { into: words(x.into, 60) } : {}),
          ...(x?.picture ? { picture: true } : {}),
        })),
      }));
    out[id] = {
      ask: words(c.ask, MAX_ASK),
      answer: words(c.answer, MAX_ANSWER),
      answeredAt: time(c.answeredAt),
      by: words(c.by, 60),
      problem: words(c.problem, 500),
      at: time(c.at) || 1,
      ...(c.fresh === true ? { fresh: true } : {}),
      ...(runs.length ? { runs } : {}),
    };
  }
  return out;
}

/** The keys: in this tab (sessionStorage), or in this browser (localStorage) for those they chose to have remembered. */
function keyRing(tab, browser, now) {
  const memory = {}; // for a browser that keeps nothing
  const read = (store) => {
    try {
      const all = JSON.parse(store().getItem(KEYS) || '{}');
      return all && typeof all === 'object' ? all : {};
    } catch {
      return {};
    }
  };
  const write = (store, all) => {
    try {
      if (Object.keys(all).length) store().setItem(KEYS, JSON.stringify(all));
      else store().removeItem(KEYS);
      return true;
    } catch {
      return false;
    }
  };
  const all = () => {
    const found = {};
    for (const [from, kept] of [
      [memory, 'tab'],
      [read(browser), 'browser'],
      [read(tab), 'tab'],
    ])
      for (const s of FOR_ALL) if (typeof from[s]?.key === 'string' && from[s].key) found[s] = { ...from[s], kept };
    return found;
  };
  function drop(service) {
    delete memory[service];
    // Written even when it can't be read, so a key never stays behind unseen.
    return [tab, browser]
      .map((store) => {
        const { [service]: gone, ...rest } = read(store);
        return !gone || write(store, rest);
      })
      .every(Boolean);
  }
  return {
    all,
    drop,
    /** Answers where it was kept: 'browser' or 'tab'. */
    put(service, key, remember) {
      drop(service);
      const store = remember ? browser : tab,
        row = { key, at: now() };
      if (write(store, { ...read(store), [service]: row })) return remember ? 'browser' : 'tab';
      memory[service] = row;
      return 'tab';
    },
  };
}

/** The bytes of an answer as they come. Safari can't loop over a body itself. */
async function* chunks(body) {
  const reader = body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  } finally {
    reader.cancel().catch(() => {});
  }
}

/**
 * keep: { read(), write(doc) }, the boards and notes (local.js); doc.cards holds what the Semantic cards ask and answered.
 * full: what to say when there's no room. tab, browser: () => where keys go. send: fetch(). Tests give their own.
 */
export function makeLocalAi({
  keep,
  full,
  tab = () => sessionStorage,
  browser = () => localStorage,
  send = (...a) => fetch(...a),
  now = Date.now,
  pause = (ms) => new Promise((r) => setTimeout(r, ms)),
}) {
  const ring = keyRing(tab, browser, now),
    chains = [],
    arriving = new Map(),
    lists = new Map(),
    unsaved = new Map();
  let lastId = 0,
    spent = []; // spent: for a browser that keeps nothing

  /** When an AI was asked in the last 24 hours, by any tab. */
  function lately() {
    let kept = [];
    try {
      kept = JSON.parse(browser().getItem(RUNS) || '[]');
    } catch {}
    return [...new Set([...(Array.isArray(kept) ? kept : []), ...spent])].filter(
      (t) => t > now() - DAY && t <= now() + 60_000,
    );
  }
  function note(times) {
    spent = times;
    try {
      browser().setItem(RUNS, JSON.stringify(times));
    } catch {}
  }
  /** Count one more. Answers how to take it back, for a run that turned out to cost nothing. */
  function count() {
    const times = lately();
    let at = now();
    while (times.includes(at)) at++;
    if (times.length >= PER_DAY)
      throw new Trouble(
        `${PER_DAY} runs in a day is the most here, so that nothing runs up your bill. Try again later.`,
      );
    note([...times, at]);
    return () => {
      spent = spent.filter((t) => t !== at);
      note(lately().filter((t) => t !== at));
    };
  }

  /** Every request to an AI goes out here: to the address its key is for and nowhere else, without cookies or where it's from. */
  function out(service, url, { headers = {}, ...more }) {
    if (new URL(url).host !== SERVICES[service].host) throw new Error('not where this key goes');
    return send(url, {
      ...more,
      headers: {
        ...headers,
        ...(service === 'anthropic' ? { 'anthropic-dangerous-direct-browser-access': 'true' } : {}),
      },
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      cache: 'no-store',
    });
  }

  // ---------- keys ----------
  const idOf = (service) => `key-${service}`;
  const show = ([service, k]) => {
    const { name, host, base = '', how, field } = SERVICES[service];
    return {
      id: idOf(service),
      service,
      name,
      host,
      base,
      how,
      field,
      ends: k.key.length >= 20 ? k.key.slice(-4) : '',
      addedAt: k.at,
      usedAt: null,
      works: true,
      cards: [],
      kept: k.kept,
    };
  };
  async function addKey({ service, key: typed, remember }) {
    const key = typeof typed === 'string' ? typed.trim() : '';
    if (!FOR_ALL.includes(service)) return { status: 400, error: 'Choose a service.' };
    if (!key) return { status: 400, error: 'Paste the key.' };
    if (key.length < 8 || key.length > 4096 || !/^[\x21-\x7e]+$/.test(key))
      return { status: 400, error: 'That doesn’t look like an API key.' };
    const s = SERVICES[service],
      headers = {
        ...s.check.headers,
        ...(s.how === 'bearer' ? { authorization: `Bearer ${key}` } : { [s.field]: key }),
      };
    const r = await out(service, `https://${s.host}${s.check.path}`, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
    if (
      r &&
      ([401, 403].includes(r.status) || (r.status === 400 && /API_KEY_INVALID/.test(await r.text().catch(() => ''))))
    )
      return { status: 400, error: `${s.name} didn’t accept that key. Check that you copied all of it.` };
    return {
      status: 200,
      id: idOf(service),
      checked: r?.status === 200,
      kept: ring.put(service, key, remember === true),
    };
  }
  function removeKey(id) {
    const service = FOR_ALL.find((s) => idOf(s) === id);
    if (!service || !ring.all()[service]) return { status: 404, error: 'That key is already gone.' };
    lists.clear();
    return ring.drop(service)
      ? { status: 200 }
      : { status: 500, error: 'This browser didn’t let go of the key. Clear this site’s data to remove it.' };
  }

  // ---------- who answers ----------
  function mindOf(pane) {
    const known = Object.hasOwn(ALL, pane.who || 'claude') ? ALL[pane.who || 'claude'] : null;
    if (!known) throw new Trouble('The AI this card used isn’t in Settings any more. Choose another.');
    const key = ring.all()[known.service]?.key,
      model = pane.model || known.models[0];
    if (!key)
      throw new Trouble(`Add ${/^[AO]/.test(known.company) ? 'an' : 'a'} ${known.company} API key in Settings first.`);
    if (!model) throw new Trouble(`Choose which of ${known.name}’s models answers first.`);
    return { ...known, key, model };
  }
  const minds = (keys = ring.all()) =>
    Object.entries(ALL).map(([id, m]) => ({
      id,
      name: m.name,
      company: m.company,
      service: m.service,
      ready: !!keys[m.service],
      model: m.models[0] || '',
      models: m.models,
    }));
  async function models(id) {
    if (lists.has(id)) return { status: 200, models: lists.get(id) };
    try {
      const mind = mindOf({ who: id, model: '-' }),
        { url, headers } = listing(mind),
        r = await out(mind.service, url, { method: 'GET', headers, signal: AbortSignal.timeout(15_000) });
      if (!r.ok) return { status: 502, error: refusal(mind, r.status, await r.json().catch(() => null)).text };
      lists.set(id, listed(mind.format, await r.json()));
      return { status: 200, models: lists.get(id) };
    } catch (err) {
      return err instanceof Trouble
        ? { status: 409, error: err.message }
        : { status: 502, error: `${ALL[id]?.name || 'It'} can’t say which models it has just now.` };
    }
  }
  /** Send one request to an AI and answer what came back, or throw Trouble. */
  async function post(mind, ask, limited, late, signal, image) {
    const { name } = mind;
    let r;
    try {
      r = await out(mind.service, ask.url, {
        method: 'POST',
        signal: limited,
        headers: { 'content-type': 'application/json', ...ask.headers },
        body: JSON.stringify(ask.body),
      });
    } catch (err) {
      if (signal.aborted) throw err;
      throw free(late.aborted ? `${name} took too long.` : `${name} can’t be reached just now.`, !late.aborted);
    }
    if (!r.ok) {
      const no = refusal(mind, r.status, await r.json().catch(() => null), image);
      throw Object.assign(free(no.text, no.again), { status: r.status });
    }
    return r;
  }
  /** One call to an AI: { answer, cut, tokens }, or Trouble. outputs: what the answer has to have in it (given-outputs.js). */
  async function write(mind, { prompt, image, outputs = [] }, signal, onText) {
    const { name } = mind,
      late = AbortSignal.timeout(MAX_MS),
      limited = AbortSignal.any([late, signal]);
    const send = (words, h = null) => {
      const ask = FORMATS[mind.format].ask({
        ...{ ...mind, system: SYSTEM, prompt: words, image, effort: 'medium', most: MAX_TOKENS },
      });
      return post(mind, h ? h.request(mind.format, ask) : ask, limited, late, signal, image);
    };
    const { r, how } = outputs.length
      ? await inShape(mind, outputs, (h) => send(h.prompt(prompt), h))
      : { r: await send(prompt), how: null };
    const read = FORMATS[mind.format].read(mind.model);
    let shown = '';
    let answer = '',
      stopped = '';
    try {
      for await (const ev of events(chunks(r.body))) {
        const text = read.note(ev);
        if (text) {
          answer += text;
          if (answer.length > MAX_ANSWER) throw new Trouble(`${name} wrote more than a card can hold.`);
          shown += how ? how.hear(text) : text;
          if (shown) onText(shown);
        }
        stopped = read.stopped();
        if (ev.type === 'error' || ev.type === 'response.failed' || ev.error) {
          stopped = '';
          break;
        }
      }
    } catch (err) {
      if (signal.aborted || err instanceof Trouble) throw err;
      throw new Trouble(late.aborted ? `${name} took too long.` : `${name} stopped partway. Try again.`);
    }
    if (stopped === 'refused') throw new Trouble(`${name} declined this one.`);
    if (!stopped) throw new Trouble(`${name} stopped partway. Try again.`);
    if (how?.strict) answer = how.whole();
    if (!answer.trim())
      throw new Trouble(
        stopped === 'cut'
          ? `${name} used up its length limit before writing anything.`
          : `${name} had nothing to write.`,
      );
    return { answer, cut: stopped === 'cut', tokens: read.uses().reduce((n, u) => n + u.in + u.out, 0) };
  }
  async function patiently(mind, what, signal, onText) {
    for (const ms of RETRY) {
      try {
        return await write(mind, what, signal, onText);
      } catch (err) {
        if (!err.again || signal.aborted) throw err;
      }
      await Promise.race([pause(ms), new Promise((r) => signal.addEventListener('abort', r, { once: true }))]);
      signal.throwIfAborted();
    }
    return write(mind, what, signal, onText);
  }

  // ---------- pictures: held in this page until their run ----------
  function picture(id, piece, of, blob) {
    for (const [k, p] of arriving) if (p.at < now() - 3 * 60_000) arriving.delete(k);
    if (!(of >= 1 && of <= 60 && piece >= 0 && piece < of)) return { status: 400, error: 'That isn’t a picture.' };
    const p = arriving.get(id) || { of, pieces: [], at: now() };
    p.pieces[piece] = blob;
    arriving.set(id, p);
    return { status: 200 };
  }
  async function base64(id) {
    const p = arriving.get(id);
    if (!p || p.pieces.filter(Boolean).length !== p.of) return '';
    const bytes = new Uint8Array(await new Blob(p.pieces).arrayBuffer());
    let s = '';
    for (let i = 0; i < bytes.length; i += 32_768) s += String.fromCharCode(...bytes.subarray(i, i + 32_768));
    return btoa(s);
  }

  // ---------- chains, as in src/agents/ai.js ----------
  const layoutOf = (id, doc = keep.read()) => doc.boards.find((b) => b.id === id)?.layout || null;
  const cardOf = (id, doc = keep.read()) => ({ ...doc.cards[id], ...unsaved.get(id) });
  /** Change what's kept of a card. What doesn't fit any more is shown until the page closes, and says so. */
  function change(id, more) {
    const doc = keep.read(),
      had = { ask: '', answer: '', answeredAt: null, by: '', problem: '', ...doc.cards[id], ...unsaved.get(id) },
      next = { ...had, ...more, at: now() };
    const on = new Set(doc.boards.flatMap((b) => b.layout.panes.map((p) => p.id)));
    // Cards that are on no board are forgotten after a day: a new one's board may not be saved yet, and a deleted one may come back.
    const cards = Object.fromEntries(Object.entries(doc.cards).filter(([k, c]) => on.has(k) || c.at > now() - DAY));
    if (keep.write({ ...doc, cards: { ...cards, [id]: next } })) {
      unsaved.delete(id);
      return true;
    }
    const { runs, ...small } = next; // its past runs go first
    if (keep.write({ ...doc, cards: { ...cards, [id]: small } })) {
      unsaved.delete(id);
      return true;
    }
    unsaved.set(id, { ...next, problem: full });
    return false;
  }
  const queued = (c) => !c.anew && chains.some((o) => o.id < c.id && o.board === c.board && o.from === c.from);
  const drop = (c) => {
    const i = chains.indexOf(c);
    if (i >= 0) chains.splice(i, 1);
  };
  function end(c) {
    c.waiting.clear();
    c.ended = true;
    for (const r of [...c.running.values()]) r.stop();
    drop(c);
  }
  /** The Semantic cards among those next in line: the open board has no other steps. */
  const steps = (layout, ids) => ids.filter((id) => layout.panes.some((p) => p.id === id && p.app === 'ai'));

  function go(board) {
    const layout = layoutOf(board),
      here = chains.filter((c) => c.board === board);
    for (const c of here) {
      for (const id of c.waiting.keys()) if (!layout?.panes.some((p) => p.id === id)) c.waiting.delete(id);
      if (!c.running.size && !c.waiting.size) {
        drop(c);
        continue;
      }
      if (queued(c)) continue;
      for (const id of ready(layout, new Set(c.waiting.keys()), new Set(c.running.keys()))) {
        if (chains.reduce((n, o) => n + o.running.size, 0) >= AT_ONCE) return;
        if (here.some((o) => o.running.has(id))) continue;
        const why = c.waiting.get(id);
        c.waiting.delete(id);
        one(c, id, why, layout);
      }
    }
  }
  /** What came in at an inlet: [{ title, text }], left to right. */
  function comingIn(chain, layout, id, inlet = 'text') {
    const doc = keep.read(),
      note = (p) => (p.app === 'note' ? doc.notes.find((n) => n.id === p.piece && !n.binned) : null);
    const own = (p, outlet) => {
      if (p.app !== 'ai') return note(p)?.body ?? '';
      const mine = chain.given[p.id];
      if (mine !== undefined)
        return (chain.out[p.id] === 'failed') === (outlet === 'failed') ? outOf(mine, outlet, p) : '';
      return outlet === 'failed' ? '' : outOf(cardOf(p.id, doc).answer || '', outlet, p);
    };
    const parts = texts(layout, own)(id, inlet)
      .map((x) => {
        const p = layout.panes.find((y) => y.id === x.id);
        return { title: calledWith(p, note(p)?.title || p.title) || 'A card', text: x.text || '' };
      })
      .filter((x) => x.text.trim());
    if (parts.reduce((n, x) => n + x.text.length, 0) > MAX_IN)
      throw new Trouble('That’s too much text at once. Plug in less.');
    return parts;
  }
  /** The typed prompt with its placeholders filled: { ask, fills }, as on the server (src/agents/fill-in.js). */
  function fillIn(chain, layout, pane, typed) {
    const again = chain.over?.card === pane.id ? chain.over.parts.filter((p) => p.into) : [],
      fills = [],
      texts = new Map(),
      portOf = (name) => pane.blanks?.find((b) => b.name === name)?.port;
    for (const { name } of blanksIn(typed)) {
      if (texts.has(name)) continue;
      const before = again.filter((p) => p.into === name),
        port = portOf(name),
        came = before.length ? before : port ? comingIn(chain, layout, pane.id, port) : [],
        text = came
          .map((p) => p.text.trim())
          .filter(Boolean)
          .join('\n\n');
      texts.set(name, text);
      if (text) fills.push(...came.map((p) => ({ ...p, into: name })));
    }
    const { ask, lacks } = filledWith(typed, pane, (name) => texts.get(name));
    if (lacks !== null) {
      const port = portOf(lacks);
      throw new Trouble(
        port && layout.cables.some((c) => c.to === pane.id && c.in === port)
          ? `Nothing has come in for “${lacks}” yet.`
          : `Plug something into “${lacks}”, or write what to use instead, like {{${lacks}: something}}.`,
      );
    }
    return { ask, fills };
  }
  async function one(chain, id, why, layout) {
    const abort = new AbortController(),
      me = { run: `r${++lastId}`, partial: '', stop: () => abort.abort() },
      pane = layout.panes.find((p) => p.id === id),
      at = now();
    chain.running.set(id, me);
    chain.ran.add(id);
    let run = null,
      answer = '',
      problem = '',
      back = null;
    try {
      await null; // go() is still at work on this board
      const c = cardOf(id);
      if (c.fresh) change(id, { fresh: undefined });
      if (pane.pinned && c.answer) {
        answer = c.answer;
        return;
      }
      const typed = (c.ask || '').trim(),
        whole = comingIn(chain, layout, id, 'prompt')
          .map((p) => p.text.trim())
          .join('\n\n');
      const { ask, fills } = whole || !typed ? { ask: whole, fills: [] } : fillIn(chain, layout, pane, typed);
      if (!ask) throw new Trouble('Write what it should do first.');
      const parts =
          chain.over?.card === id ? chain.over.parts.filter((p) => !p.picture && !p.into) : comingIn(chain, layout, id),
        mind = mindOf(pane),
        from = sources(layout, id, 'image')[0];
      const image = from ? await chain.pics.get(id) : '';
      if (from && !image) throw new Trouble('There was no picture to look at. Is the video on?');
      if (from) parts.unshift({ title: STILLS[from.app] || 'A card', text: '', picture: true });
      back = count();
      run = { ask, cameIn: [...parts, ...fills], by: mind.name };
      const prompt = promptFor(askKeeping(ask, pluggedBlocks(layout, pane)), parts),
        outputs = outputsOf(pane);
      const go = async (words) => {
        const r = await patiently(mind, { prompt: words, image, outputs }, abort.signal, (text) => {
          me.partial = text;
        });
        answer = r.answer;
        run.tokens = (run.tokens || 0) + r.tokens;
        return r;
      };
      // What doesn't have its outputs is asked for once more, and then nothing of it goes on (src/agents/ai-outputs.js).
      let got = await go(prompt),
        wrong = unfit(answer, outputs);
      if (wrong.length && !got.cut) {
        back = count();
        me.partial = '';
        me.run = `r${++lastId}`;
        got = await go(askAgain(prompt, answer, wrong));
        wrong = unfit(answer, outputs);
      }
      if (wrong.length) throw new Trouble(`${unfitSaid(wrong)}. Nothing went on.`);
      change(id, {
        answer,
        answeredAt: now(),
        by: mind.name,
        problem: got.cut ? 'The answer reached the length limit and was cut off.' : '',
      });
    } catch (err) {
      if (err.again !== undefined) back?.();
      problem = abort.signal.aborted ? 'Stopped.' : err instanceof Trouble ? err.message : 'Something went wrong here.';
      if (!abort.signal.aborted && !(err instanceof Trouble)) console.error('semantic card:', err);
      change(id, { problem });
    } finally {
      if (run)
        change(id, {
          runs: [
            {
              id: Math.max(at, (cardOf(id).runs?.[0]?.id || 0) + 1),
              at,
              ended: now(),
              why,
              answer,
              problem,
              tokens: 0,
              ...run,
            },
            ...(cardOf(id).runs || []),
          ].slice(0, KEPT),
        });
      done(chain, id, pane, answer, problem);
    }
  }
  function done(chain, id, pane, answer, problem) {
    chain.running.delete(id);
    const layout = layoutOf(chain.board),
      failing = problem && problem !== 'Stopped.';
    if (problem) behind(chain, layout, id);
    if ((!problem || failing) && !chain.ended && layout) {
      chain.given[id] = failing ? `**${calledIn(pane) || 'A card'}** didn’t finish: ${problem}` : answer;
      chain.out[id] = failing ? 'failed' : 'text';
      const by = failing
        ? 'failed'
        : goesBy(
            layout.panes.find((p) => p.id === id),
            answer,
          );
      for (const next of steps(layout, nextInLine(layout, id, by)))
        if (!chain.ran.has(next)) chain.waiting.set(next, 'chain'); // once each, so a circle in a stored board ends
    }
    for (const board of new Set([chain.board, ...chains.map((c) => c.board)])) go(board);
  }
  /** Those waiting for a card that didn't finish have nothing new to work from. */
  function behind(chain, layout, id) {
    for (const other of chain.waiting.keys())
      if (layout && reaches(passing(layout), id, other)) {
        chain.waiting.delete(other);
        change(other, { problem: 'Didn’t run: a card before it didn’t finish.' });
      }
  }
  function start({ board, from, again = null, outlet = null, pictures, busy: asked }) {
    const layout = layoutOf(board),
      pane = layout?.panes.find((p) => p.id === from),
      sent = Object.entries(pictures && typeof pictures === 'object' ? pictures : {});
    // Read now: they're let go of as soon as it has started.
    const pics = new Map(sent.map(([card, id]) => [card, base64(String(id))]));
    for (const [, id] of sent) arriving.delete(String(id));
    if (!pane) return { status: 404, error: 'That card isn’t on this board any more.' };
    const own = pane.app === 'ai',
      past = again === null ? null : cardOf(from).runs?.find((r) => r.id === Number(again));
    if (again !== null && (!own || !past)) return { status: 404, error: 'That run isn’t kept any more.' };
    const first = own ? [from] : steps(layout, setOff(layout, from, outlet)),
      same = chains.filter((c) => c.board === board && c.from === from),
      busy =
        own || pane.app === 'midi'
          ? 'skip'
          : (pane.app === 'made' && ['queue', 'skip', 'replace', 'beside'].includes(asked) && asked) ||
            pane.busy ||
            'queue';
    if (!first.length) return { status: 400, error: 'Plug it into a Semantic card first.' };
    // Pressed again once its own part is done, it goes again while the cards after it are still at work, as on the server.
    const anew = own && same.length > 0 && same.every((c) => !c.running.has(from) && !c.waiting.has(from));
    if (same.length && busy === 'skip' && !anew) return { status: 200, skipped: true };
    if (busy === 'replace') same.forEach(end);
    else if (same.length >= QUEUE)
      return { status: 429, error: `${QUEUE} runs are waiting already, so this one was left out.` };
    chains.push({
      id: ++lastId,
      board,
      from,
      anew,
      given: {},
      out: {},
      pics,
      over: past ? { card: from, parts: past.cameIn } : null,
      waiting: new Map(first.map((id) => [id, own ? 'you' : 'card'])),
      running: new Map(),
      ran: new Set(),
    });
    go(board);
    return { status: 200 };
  }
  function stop({ board, card, all, cards = null }) {
    const layout = layoutOf(board);
    if (all) {
      const now = (c) => [...c.running.keys(), ...c.waiting.keys()],
        hit = new Set(),
        along = layout ? passing(layout) : [];
      const those = chains.filter(
        (c) =>
          c.board === board &&
          (!cards ||
            cards.includes(c.from) ||
            [...now(c), ...Object.keys(c.out)].some((id) => cards.includes(id)) ||
            now(c).some((id) => cards.some((x) => reaches(along, id, x)))),
      );
      for (const c of those) for (const id of now(c)) hit.add(id);
      for (const c of those.reverse()) end(c);
      go(board);
      return { status: 200, stopped: hit.size };
    }
    for (const c of chains.filter((x) => x.board === board)) {
      if (queued(c)) {
        if ([...c.waiting.keys()].some((id) => id === card || (layout && reaches(passing(layout), id, card)))) end(c);
        continue;
      }
      c.waiting.delete(card);
      c.running.get(card)?.stop();
      behind(c, layout, card);
    }
    go(board);
    return { status: 200 };
  }
  function state(board) {
    const doc = keep.read(),
      layout = layoutOf(board, doc),
      mine = chains.filter((c) => c.board === board),
      line = {},
      behind = {};
    if (!layout) return { status: 404, error: 'There’s no board by that id.' };
    for (const c of mine)
      if (queued(c)) {
        line[c.from] = (line[c.from] || 0) + 1;
        for (const id of c.waiting.keys()) behind[id] ??= mine.filter((o) => o.id < c.id && o.from === c.from).length;
      }
    return {
      status: 200,
      went: {},
      queued: line,
      behind,
      asking: {},
      minds: minds(),
      cards: layout.panes
        .filter((p) => p.app === 'ai')
        .map(({ id }) => {
          const { ask = '', answer = '', answeredAt = null, by = '', problem = '', fresh } = cardOf(id, doc),
            on = mine.map((c) => c.running.get(id)).find(Boolean);
          return {
            card: id,
            ask,
            answer,
            answeredAt,
            by,
            problem,
            ...(fresh ? { fresh } : {}),
            state: on ? 'running' : mine.some((c) => c.waiting.has(id) && !queued(c)) ? 'waiting' : 'idle',
            ...(on ? { partial: on.partial, run: on.run } : {}),
          };
        }),
    };
  }

  /** Answers one request, as { status, … }, or null when it isn't one of these. */
  return async function ai(url, method, body) {
    const p = url.pathname,
      q = url.searchParams,
      b = () => (typeof body === 'string' ? JSON.parse(body) : {});
    if (p === '/desk/api/keys')
      return method === 'GET'
        ? { status: 200, keys: Object.entries(ring.all()).map(show) }
        : method === 'POST'
          ? addKey(b())
          : null;
    if (p.startsWith('/desk/api/keys/'))
      return method === 'DELETE' ? removeKey(p.slice('/desk/api/keys/'.length)) : null;
    if (p === '/desk/api/ai' && method === 'GET') return state(q.get('board'));
    if (p === '/desk/api/ai/models' && method === 'GET') return models(q.get('who') || 'claude');
    if (p === '/desk/api/ai/run' && method === 'POST') return start(b());
    if (p === '/desk/api/ai/stop' && method === 'POST') return stop(b());
    const still = /^\/desk\/api\/ai\/pictures\/([a-z0-9]{16,40})$/.exec(p);
    if (still && method === 'PUT') return picture(still[1], Number(q.get('piece')), Number(q.get('of')), body);
    const card = /^\/desk\/api\/ai\/cards\/([a-z0-9][a-z0-9-]{0,39})(?:\/(history|answer))?$/.exec(p);
    if (!card) return null;
    if (card[2] === 'history' && method === 'GET') return { status: 200, runs: cardOf(card[1]).runs || [] };
    if (card[2] === 'answer' && method === 'PUT') {
      const r = cardOf(card[1]).runs?.find((x) => x.id === Number(b().run));
      if (!r?.answer) return { status: 404, error: 'That run isn’t kept any more.' };
      return change(card[1], { answer: r.answer, answeredAt: r.ended, by: r.by, problem: '' })
        ? { status: 200 }
        : { status: 507, error: full };
    }
    if (!card[2] && method === 'PUT') {
      const { ask } = b();
      if (typeof ask !== 'string' || ask.length > MAX_ASK)
        return { status: 400, error: `Keep it under ${MAX_ASK} characters.` };
      return change(card[1], { ask }) ? { status: 200 } : { status: 507, error: full };
    }
    return null;
  };
}
