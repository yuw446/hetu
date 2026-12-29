import path from 'node:path';
import { askGiving } from '../../desk/agents/given-outputs.js';
import { inShape } from '../../desk/agents/strict.js';
import { FORMATS, DECIDERS, chat, refusal, SYSTEM, events } from '../../desk/agents/minds.js';
import { FRAMES, unwanted, inStyle, whichIsWhich } from '../cards/painters.js';
import { PAINTS } from '../../desk/cards/style-rules.js';
import { kindOf } from '../cards/pictures.js';
import { askInWords, hidingBlocks, readBlock, turnOf } from './by-words.js';
import { standIn, withPictures } from './lending.js';
// The requests to the AIs: a choice, a picture, and a text as it's written.

const MAX_ANSWER_TOKENS = 16000; // thinking included
const MAX_ANSWER = 400_000; // characters, for an AI that doesn't keep to that
const OWN_WORDS = 10_000; // …and for a computer's own model (../client/CONTRACT.md)
const DRAW_MS = 10 * 60 * 1000; // a picture from their own computer: as long as clients.js waits
const MAX_BODY = 8 * 1024 * 1024; // bytes of an answer with a picture in it, 4 MB as base64
const READ_MS = 60_000; // how long one answer may take to come in while others wait behind it
const START = 2 * 1024 * 1024; // bytes of a picture that a computer's own model can start from (../client/CONTRACT.md)
const STARTS = 2 * START; // …and all of them together, for one that joins several
const UNSENT = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT']); // it never got there, so it cost nothing

