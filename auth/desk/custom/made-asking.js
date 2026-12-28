import { ownId } from '../boards/nest.js';
import { setOff } from '../cords/patch.js';
// What a custom card asks the desk for: pictures, a site, and setting off what comes after it.

const SOON = 'It went off too soon after the last time: Semantic cards start once every 2 seconds.';
const MAX_ASKS = 8; // requests of one card under way or waiting
const MOST_FILE = 50 * 1024 * 1024; // bytes of a file it's given
const MAX_WAITING = 500; // pictures a card may have waiting to be shown, kept or let go

export function makeAsking(kit) {
  const {
    call,
    owner,
    layout,
    start,
    freeze,
    settled,
    used,
    sent,
    probe,
    away,
    sitesCall,
    loadSites,
    keysCall,
    loadKeys,
    fire,
    outgrown,
    p,
    said,
    v,
    leave,
    fileOf,
  } = kit;
  const answer = (port, n, reply) => port.postMessage({ reply: { n, ...reply } });
  /** A card asks for a picture, or to hold on to some or let them go: a few at a time, and the rest wait their turn. */
  async function pictures(a, port = v.port, reply = (x) => answer(port, Number(a.n), x)) {
    if (v.trial && a.what !== 'get') return reply({ error: 'A card can keep pictures once its code is saved.' });
    if (v.looks >= MAX_ASKS && v.queue.length >= MAX_WAITING)
      return reply({ error: `${MAX_WAITING} pictures are waiting already. Wait for those first.` });
    if (v.looks >= MAX_ASKS)
      await new Promise((go) => {
        v.queue.push(go);
      });
    else v.looks++;
    try {
      reply(await picture(a));
    } catch {
      reply({ error: 'You seem to be offline.' });
    } finally {
      if (v.queue.length) v.queue.shift()();
      else v.looks--;
    }
  }
  /** A file it asks for by its id: only one whose File card is plugged into it now, and only as long as it is. */
  v.file = async (a) => {
    const n = Number(a?.n),
      from = away(p.id)
        ? []
        : [
            ...layout()
              .cables.filter((c) => c.to === p.id && c.out === 'file')
              .map((c) => c.from),
            ...layout()
              .panes.filter((x) => x.id === p.id && x.opened)
              .map((x) => x.id), // the file it's open with (cards/opening.js)
          ],
      f = from.map((id) => fileOf(id)).find((x) => x && x.id === a.id);
    if (!f) return answer(v.port, n, { error: 'That file isn’t plugged in.' });
    if (v.fetching) return answer(v.port, n, { error: 'One file at a time: wait for the one before.' });
    if (f.text !== undefined) return answer(v.port, n, { value: new File([f.text], f.name, { type: f.type }) }); // written in a note
    v.fetching = true;
    const to = v.port;
    let reply;
    try {
      const r = await fetch(f.url),
        long = Number(r.headers.get('content-length')),
        big = { error: `A card gets files up to ${MOST_FILE / 1024 / 1024} MB.` };
      if (!r.ok) reply = { error: 'That file can’t be reached just now.' };
      else if (long > MOST_FILE) {
        r.body?.cancel();
        reply = big;
      } else {
        const blob = await r.blob();
        reply = blob.size > MOST_FILE ? big : { value: new File([blob], f.name, { type: f.type }) };
      }
    } catch {
      reply = { error: 'You seem to be offline.' };
    } finally {
      v.fetching = false;
    }
    if (v.port === to && to) answer(to, n, reply);
  };
  /** The same for a look at it with older data (v.alongside): only to see one, never to keep or let go. */
  v.picturesFor = (a, reply) =>
    a.what === 'get' ? pictures(a, null, reply) : reply({ error: 'This card is only looked at.' });
  /** It gets only those a Picture card plugged into it made, and those it holds. */
  async function picture({ what, ids }) {
    const all = (Array.isArray(ids) ? ids : []).filter((id) => /^[0-9a-f]{32}$/.test(id)).slice(0, 500),
      gone = { error: 'That picture isn’t kept any more.' };
    if (!v.held) await v.look();
    if (what === 'drop') {
      const r = await call(at, 'PUT', { drop: all });
      if (r.ok) v.held = new Set(r.kept);
      return r.ok ? { value: true } : { error: r.error };
    }
    if (!all.length || !(v.shown.has(all[0]) || v.held?.has(all[0]))) return gone;
    if (what === 'keep') {
      await settled(); // the server holds pictures only for a card it knows
      const r = await call(at, 'PUT', { keep: all[0] });
      if (r.ok) v.held = new Set(r.kept);
      return r.ok || r.status === 409 ? { value: r.ok } : { error: r.error };
    }
    const r = await fetch(`/desk/api/ai/drawn/${all[0]}`);
    return r.ok ? { value: await r.blob() } : gone;
  }
  const at = `/cards/${ownId(p.id)}/pictures`;
  /** What the Picture cards plugged in made lately, and what this card holds. */
  v.look = async (from = []) => {
    const r = await call(`${at}${from.length ? `?from=${from.map(ownId).join(',')}` : ''}`);
    if (r.ok) {
      v.held = new Set(r.kept);
      for (const x of r.last) v.shown.add(x.id);
    }
    return r;
  };
  function ask(a) {
    const port = v.port,
      n = Number(a.n),
      no = (error) => answer(port, n, { error });
    if (v.trial) return no('A card can use an API key once its code is saved.');
    let u;
    try {
      u = new URL(String(a.url));
    } catch {
      return no('hetu.fetch: give a whole address, like https://api.example.com/path.');
    }
    if (u.protocol !== 'https:' || u.port || u.username || u.password || !v.hosts.includes(u.hostname))
      return no(`hetu.fetch: ${u.host} isn’t in this artifact’s hosts.`);
    if (v.busy + v.asks.length >= MAX_ASKS) return no(`hetu.fetch: ${MAX_ASKS} requests at a time.`);
    pass({
      n,
      port,
      host: u.hostname,
      request: { method: String(a.method), path: u.pathname + u.search, headers: a.headers, body: a.body },
    });
  }
  /** Send a request, or keep it until Fran has answered. */
  async function pass(a) {
    if (away(p.id)) return void v.asks.push(a); // it can cost money, and nobody would see what it's asked: sent once they're back (access)
    const changes = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(a.request.method.toUpperCase()),
      { key, ok, bare, own } = leave(a.host, changes);
    if (!ok) {
      if (v.refused.has(a.host))
        answer(a.port, a.n, {
          error: owner() ? `You haven’t allowed this card to ask ${a.host}.` : `This card can’t ask ${a.host} here.`,
        });
      else {
        v.asks.push(a);
        // The first that would change something: the card asks about that now.
        if (changes && !v.changing.has(a.host)) {
          v.changing.add(a.host);
          v.access();
        }
      }
      return;
    }
    if (bare && !own && outgrown(v)) return void v.open(); // opened to all cards since their yes in safe mode
    const turn = v.turn;
    v.busy++;
    // Without a yes of its own, whether it may ask turns on what reaches it, so the server has to know every cord first.
    if (bare && !own && !(await settled())) {
      if (turn === v.turn) {
        v.busy--;
        answer(a.port, a.n, { error: 'The board isn’t saved yet, so nothing was sent. Try again in a moment.' });
      }
      return;
    }
    if (turn !== v.turn) return;
    if (away(p.id)) {
      v.busy--;
      return void v.asks.push(a);
    } // they left meanwhile
    const went = probe?.asked(p.id, a.host, a.request);
    const r = bare
      ? await sitesCall('/send', 'POST', {
          card: ownId(p.id),
          stamp: v.stamp,
          lean: v.lean,
          host: a.host,
          ...a.request,
        })
      : await keysCall(`/${key.id}/send`, 'POST', { card: ownId(p.id), stamp: v.stamp, ...a.request });
    went?.(r.ok ? r.reply : { error: r.error || 'That request didn’t go through.' });
    if (turn !== v.turn) return;
    v.busy--;
    // More reaches the card than this page knew: it's asked about now, and the request goes once that's answered.
    if (bare && r.status === 403 && (await loadSites()) && turn === v.turn && !leave(a.host, changes).ok) {
      if (changes) v.changing.add(a.host);
      v.asks.push(a);
      v.access();
      return;
    }
    if (turn !== v.turn) return;
    if (a.host === 'api.anthropic.com') used(); // its tokens show on the card
    sent();
    answer(a.port, a.n, r.ok ? r.reply : { error: r.error || 'That request didn’t go through.' });
    if (bare && r.ok && r.reply.status === 401) {
      v.locked.add(a.host);
      v.access();
    }
    if (r.status === 403) {
      await Promise.all([loadKeys(), loadSites()]);
      if (turn === v.turn) v.access();
    }
  }
  /** A trigger goes on at most 20 times a second, and to Semantic cards once every two seconds: those cost money.
   *  busy: what it does while the last one still runs. The server knows the words (ai.js). */
  async function trigger(name, busy) {
    const now = performance.now(),
      last = v.fired.get(name) || { any: -1e9, claude: -1e9 };
    if (now - last.any < 50) return SOON;
    last.any = now;
    v.fired.set(name, last);
    fire(p.id, name);
    await freeze(p.id, name);
    if (away(p.id)) return ''; // it starts no AI from there
    if (v.trial || !setOff(layout(), p.id, name).length) return '';
    if (now - last.claude < 2000) return SOON;
    last.claude = now;
    await v.flush();
    const no = await start(p.id, name, { busy });
    if (no || said.textContent === v.no) said.textContent = said.title = no;
    return (v.no = no);
  }

  return { answer, pictures, ask, pass, trigger };
}
