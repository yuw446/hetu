import { UNIT, endsOf } from '../cards/number-rules.js';
import { ownId } from '../boards/nest.js';
import { endOf } from '../cards/file-ends.js';
import { opensAt } from '../cords/port-opens.js';
import { texts, controlAt, sources, stepsIn } from '../cords/patch.js';
// What comes into custom cards along their cords, and handing out what they give.

const NOTHING = JSON.stringify({ driven: [], played: [], inlets: [], colours: {} }); // as a page starts

export function makeComing(kit) {
  const {
    h,
    layout,
    pane,
    numberInto,
    endsInto,
    pictureOf,
    fileOf,
    settled,
    away,
    cut,
    meets,
    views,
    watching,
    signals,
    power,
    stopped,
    heard,
    inlets,
    textOf,
    read,
    keepPace,
    letGo,
    may,
    of,
  } = kit;
  const corded = (id, name) => layout().cables.some((c) => c.to === id && c.in === name);
  /** Which of its controls a cord moves, and which inlets bring something, each with the colour of the card it comes from. A number holds its control: the
   *  hand leaves it alone meanwhile, and it goes back to where it was after. Not before one comes, nor once it stopped, or it would be stuck. A trigger
   *  and a step only press it or move it on, so the hand can too, and what was chosen stays. */
  function tellDriven(v) {
    if (away(v.id) || !v.port) return;
    const now = { driven: [], played: [], inlets: [], colours: {} };
    for (const port of inlets(v.id)) {
      const { name, type } = port;
      if (!corded(v.id, name)) continue;
      if (type === 'number' ? !v.given.has(name) : !controlAt(name) && !v.parts.get(name)?.some((x) => x.text.trim()))
        continue;
      if (controlAt(name)) now[type === 'number' ? 'driven' : 'played'].push(name.slice(3));
      else now.inlets.push(name);
      now.colours[name] = h.driven().colourInto(v.id, name);
    }
    const key = JSON.stringify(now);
    if (key === (v.driven || NOTHING)) return;
    v.driven = key;
    v.held = new Set(now.driven);
    v.port.postMessage(now);
  }
  /** Text into a card, each inlet's when it's new. */
  function bring(v) {
    if (!may(v)) return;
    if (!away(v.id)) for (const k of v.given.keys()) if (controlAt(k) && !corded(v.id, k)) v.given.delete(k);
    for (const port of inlets(v.id)) {
      if (cut(v.id, port.name)) continue;
      if (port.type === 'image') {
        seen(v, port);
        continue;
      }
      if (port.type === 'file') {
        filesInto(v, port);
        continue;
      }
      if (port.type !== 'text') continue;
      const parts = kit.into(v.id, port.name).filter((x) => meets(x.id, v.id));
      if (parts.some((x) => x.text === undefined)) continue; // still loading
      if (port.list) {
        // the code hears how far to go and nothing else, whatever the text says
        const seen = v.given.get(port.name) || new Map(),
          step = stepsIn(
            parts.map((x) => x.text),
            seen,
          );
        v.given.set(port.name, seen);
        if (step) v.port.postMessage({ in: port.name, step });
        continue;
      }
      const now = parts.map((x) => ({
          title: kit.titleOf(x.id),
          text: v.shaped.words(port.name, x.text ?? ''),
          ...(pane(x.id)?.app === 'note' ? { note: true } : {}),
        })),
        key = JSON.stringify(now);
      if ((v.given.get(port.name) ?? '[]') === key) continue;
      v.given.set(port.name, key);
      v.parts.set(
        port.name,
        parts.map((x, i) => ({ id: x.id, title: now[i].title, text: now[i].text })),
      );
      v.drawShows();
      v.port.postMessage({
        in: port.name,
        text: now
          .map((x) => x.text)
          .filter((t) => t.trim())
          .join('\n\n'),
        parts: now,
      });
      v.fits.came(port.name, v.parts.get(port.name));
    }
    tellDriven(v);
  }
  /** The files of the File cards plugged into a file inlet: what each is called and how to ask for it (made-asking.js), when that changed. */
  function filesInto(v, port) {
    const p = pane(v.id),
      open = p?.opened && opensAt(p.ports, endOf(p.opened.title))?.name === port.name ? [p] : [], // the file the card itself is open with
      all = [...open, ...sources(layout(), v.id, port.name).filter((x) => meets(x.id, v.id))].map((x) => fileOf(x.id));
    if (all.includes(undefined)) return; // still loading
    const now = all.map(({ id, name, type }) => ({ id, name, type })),
      key = JSON.stringify(now);
    if ((v.given.get(port.name) ?? '[]') === key) return;
    v.given.set(port.name, key);
    v.port.postMessage({ in: port.name, files: now });
  }
  /** The pictures of the Picture cards plugged into an image inlet, when one has made another. */
  async function seen(v, port) {
    const from = layout()
        .cables.filter((c) => c.to === v.id && c.in === port.name)
        .map((c) => c.from),
      now = from.map((id) => [id, pictureOf(id)]),
      key = JSON.stringify(now);
    if (now.some(([, x]) => x === undefined) || (v.given.get(port.name) ?? '[]') === key) return;
    v.given.set(port.name, key);
    if (from.length) await settled();
    const to = v.port,
      r = from.length ? await v.look(from) : { ok: true, last: [] };
    if (v.port !== to || !to || v.given.get(port.name) !== key) return;
    if (!r.ok) {
      v.given.delete(port.name);
      return;
    } // tried again with the next change on the board
    to.postMessage({
      in: port.name,
      pictures: r.last.map((x) => {
        const own = from.find((id) => ownId(id) === x.card);
        return { id: x.id, title: kit.titleOf(own), words: x.words, at: x.at };
      }),
    });
  }
  /** Send text along the cords. ownText as in patch.js; title(id): a card's title. */
  function flow(ownText, title) {
    kit.into = texts(layout(), ownText);
    kit.titleOf = title;
    kit.carrying = null;
    for (const v of views) {
      v.led = null;
      v.asksAgain?.();
      v.askAgain?.();
      if (v.asking) v.access();
      bring(v);
      letGo(v);
      v.keepOuts();
    }
    signals.sync();
    power.sync();
    heard?.flow();
    keepPace();
    loop();
  }
  // Numbers move many times a second, so each is looked at once a frame while a cord brings one.
  function loop() {
    if (!kit.looping) {
      kit.looping = true;
      requestAnimationFrame(frame);
    }
  }
  function frame() {
    let any = false;
    for (const v of views) {
      if (v.root.isConnected) v.seen = true;
      else if (v.seen) {
        heard?.leave(v.id);
        v.port?.close();
        v.flush();
        views.delete(v);
        stopped(v.id);
        continue;
      }
      if (may(v))
        for (const port of inlets(v.id)) {
          if (port.type !== 'number') continue;
          const n = numberInto(v.id, port.name),
            had = v.given.has(port.name);
          // A mic that's off or a keyboard not played yet gives none so far: keep looking while the cord is in.
          any ||= layout().cables.some((c) => c.to === v.id && c.in === port.name);
          if (n === null) {
            if (v.given.delete(port.name)) {
              v.port.postMessage({ in: port.name, number: null });
              tellDriven(v);
            }
            continue;
          } // its cord came out, or what it comes from stopped
          const ends = endsOf(port),
            from = endsInto(v.id, port.name), // of the card it comes from
            far = ends.high - ends.low,
            least = 0.0005 * Math.min(far, from.high - from.low || far),
            was = v.given.get(port.name),
            stays = `${from.low} ${from.high}`;
          if (was !== undefined && Math.abs(n - was) < least && v.ends?.get(port.name) === stays) continue;
          v.given.set(port.name, n);
          (v.ends ||= new Map()).set(port.name, stays);
          v.port.postMessage({
            in: port.name,
            number: n,
            ...(from === UNIT ? {} : { ends: { from: from.low, to: from.high } }),
            ...(ends === UNIT ? {} : { place: (n - ends.low) / far }),
          });
          if (!had) tellDriven(v);
        }
    }
    kit.looping = any;
    if (any) requestAnimationFrame(frame);
  }
  /**
   * Put something into cards for an agent, as a cord would, and wait for what comes out. gives: [{ card, port, type, value }];
   * takes: [{ name, card, port, type }]; among: the ids of the cards that do the work. It's over once they've been quiet for a
   * moment after giving something out. Answers { ok, result, settled, problem } or { ok: false, why }.
   */
  function use(gives, takes, among) {
    const idle = gives.map((g) => of(g.card)).find((v) => !v?.port);
    if ([...among].some((id) => of(id)?.trial))
      return Promise.resolve({ ok: false, why: 'Its code is being edited just now.' });
    if (idle !== undefined || [...among].some(away) || gives.some((g) => !of(g.card)))
      return Promise.resolve({ ok: false, why: 'The card isn’t running on the desk just now.' });
    return new Promise((done) => {
      const QUIET = among.size > 1 ? 900 : 400,
        SILENT = among.size > 1 ? 5000 : 3000,
        MOST = 15_000;
      const went = new Set();
      let problem = '',
        timer = 0,
        came = false;
      const end = () => {
        clearTimeout(timer);
        clearTimeout(last);
        watching.delete(hear);
        const result = {};
        for (const t of takes) {
          const v =
            t.type === 'text'
              ? textOf(t.card, t.port)
              : t.type === 'number'
                ? read(t.card, t.port)
                : went.has(`${t.card} ${t.port}`) || undefined;
          if (v !== undefined && v !== null) result[t.name] = v;
        }
        done({ ok: true, result, settled: came || !takes.length, problem });
      };
      const hear = (id, port, value) => {
        if (!among.has(id)) return;
        if (!port) problem = String(value).slice(0, 300);
        else {
          if (port.type === 'trigger') went.add(`${id} ${port.name}`);
          if (takes.some((t) => t.card === id && t.port === port.name)) came = true;
        }
        clearTimeout(timer);
        timer = setTimeout(end, came || problem ? QUIET : SILENT);
      };
      const last = setTimeout(end, MOST);
      watching.add(hear);
      timer = setTimeout(end, takes.length ? SILENT : 300);
      for (const g of gives) {
        const port = of(g.card).port;
        if (g.type === 'text')
          port.postMessage({ in: g.port, text: g.value, parts: [{ title: 'An agent', text: g.value }] });
        else port.postMessage(g.type === 'number' ? { in: g.port, number: g.value } : { in: g.port, trigger: true });
      }
    });
  }

  return { bring, flow, loop, use, tellDriven };
}