export function makeAiAsking(ai) {
  const { MAX_MS, DECIDE_MS, Trouble, usage, chains, who, queued, lent, loans, toClient, free, lends, reads, turn } =
    ai;
  /** Send a request to an AI. Throws Trouble, free of charge, when it can't be reached or says no.
   *  once: what it does is paid for even if its answer is lost on the way, so then it isn't free and isn't asked again. */
  async function post(mind, ask, signal, limited, { image = '', file = null, refs = [], once = false } = {}) {
    const { name } = mind;
    let r,
      sent = () => {},
      body = JSON.stringify(ask.body),
      more = {};
    const lending = [...(file ? [[image, file]] : []), ...refs]; // in the order they're in the request
    if (lending.length) {
      sent = await turn(lends, limited, signal, name);
      const whole = withPictures(body, lending, sent);
      body = whole.bits;
      more = { 'content-length': String(whole.length) };
    }
    try {
      r = await mind.out(ask.url, {
        method: 'POST',
        signal: limited,
        redirect: 'error',
        headers: { 'content-type': 'application/json', ...ask.headers, ...more },
        body,
        ...(lending.length ? { duplex: 'half' } : {}),
      });
    } catch (err) {
      if (signal.aborted) throw err;
      console.error('semantic card:', mind.quiet ? err?.name : String(err.message || err));
      // Their own computer says whether it had asked. Once it had, it may be paid for, so nothing asks again by itself.
      if (err.byComputer)
        throw err.offline
          ? free(err.message, false)
          : new Trouble(
              limited.aborted
                ? `${name} took too long.`
                : `The connection to ${name} broke before an answer came. It may have cost something all the same.`,
            );
      if (once && !UNSENT.has(err.cause?.code))
        throw new Trouble(
          limited.aborted
            ? `${name} took too long.`
            : `The connection to ${name} broke before the picture came. It may have cost something all the same.`,
        );
      throw free(
        /not a public address/.test(err.message)
          ? `${name}’s address is inside a private network, so Hetu’s server can’t reach it.`
          : `${name} can’t be reached just now.`,
        !/not a public address/.test(err.message),
      );
    } finally {
      sent();
    }
    if (!r.ok) {
      const said = await r.json().catch(() => null),
        no = refusal(mind, r.status, said, image);
      if (once && unwanted(said)) throw Object.assign(free(`${name} declined this one.`, false), { fix: 'declined' });
      const e = (Array.isArray(said) ? said[0] : said)?.error;
      console.error(
        'semantic card:',
        mind.format,
        r.status,
        [e?.type, e?.code, e?.status]
          .filter(Boolean)
          .map((x) => String(x).slice(0, 60))
          .join(' '),
      );
      throw Object.assign(free(no.said ? `${no.text} It said: “${no.said}”` : no.text, no.again), {
        keyless: r.status === 401,
        fix: no.fix,
        status: r.status,
      });
    }
    return r;
  }
  /** Ask a decision model which of these ways fits: { way, sure }. */
  async function pick(mind, { ways, question, parts }, signal, { onUse }) {
    const limited = AbortSignal.any([AbortSignal.timeout(DECIDE_MS), signal]),
      how = DECIDERS[mind.format];
    const r = await post(mind, how.ask({ ...mind, ways, question, parts }), signal, limited);
    let said = null,
      text = '';
    try {
      const plain = new TextDecoder();
      for await (const chunk of r.body) {
        text += plain.decode(chunk, { stream: true });
        if (text.length > 200_000) throw new Error('too long an answer');
      }
      said = JSON.parse(text);
    } catch (err) {
      if (signal.aborted) throw err;
      throw new Trouble(limited.aborted ? `${mind.name} took too long.` : `${mind.name} gave no answer Hetu can read.`);
    }
    const got = how.read(said, mind.model, ways);
    onUse({ in: got.uses.reduce((n, u) => n + u.in, 0), out: 0, uses: got.uses });
    if (got.refused) throw Object.assign(new Trouble(`${mind.name} declined this one.`), { fix: 'declined' });
    if (!got.ok) throw new Trouble(`${mind.name} didn’t pick one of the ways.`);
    return got;
  }
  /** Have one picture made. Answers its bytes, or throws Trouble. */
  async function make(
    maker,
    { words: plain, starts = [], placed = null, style = null, frame, fine },
    signal,
    { onUse, onWent = () => {} },
  ) {
    const { name } = maker,
      stuck = new AbortController(),
      limited = AbortSignal.any([AbortSignal.timeout(maker.client ? DRAW_MS : MAX_MS), signal, stuck.signal]),
      seen = starts.map((s) => lent(maker.email, s.image, s.kept, s.file)),
      going = () => [...seen, ...(maker.client ? refs.map(([image, file]) => ({ image, file })) : [])];
    // A Style card's pictures come last, as many as there's room for. A computer's own model that takes one picture gets their words only.
    const room = maker.client ? Math.max(0, (maker.joins || 1) - Math.max(1, seen.length)) : PAINTS,
      parts = starts.filter((s) => !s.only);
    const refs = (style?.files || [])
      .filter((f) => !maker.client || (f.kind === 'image/jpeg' && f.size <= START))
      .slice(0, Math.min(PAINTS, room))
      .map((f) => [standIn(f), f]);
    // A maker that takes boxes gets them as they are, and any other one what they say in words.
    const boxes = maker.boxes && placed ? placed.boxes : null;
    const words = inStyle(
      whichIsWhich(
        boxes || !placed ? plain : `${plain}\n\n${placed.text}`,
        parts.map((s) => s.as),
      ),
      style,
      { start: parts.length, pictures: starts.length - parts.length + refs.length, never: !maker.client },
    );
    onWent({
      words,
      pictures: starts.map((s) => ({ as: s.as || s.part?.title || '', ...(s.only ? { only: s.only } : {}) })),
      style: refs.map(([, f]) => path.basename(f.path)),
      ...(boxes ? { boxes: boxes.length } : {}),
    });
    if (maker.lent && !maker.adds && going().length)
      throw free(`${name} makes pictures from words only. Unplug the pictures.`, false);
    if (maker.client) {
      if (words.length > OWN_WORDS && !maker.lent)
        throw free(`${name} takes at most 10,000 characters. Plug in less.`, false);
      const [width, height] = FRAMES[frame].size,
        sent = going(),
        several = sent.length > 1,
        sizes = sent.map(({ image, file }) => {
          const b = file ? null : Buffer.from(image, 'base64');
          return (file ? file.kind : kindOf(b)) === 'image/jpeg' ? (file ? file.size : b.length) : Infinity;
        });
      const big = sizes.findIndex((n) => n > START);
      if (big >= 0)
        throw free(
          `${name} can’t start from ${several && starts[big] ? `“${starts[big].as}”` : 'that picture'}: it has to be a JPEG under 2 MB.`,
          false,
        );
      if (sizes.reduce((n, s) => n + s, 0) > STARTS)
        throw free(`${name} can’t join those pictures: together they have to be under 4 MB.`, false);
      try {
        const r = await toClient(
          maker.email,
          maker.model,
          sent,
          (...x) =>
            maker.lent
              ? { words, frame, pictures: x.filter(Boolean) }
              : {
                  prompt: words,
                  width,
                  height,
                  ...(several ? { images: x } : { image: x[0] || '' }),
                  ...(boxes ? { boxes } : {}),
                },
          { signal: limited, engine: 'picture', card: maker.card },
          name,
          signal,
          maker.lent ? loans.draw : undefined,
        );
        maker.name = r.by || maker.name; // which one, when it could have been any
        onUse({
          in: 0,
          out: 0,
          uses: [{ model: String(maker.lent ? name : maker.model).slice(0, 60), in: 0, out: 0, cost: 0 }],
        });
        return Buffer.from(r.text || '', 'base64');
      } catch (err) {
        if (signal.aborted || err instanceof Trouble) throw err;
        console.error('picture card:', String(err.message || err));
        if (err.offline) throw free(err.message, false);
        throw new Trouble(
          limited.aborted ? `${name} took too long.` : err.message || `${name} stopped partway. Try again.`,
        );
      }
    }
    // The pictures to start from come first, in their order, and then the style's.
    const [first, ...others] = seen,
      lending = [...others.filter((s) => s.file).map((s) => [s.image, s.file]), ...refs];
    const r = await post(
      maker,
      maker.ask({
        ...maker,
        words,
        image: first?.image || '',
        refs: [...others.map((s) => s.image), ...refs.map(([stand]) => stand)],
        frame,
        fine,
      }),
      signal,
      limited,
      { image: first?.image || '', file: first?.file || null, refs: lending, once: true },
    );
    let said,
      over = () => {},
      slow = 0;
    try {
      over = await reads(limited);
      slow = setTimeout(() => stuck.abort(), READ_MS); // those behind it have paid too
      const all = [];
      let size = 0;
      for await (const chunk of r.body) {
        size += chunk.length;
        if (size > MAX_BODY) throw new Error('too long an answer');
        all.push(chunk);
      }
      said = JSON.parse(Buffer.concat(all).toString());
    } catch (err) {
      if (signal.aborted) throw err;
      console.error('picture card:', String(err.message || err));
      throw new Trouble(limited.aborted ? `${name} took too long.` : `${name} gave no answer Hetu can read.`);
    } finally {
      clearTimeout(slow);
      over();
    }
    const got = maker.read(said, maker.model);
    onUse({ in: got.uses.reduce((n, u) => n + u.in, 0), out: got.uses.reduce((n, u) => n + u.out, 0), uses: got.uses });
    if (!got.picture)
      throw Object.assign(
        new Trouble(got.refused ? `${name} declined this one.` : `${name} sent no picture.`),
        got.refused ? { fix: 'declined' } : {},
      );
    return Buffer.from(got.picture, 'base64');
  }
  /** One call to an AI. Answers { answer, cut }, or throws Trouble; free: true on it when nothing was written, so it doesn't count.
   *  outputs: what the answer has to have in it (desk/agents/given-outputs.js), asked for in the AI's strict format where it has one (strict.js). */
  async function write(
    mind,
    { prompt: plain, image: still, kept, file: own, files = [] },
    signal,
    { onText, onUse, effort = 'medium', system = SYSTEM, tools = [], more = [], last = false, outputs = [] },
  ) {
    const { name } = mind,
      seen = lent(mind.email, still, kept, own),
      { image, file } = seen,
      refs = files.map((f) => [standIn(f), f]);
    const limited = AbortSignal.any([AbortSignal.timeout(MAX_MS), signal]);
    const sums = (uses) =>
      onUse({ in: uses.reduce((n, u) => n + u.in, 0), out: uses.reduce((n, u) => n + u.out, 0), uses });
    let answer = '',
      stopped = '',
      calls = [],
      turn = [],
      how = null;
    const take = (text) => {
      if (!text) return;
      answer += text;
      if (answer.length > MAX_ANSWER) throw new Trouble(`${name} wrote more than a card can hold.`);
      const shows = how ? how.hear(text) : text;
      if (shows) onText(shows);
    };
    const broke = (err) => {
      if (signal.aborted || err instanceof Trouble) throw err;
      console.error('semantic card:', mind.quiet ? err?.name : String(err.message || err));
      throw new Trouble(limited.aborted ? `${name} took too long.` : `${name} stopped partway. Try again.`);
    };
    if (mind.client) {
      if (image && mind.blind) throw free(`${name} doesn’t take pictures. Choose another model.`, false);
      // With cards to use it's asked in words, and a block that asks for them is never shown or kept as its answer.
      const prompt = outputs.length ? `${plain}\n\n${askGiving(outputs)}` : plain,
        asked = tools.length ? askInWords({ system, prompt, tools, more, last }) : null,
        out = asked ? hidingBlocks(take) : { take, end: () => '' },
        q = asked || { system, prompt };
      try {
        const r = await toClient(
          who(mind.email),
          mind.model,
          [seen, ...refs.map(([image, file]) => ({ image, file }))],
          (x, ...more) => ({
            model: mind.model,
            system: q.system,
            messages: chat(q.system, q.prompt, x, more).slice(1),
            maxTokens: MAX_ANSWER_TOKENS,
          }),
          { signal: limited, onText: out.take, card: mind.card },
          name,
          signal,
        );
        if (!answer && !out.end()) out.take(r.text || '');
        const all = out.end();
        mind.name = r.by || mind.name; // which one, when it could have been any
        sums([{ model: String(mind.model).slice(0, 60), in: r.tokens?.in || 0, out: r.tokens?.out || 0, cost: 0 }]);
        stopped = r.cut ? 'cut' : 'done';
        // One that was cut off runs nothing, even if its block looks whole.
        const got = asked ? readBlock(all, asked.bits, tools) : null;
        if (got) answer = got.answer;
        if (got && !last && !r.cut) {
          calls = got.calls;
          turn = turnOf(calls);
        }
      } catch (err) {
        if (err.offline && !signal.aborted) throw free(err.message, false);
        broke(err);
      }
    } else {
      const send = (prompt, h = null) => {
        const ask = FORMATS[mind.format].ask({
          ...{ ...mind, system, prompt, image, effort, tools, more, last },
          refs: refs.map(([stand]) => stand),
          most: MAX_ANSWER_TOKENS,
        });
        return post(mind, h ? h.request(mind.format, ask) : ask, signal, limited, { image, file, refs });
      };
      let r;
      if (!outputs.length) r = await send(plain);
      else ({ r, how } = await inShape(mind, outputs, (h) => send(h.prompt(plain), h), tools.length > 0));
      const read = FORMATS[mind.format].read(mind.model);
      try {
        for await (const ev of events(r.body)) {
          take(read.note(ev));
          stopped = read.stopped();
          sums(read.uses());
          if (ev.type === 'error' || ev.type === 'response.failed' || ev.error) {
            console.error('semantic card:', mind.format, 'broke off');
            stopped = '';
            break;
          }
        }
      } catch (err) {
        broke(err);
      }
      if (tools.length && !last) {
        calls = read.calls();
        turn = read.turn();
      }
    }
    if (stopped === 'refused') throw new Trouble(`${name} declined this one.`);
    if (!stopped) throw new Trouble(`${name} stopped partway. Try again.`);
    if (how?.strict) answer = how.whole();
    if (!answer.trim() && !calls.length)
      throw new Trouble(
        stopped === 'cut'
          ? `${name} used up its length limit before writing anything.`
          : `${name} had nothing to write.`,
      );
    return { answer, cut: stopped === 'cut', calls, turn };
  }
  // ---------- Usage cards ----------
  /** What a Usage card reads now. What its own chains spent isn't in it, on any Usage card, so none can set itself off again. */
  function reading(email, board, pane) {
    const every = pane.of === 'all';
    if (pane.what === 'waiting')
      return chains.filter(
        (c) => c.email === email && (every || c.board === board) && !c.meter && !c.parent && queued(c),
      ).length;
    const u = usage.lately(email, every ? null : board);
    return pane.what === 'tokens' ? u.in + u.out : (u[pane.what] ?? u.cost);
  }

  return { pick, make, write, reading };
}
