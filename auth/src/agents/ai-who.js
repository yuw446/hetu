import fs from 'node:fs';
import { MINDS, deciderOf, listing, listed, refusal } from '../../desk/agents/minds.js';
import { PAINTERS, PAINTER, usualModel } from '../cards/painters.js';
import { standIn } from './lending.js';
import { lentMaker, lentPainters } from './ai-lent.js';
import { inBase64 } from './ai-takes.js';
import { WHO } from '../../desk/boards/layout.js';
import { MAX_JOIN, asksOne } from '../../desk/cords/patch.js';
// Who can answer a card or draw for it: the AIs, their keys and models, and the person's own computers.

export function makeAiWho(ai) {
  const {
    Trouble,
    keyFor,
    whyNot,
    hasKey,
    routers,
    outFetch,
    clients,
    loans,
    google,
    album,
    isOwner,
    model,
    fetchImpl,
    now,
    away,
    chains,
    who,
    boardsOf,
    notReady,
    free,
    turn,
  } = ai;
  // ---------- who answers ----------
  /** A key, or the reason in the card's own words when the trail couldn't take it down. */
  async function keyOf(get) {
    try {
      return await get();
    } catch (err) {
      if (err.unwritten) throw new Trouble(err.message);
      throw err;
    }
  }
  /** How a card asks its AI: over the internet from here, or Google through one of their computers when they chose that (google.js). may: what this one may ask there. */
  function googleFor(email, service, pane, may) {
    const out = service === 'gemini' && google?.out(email, pane.id || '', may);
    if (!out) return fetchImpl;
    const off = google.missing(email);
    if (off) throw new Trouble(off);
    return out;
  }
  /** The AI a card is set to, ready to ask: { name, company, model, format, base, key, out }, or for a model on their own computer { name, model, client }.
   *  Throws Trouble when it can't be asked. Looked up before every run, so a key taken away stops counting at once. */
  async function mindOf(email, pane, use = { card: pane.id }) {
    const no = notFor(email, pane, use);
    if (no) throw new Trouble(no);
    const id = pane.who || 'claude',
      known = Object.hasOwn(MINDS, id) ? MINDS[id] : null,
      only = pane.app === 'route' && pane.by === 'model';
    if (only && !deciderOf(id)) throw new Trouble('Choose a decision model for this card first.');
    if (known) {
      const want = { service: known.service },
        key = await keyOf(() => keyFor(email, known.service, use));
      if (!key && away) throw new Trouble(awayFor(known.name));
      if (!key)
        throw new Trouble(
          `Add ${known.company === 'Anthropic' || known.company === 'OpenAI' ? 'an' : 'a'} ${known.company} API key in Hetu’s settings first.`,
        );
      return {
        ...known,
        model: pane.model || usual(id),
        key,
        asks: { want, use, pane },
        out: googleFor(email, known.service, pane, ['write', 'models']),
        ...(only ? { ...deciderOf(id), ...(pane.model ? { model: pane.model } : {}), decides: true } : {}),
      };
    }
    if (id === 'client') {
      const m = clients?.list(email).find((x) => x.id === pane.model);
      if (!m) throw new Trouble('The model this card used isn’t on your computer any more. Choose another.');
      if (!m.on && (pane.app !== 'ai' || pane.hurry || !clients.waitsFor))
        throw notReady(email, pane, 'its model can’t answer');
      return {
        name: m.name,
        company: 'your computer',
        model: m.id,
        client: true,
        card: pane.id,
        blind: m.sees === false,
        plan: m.plan === true,
        away: m.away === true,
      };
    }
    const r = await keyOf(() => routers?.get(email, id, use)),
      asks = { want: { id }, use, pane };
    if (!r && away) throw new Trouble(awayFor('The router this card uses'));
    if (!r) throw new Trouble('The AI this card used isn’t in Settings any more. Choose another.');
    const model = pane.model || (only && deciderOf(id, r.base).model);
    if (!model) throw new Trouble(`Choose which of ${r.name}’s models answers first.`);
    if (only) return { ...r, asks, company: r.name, model, format: 'systemone', out: outFetch, decides: true };
    return { ...r, asks, company: r.name, model: pane.model, format: 'chat', out: outFetch };
  }
  /** Who makes a Picture card's pictures, ready to be asked. Throws Trouble when they can't be. pressed: this person pressed Make on this very card. */
  async function makerOf(email, pane, pressed = false) {
    const use = { card: pane.id },
      no = notFor(email, pane, use);
    const id = pane.who || PAINTER;
    if (id === 'lent') return lentMaker(loans, email, pane, pressed, free);
    if (id === 'client') {
      const m = clients?.list(email, 'picture').find((x) => x.id === pane.model);
      if (!m) throw new Trouble('What made this card’s pictures isn’t on your computer any more. Choose another.');
      if (!m.on && (pane.hurry || !clients.waitsFor)) throw notReady(email, pane, 'it can’t make a picture');
      return {
        name: m.name,
        model: m.id,
        client: true,
        card: pane.id,
        away: m.away === true,
        joins: m.joins || 1,
        boxes: m.boxes === true,
      };
    }
    if (no) throw new Trouble(no);
    if (!Object.hasOwn(PAINTERS, id)) throw new Trouble('Choose who makes the pictures first.');
    const p = PAINTERS[id],
      model = pane.model || usualModel(id);
    if (!Object.hasOwn(p.models, model))
      throw new Trouble('Hetu doesn’t know that model for pictures. Choose another.');
    const key = await keyOf(() => keyFor(email, p.service, use));
    if (!key)
      throw new Trouble(`Add ${p.company === 'OpenAI' ? 'an' : 'a'} ${p.company} API key in Hetu’s settings first.`);
    return {
      ...p,
      format: id,
      model,
      key,
      joins: MAX_JOIN,
      asks: { want: { service: p.service }, use, pane },
      out: googleFor(email, p.service, pane, ['picture']),
    };
  }
  /** Everyone who could make a picture, for the desk to offer. about: dollars for one, [usual, fine]. start: about what each picture that goes in adds. */
  function painters(email) {
    const mine = clients?.list(email, 'picture') || [];
    return [
      ...Object.entries(PAINTERS).map(([id, p]) => ({
        id,
        name: p.name,
        company: p.company,
        service: p.service,
        ready: !!hasKey(email, p.service),
        models: Object.entries(p.models).map(([m, x]) => ({
          id: m,
          name: x.name,
          about: x.about,
          start: x.start,
          joins: MAX_JOIN,
        })),
      })),
      // Only an owner can pair a computer, so nobody else is offered one.
      ...(isOwner(email)
        ? [
            {
              id: 'client',
              name: 'Your computer',
              company: 'your computer',
              ready: mine.some((m) => m.on),
              models: mine.map((m) => ({
                id: m.id,
                name: m.name,
                on: !!m.on,
                joins: m.joins || 1,
                ...(m.boxes === true ? { boxes: true } : {}),
              })),
            },
          ]
        : []),
      ...lentPainters(loans, email),
    ];
  }
  /** Why this card may not have the key it would ask with (keycards.js), or ''. A model on their own computer needs none. */
  function notFor(email, pane, use = { card: pane.id }, seen = undefined) {
    const id = pane.who || (pane.app === 'paint' ? PAINTER : 'claude'),
      service = (pane.app === 'paint' ? PAINTERS : MINDS)[id]?.service;
    return id === 'client' || id === 'lent' || away || (pane.app === 'route' && !asksOne(pane))
      ? ''
      : whyNot(who(email), service ? { service } : { id }, use, seen) || '';
  }
  /** Why one of minds() can't be asked now, in words for a card. None: it was taken away. */
  const cannot = (m) =>
    !m
      ? 'Its AI isn’t in Settings any more. Choose another.'
      : m.id === 'client'
        ? 'Your computer isn’t connected, so its model can’t answer.'
        : m.service === 'router'
          ? `${m.name} needs its key again. Add it in Hetu’s settings.`
          : `Add your ${m.company} API key in Hetu’s settings first.`;
  const awayFor = (name) => `${name} needs the internet. Choose a model on this computer to run this card here.`;
  const usual = (id) => (id === 'claude' ? model : MINDS[id].models[0]);
  /** Everyone who could answer a card, for the desk to offer: [{ id, name, company, service, ready, model, models }]. */
  function minds(email) {
    const mine = clients?.list(email) || [];
    return [
      ...Object.entries(MINDS).map(([id, m]) => ({
        id,
        name: m.name,
        company: m.company,
        service: m.service,
        ready: !!hasKey(email, m.service),
        ...(away ? { away } : {}),
        model: usual(id),
        models: [...new Set([usual(id), ...m.models])],
        decides: deciderOf(id)?.model ?? null,
      })),
      ...(routers?.list(email) || []).map((r) => ({
        id: r.id,
        name: r.name,
        company: r.name,
        service: 'router',
        ready: r.works,
        model: '',
        models: [],
        decides: deciderOf(r.id, r.base).model,
      })),
      ...(mine.length
        ? [
            {
              id: 'client',
              name: 'Your computer',
              company: 'your computer',
              ready: mine.some((m) => m.on),
              model: '',
              models: mine.map((m) => m.id),
              named: mine.map((m) => ({
                id: m.id,
                name: m.name,
                on: !!m.on,
                ...(m.away ? { away: true } : {}),
                ...(m.plan ? { plan: true } : {}),
              })),
            },
          ]
        : []),
    ];
  }
  /** Whether a loop that was allowed its runs goes round on this board now, or on one whose Chain card runs it. */
  function loopsOn(e, board) {
    const all = new Map(boardsOf(e).map((b) => [b.id, b])),
      seen = new Set(),
      next = chains.filter((c) => c.email === e && c.loops.size).map((c) => c.board);
    while (next.length) {
      const id = next.pop();
      if (seen.has(id)) continue;
      seen.add(id);
      for (const p of all.get(id)?.layout.panes || []) if (p.app === 'chain' && p.board) next.push(p.board);
    }
    return seen.has(board);
  }
  const lists = new Map(); // "email who" → { at, models }: an AI's models, for an hour
  /** The models an AI offers this person now, by asking it: free, and no words of theirs go along. */
  async function models(email, id) {
    const e = who(email),
      at = `${e} ${id}`,
      had = lists.get(at);
    if (!WHO.test(String(id))) return { status: 400, error: 'There’s no AI by that name.' };
    if (id === 'client') return { status: 200, models: (clients?.list(e) || []).map((m) => m.id) };
    if (had && had.at > now() - (had.error ? 60_000 : 3600_000))
      return had.error ? { status: 502, error: had.error } : { status: 200, models: had.models };
    let mind;
    try {
      mind = await mindOf(e, { who: id, model: '-' }, { models: true });
    } catch (err) {
      if (err instanceof Trouble) return { status: 409, error: err.message };
      throw err;
    }
    const keep = (what) => {
      if (lists.size > 200) lists.clear();
      lists.set(at, { at: now(), ...what });
    };
    // A list that couldn't be had is kept for a minute: asking takes the key each time.
    const none = (error) => {
      keep({ error });
      return { status: 502, error };
    };
    try {
      const { url, headers } = listing(mind),
        r = await mind.out(url, { method: 'GET', headers, signal: AbortSignal.timeout(15_000) });
      if (!r.ok) return none(refusal(mind, r.status, await r.json().catch(() => null)).text);
      const found = listed(mind.format, await r.json());
      keep({ models: found });
      return { status: 200, models: found };
    } catch (err) {
      console.error('models:', id, String(err.message || err));
      return none(`${mind.name} can’t say which models it has just now.`);
    }
  }
  /** A picture for a request: { image: its base64, or what stands in for it, file }. own: a file it is already, such as a style's. */
  function lent(email, image = '', kept = '', own = null) {
    if (own) return { image: standIn(own), file: own };
    if (!kept) return { image, file: null };
    const file = album.file(email, kept);
    if (!file) throw free('That picture isn’t kept any more.', false);
    return { image: standIn(file), file };
  }
  /** Ask a computer something with pictures in it. They go whole, so they're let go of as soon as the computer has them, and it gets longer to fetch them. by: loans.draw for a computer that's lent to this person. */
  async function toClient(email, model, seen, ask, how, name, signal, by = clients.ask) {
    const sent = seen.some((s) => s.file) ? await turn(ai.lends, how.signal, signal, name) : () => {};
    try {
      return await by(
        email,
        model,
        ask(...seen.map(({ image, file }) => (file ? fs.readFileSync(file.path, 'base64') : image))),
        // big: how much the pictures are, since a slow line takes a while with them.
        { ...how, big: seen.reduce((n, s) => n + inBase64(s.file?.size || 0), 0), onTook: sent },
      );
    } finally {
      sent();
    }
  }

  return { mindOf, makerOf, painters, notFor, cannot, usual, minds, loopsOn, models, lent, toClient };
}
