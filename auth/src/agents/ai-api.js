import crypto from 'node:crypto';
import { blanksOf, changes } from '../../desk/cards/api-rules.js';
// An API call card in a chain (src/cards/api-calls.js): what came in fills its placeholders, and its request goes out, or waits there for a yes.

export function makeAiApi(ai) {
  const {
    Trouble,
    calls,
    trail,
    allowed,
    isOwner,
    now,
    away,
    q,
    chains,
    layoutOf,
    failed,
    keep,
    goOn,
    done,
    comingIn,
  } = ai;

  /** What fills each placeholder: { values: Map(name → text), parts }. What comes in by a cord goes before what's written in it. */
  async function filling(chain, layout, pane) {
    const values = new Map(),
      parts = [];
    for (const { name, otherwise } of blanksOf(pane)) {
      const port = pane.blanks?.find((b) => b.name === name)?.port,
        plugged = !!port && layout.cables.some((c) => c.to === pane.id && c.in === port),
        came = plugged ? await comingIn(chain, layout, pane.id, port) : [],
        text = came.map((p) => p.text.trim()).join('\n\n');
      if (!text && otherwise === undefined)
        throw new Trouble(
          plugged
            ? `Nothing has come in for “${name}” yet.`
            : `Fill in “${name}” on the card, or plug something into it.`,
        );
      values.set(name, text || otherwise);
      parts.push(...came.map((p) => ({ ...p, into: name })));
    }
    return { values, parts };
  }
  /** What the card asks: the whole request as it would go out, why each one is asked about (each), and the question's own number, so that a yes is only for what was shown. */
  function question(email, pane, as, { req, key }) {
    return {
      as,
      each: calls.eachTime(email, pane.id),
      until: calls.ends(pane),
      shows: {
        does: req.method,
        address: `https://${req.host}${req.path}`,
        to: req.host,
        sends: req.body ?? '',
        heads: pane.heads || [],
        key: key ? { name: key.name, ends: key.ends } : null,
        most: pane.most || 0,
      },
      n: crypto.randomBytes(6).toString('hex'),
    };
  }
  /** yes: what it was asked about, once it had its yes. */
  async function callOut(chain, pane, why, layout, signal, me, yes = null) {
    const { email } = chain,
      { id } = pane;
    let row = null,
      ask = null,
      got = null,
      problem = '';
    try {
      await null; // go() is still at work on this board
      if (!calls)
        throw new Trouble(
          away ? 'This needs the internet, so it doesn’t run here.' : 'API call cards aren’t set up here.',
        );
      const { values, parts } = yes ? { ...yes, values: new Map(yes.fills) } : await filling(chain, layout, pane),
        ready = calls.ready(email, id, values);
      if (ready.no) throw new Trouble(ready.no);
      const as =
        yes?.as ||
        (await calls.wiring(email, id).catch(() => {
          throw new Trouble('A note plugged in here can’t be read just now.');
        }));
      if (signal.aborted) throw new Trouble('Stopped.');
      if (!yes && !calls.allowed(email, id, as)) {
        ask = { at: now(), why, parts, text: '', fills: [...values], ...question(email, pane, as, ready) };
        return;
      }
      row = q.start.run(email, id, now(), why, '', JSON.stringify(parts)).lastInsertRowid;
      q.runBy.run(ready.req.host, row);
      got = await calls.ask(email, id, values, as);
      if (got.problem) throw new Trouble(got.problem);
      q.problem.run(got.missing.length ? missing(got.missing) : '', now(), email, id);
      if (signal.aborted) {
        problem = 'Stopped.';
        failed(email, id, changes(pane) ? 'Stopped, but this one had gone out already.' : 'Stopped.');
      }
    } catch (err) {
      const known = err instanceof Trouble;
      problem = signal.aborted ? 'Stopped.' : known ? err.message : 'Something went wrong here.';
      if (!known) console.error('api call card:', err);
      failed(email, id, row !== null && known ? err.message : problem);
    } finally {
      if (!ask)
        done(chain, id, {
          row,
          answer: got?.hands?.text.slice(0, 4000) || '',
          problem,
          // An outlet whose part wasn't there has nothing to set off with.
          ...(got?.hands ? { hands: got.hands, outlets: Object.keys(got.hands).filter((k) => got.hands[k]) } : {}),
        });
      else if (!chain.ended && chain.running.has(id)) {
        chain.running.delete(id);
        chain.held.set(id, ask);
        failed(email, id, '');
        keep(chain);
        goOn(email, chain.board);
      }
    }
  }
  const missing = (names) => `The answer had no ${names.map((n) => `“${n}”`).join(', ')}.`;

  /** Yes to the question with that number: it sends that request. once: only that one, and it asks again next time. */
  async function letCall(chain, card, h, n, once) {
    const { email } = chain,
      changed = { status: 409, error: 'Something changed since. Look again before you say yes.' };
    if (!calls || !isOwner(email) || !allowed(email))
      return { status: 403, error: 'API call cards are for whoever this Hetu belongs to.' };
    if (n !== h.n) return changed;
    let as;
    try {
      as = await calls.wiring(email, card);
    } catch {
      return { status: 503, error: 'A note plugged in here can’t be read just now. Try again.' };
    }
    if (chain.held.get(card) !== h) return { status: 404, error: 'That one was already answered, or stopped.' };
    if (n !== h.n) return changed;
    const layout = layoutOf(email, chain.board),
      pane = layout?.panes.find((p) => p.id === card),
      ready = as && pane ? calls.ready(email, card, new Map(h.fills)) : { no: 'Give it an address first.' };
    if (ready.no) return { status: 409, error: ready.no };
    if (as !== h.as || calls.eachTime(email, card) !== h.each) {
      Object.assign(h, question(email, pane, as, ready));
      keep(chain);
      return changed;
    }
    try {
      trail.act({
        do: 'answer',
        card,
        board: chain.board,
        about: ['api'],
        by: 'person',
        who: email,
        said: 'yes',
        site: ready.req.host,
        method: ready.req.method,
        asked: h.at,
        answered: now(),
      });
      if (!h.each && !once) calls.allow(email, card, as);
    } catch (err) {
      if (err.unwritten) return { status: 503, error: err.message };
      throw err;
    }
    const abort = new AbortController(),
      me = { why: h.why, run: crypto.randomUUID().slice(0, 8), partial: '', stop: () => abort.abort() };
    chain.held.delete(card);
    chain.running.set(card, me);
    keep(chain);
    callOut(chain, pane, h.why, layout, abort.signal, me, h);
    return { status: 200 };
  }

  // ---------- what the desk shows ----------
  const PARTS = 60;
  /** The single values in an answer, for choosing which get an outlet: [{ path, value }]. */
  function partsOf(is) {
    const found = [],
      next = [{ v: is, path: [] }];
    while (next.length && found.length < PARTS) {
      const { v, path } = next.shift();
      if (v === null || typeof v !== 'object') {
        if (path.length) found.push({ path, value: String(v ?? '').slice(0, 80) });
      } else if (path.length < 8)
        for (const [k, x] of Object.entries(v).slice(0, PARTS))
          next.push({ v: x, path: [...path, Array.isArray(v) ? Number(k) : k] });
    }
    return found;
  }
  /** What a card on a board says of itself besides what every step says (ai-state.js). */
  function apiState(e, p) {
    if (!isOwner(e) || !calls) return { answer: '', api: null };
    const r = calls.last(e, p);
    return {
      answer: r?.hands.text || '',
      answeredAt: r?.at || null,
      api: {
        ...calls.info(e, p),
        ...(r ? { hands: r.hands, parts: r.is === undefined ? null : partsOf(r.is), size: r.size, long: r.long } : {}),
      },
      asking: chains
        .filter((c) => c.email === e && c.held.has(p.id) && layoutOf(e, c.board)?.panes.some((x) => x.id === p.id))
        .map((c) => {
          const h = c.held.get(p.id);
          return { chain: c.id, at: h.at, text: '', n: h.n, each: h.each, until: h.until, ...h.shows, fills: h.fills };
        }),
    };
  }
  /** Every request that waits for a yes, for Settings: [{ board, card, chain, n, at, to, does }]. */
  const waiting = (email) => [
    ...(calls?.unasked(email) || []),
    ...chains.flatMap((c) =>
      c.email === String(email).toLowerCase()
        ? [...c.held]
            .filter(([, h]) => h.shows)
            .map(([card, h]) => ({
              board: c.board,
              card,
              at: h.at,
              to: h.shows.to,
              does: h.shows.does,
              key: !!h.shows.key,
              fills: h.fills,
            }))
        : [],
    ),
  ];
  return { callOut, letCall, apiState, waiting };
}
