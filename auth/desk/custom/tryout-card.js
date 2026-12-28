// One card that's being tested (tryout.js): a copy of it in a sealed frame, out of sight. It gets what the agent or another card of the same test
// gives it, and nothing else: no key, no cord to the board, and nothing it saves or asks for goes anywhere.
import { frameName } from '../settings/scheme.js';
import { keyboard } from '../settings/safe.js';
import { controlAt, hears, says } from '../cords/patch.js';
import { MB, MOST_ROOM, READS, SAVES } from './room.js';
import { gathering } from './tryout-gave.js';

const START = 10_000,
  STEP = 9000,
  MAX_LINES = 20;
const QUIET = { is: 'off', problem: '', mic: false, waits: false, rate: 0, delay: 0, peaks: [-120, -120] }; // what a card with a sound socket hears of its sound
const SAMPLES = [
  { id: 'sample-1', title: 'Red', words: 'A yellow circle on red' },
  { id: 'sample-2', title: 'Blue', words: 'A green circle on blue' },
]; // what an image inlet is given
const SAMPLE_FILE = { id: '0000000000000001', name: 'sample.csv', type: 'text/csv' },
  SAMPLE_WORDS = 'name,amount\nRed,3\nBlue,5\n'; // what a file inlet is given
const wait = (ms) => new Promise((go) => setTimeout(go, ms));

/**
 * page: as in tryout.js. src: where its page is. spec: { ports, saved, hosts, replies, kind, width, height, bar }. until: when the whole test is over.
 * onward(outlet, value, picture): what it gives out goes on to other cards of the test. A picture is theirs to close.
 */
export function makeCopy({ el }, page, { src, spec, until, onward = null }) {
  const { ports, width, height } = spec,
    out = {};
  const frame = el('iframe', {
    src,
    name: frameName(spec.saved ?? null, page.scheme()),
    title: '',
    tabindex: '-1',
    inert: '',
    'aria-hidden': 'true',
    sandbox: 'allow-scripts allow-forms',
    referrerpolicy: 'no-referrer',
    class: `tryout${spec.kind === 'part' ? '' : ' white'}`,
    width,
    height,
  });
  let card = null,
    data = null,
    hand = null,
    n = 0,
    saved,
    problems = [],
    ended = '',
    measured = null,
    looking = 0;
  const said = gathering(says(ports)),
    asked = new Map(),
    alive = [],
    pieces = new Map(); // what it keeps in its room
  let most = 0;
  const problem = (t) => {
    t = String(t).slice(0, 500);
    if (problems.length < MAX_LINES && !problems.includes(t)) problems.push(t);
  };
  /** Something from the card's code, which could be anything. */
  function take(m) {
    if (!m || typeof m !== 'object') return;
    if (typeof m.framed === 'string') {
      out.notes ||= [
        `It gives out “${m.framed.slice(0, 40)}” while it draws. Out of view a card draws nothing, so what comes after it would wait for drawings nobody sees. Work it out in a data part: desk_docs, “Data keeps its pace”.`,
      ];
      return;
    }
    if (m.measured) {
      const go = measured;
      measured = null;
      return void go?.(m.measured);
    }
    if (m.seen) {
      looking = 0;
      return;
    }
    if (m.alive) return alive.splice(0).forEach((go) => go());
    if (typeof m.problem === 'string') return problem(m.problem);
    if (typeof m.save === 'string') {
      if (m.save.length > SAVES) return problem(`hetu.save: a card can save ${SAVES} characters.`);
      try {
        saved = JSON.parse(m.save);
      } catch {}
      return;
    }
    if (typeof m.name === 'string') {
      out.called = m.name.slice(0, 200);
      return;
    }
    if (m.ask && typeof m.ask === 'object') return reply(m.ask);
    if (m.pictures && typeof m.pictures === 'object') return void picture(m.pictures);
    if (m.file && typeof m.file === 'object')
      return card.postMessage({
        reply: {
          n: Number(m.file.n),
          ...(m.file.id === SAMPLE_FILE.id
            ? { value: new File([SAMPLE_WORDS], SAMPLE_FILE.name, { type: SAMPLE_FILE.type }) }
            : { error: 'That file isn’t plugged in.' }),
        },
      });
    if (m.store && typeof m.store === 'object') return store(m.store);
    if (m.sound) {
      if (m.sound === 'start' || m.sound === 'beep')
        card.postMessage({ sound: { ...QUIET, problem: 'A card that’s being tested has no sound.' } });
      return;
    }
    if (m.tick && typeof m.tick === 'object')
      return card.postMessage({
        reply: { n: Number(m.tick.n), value: 'No note is plugged in while a card is tested.' },
      });
    if (m.ends && typeof m.ends === 'object') {
      const no = said.ends(m.ends);
      return no ? problem(no) : undefined;
    }
    if (typeof m.out !== 'string') return;
    const isPicture = m.picture instanceof ImageBitmap,
      why = said.send(m.out, m.value, isPicture);
    if (isPicture) {
      if (onward && !why) onward(m.out, null, m.picture);
      else m.picture.close();
      card.postMessage({ sent: true });
    } else if (onward && !why) onward(m.out, m.value);
    if (why) problem(why);
    if (Number.isInteger(m.n)) card.postMessage({ reply: { n: m.n, value: '' } }); // a trigger: here everything it's plugged into goes
  }
  /** hetu.room and hetu.store: a test always gets its room, and what it keeps there goes with the test. */
  function store(m) {
    const answer = (x) => card.postMessage({ reply: { n: Number(m.n), ...x } }),
      size = (k) => k.length + pieces.get(k).length,
      used = [...pieces.keys()].reduce((sum, k) => sum + size(k), 0),
      name = String(m.name);
    if (m.do === 'ask') {
      const ok = Number.isInteger(m.mb) && m.mb >= 1 && m.mb <= MOST_ROOM;
      if (!ok) return answer({ error: `hetu.room: ask for 1 to ${MOST_ROOM} megabytes, a whole number.` });
      most = Math.max(most, m.mb * MB);
      (out.notes ||= []).push(`It asked for room for ${m.mb} MB. A test says yes. On the board its owner is asked.`);
      return answer({ value: true });
    }
    if (m.do === 'get') return answer({ value: pieces.get(name) ?? null });
    if (m.do === 'list')
      return answer({
        value: { used, most, pieces: [...pieces.keys()].map((k) => ({ name: k, size: size(k), at: 0 })) },
      });
    if (m.do === 'delete') return answer({ value: pieces.delete(name) || true });
    if (!most) return answer({ error: 'hetu.store: this card has no room yet. Ask for it first: await hetu.room(5).' });
    if (used + String(m.value).length > most) return answer({ error: `This card’s ${most / MB} MB are full.` });
    pieces.set(name, String(m.value));
    answer({ value: true });
  }
  /** Two made-up pictures stand for those of a Picture card. Nothing is kept. */
  async function picture({ n: k, what, ids }) {
    const at = SAMPLES.findIndex((x) => x.id === ids?.[0]),
      answer = (x) => card.postMessage({ reply: { n: Number(k), ...x } });
    if (what === 'keep' || what === 'drop') return answer({ value: what === 'drop' || at >= 0 });
    if (at < 0) return answer({ error: 'That picture isn’t kept any more.' });
    const c = el('canvas', { width: 320, height: 320 }),
      g = c.getContext('2d');
    g.fillStyle = ['#d33', '#36c'][at];
    g.fillRect(0, 0, 320, 320);
    g.fillStyle = ['#dc3', '#3a3'][at];
    g.beginPath();
    g.arc(160, 160, 90, 0, 7);
    g.fill();
    c.toBlob((value) => answer({ value }));
  }
  /** hetu.fetch: nothing is sent. The agent can say what a service would answer. */
  function reply(a) {
    const answer = (x) => card.postMessage({ reply: { n: Number(a.n), ...x } }),
      url = String(a.url);
    let host = '';
    try {
      const u = new URL(url);
      if (u.protocol === 'https:') host = u.host;
    } catch {}
    if (!host) return answer({ error: 'hetu.fetch: give a whole address, like https://api.example.com/path.' });
    if (!spec.hosts.includes(host)) return answer({ error: `hetu.fetch: ${host} isn’t in this artifact’s hosts.` });
    const r = spec.replies.find((x) => url.includes(x.url));
    (out.asked ||= []).length < MAX_LINES &&
      out.asked.push({
        method: String(a.method).slice(0, 10),
        url: url.slice(0, 300),
        ...(a.body ? { body: String(a.body).slice(0, 500) } : {}),
        ...(r
          ? {}
          : { note: 'Nothing was sent: a test reaches no service. Give replies to say what it would answer.' }),
      });
    answer(r ? { status: r.status, type: r.type, body: r.body } : { error: 'A card being tested reaches no service.' });
  }
  const hello = (e) => {
    if (e.source !== frame.contentWindow || e.origin !== 'null' || !e.ports[0]) return;
    if (e.data?.hetu === 'hello' && !card) {
      card = e.ports[0];
      card.onmessage = (e) => {
        if (e.data?.data && e.ports[0]) {
          data = e.ports[0];
          data.onmessage = ({ data: m }) => {
            if (typeof m?.out === 'string') take({ out: m.out, value: m.value });
            else if (typeof m?.problem === 'string') take({ problem: m.problem });
          };
        } else take(e.data);
      };
      card.postMessage({ start: spec.saved ?? null });
      card.postMessage({ ...page.dress(), zooms: false });
    }
    if (e.data?.hetu === 'tryout' && !hand) {
      hand = e.ports[0];
      hand.onmessage = ({ data }) => {
        asked.get(data?.n)?.(data);
        asked.delete(data?.n);
      };
    }
  };
  keyboard.never(frame, {
    stop: () => {
      ended = 'The card kept taking the keyboard without being pressed, so it was stopped.';
      frame.remove();
    },
    out: () => {
      ended = 'A key was being typed on the desk, so the test was stopped. Test again in a minute.';
      frame.remove();
    },
  });
  addEventListener('message', hello);
  document.body.append(frame);
  /** Ask the page to do or say something. null: it didn't answer in time. */
  const please = (what) =>
    new Promise((done) => {
      const k = ++n;
      asked.set(k, done);
      hand.postMessage({ n: k, ...what });
      setTimeout(done, Math.max(500, Math.min(STEP, until - performance.now())), null);
    });
  const answers = () =>
    new Promise((done) => {
      alive.push(() => done(true));
      card.postMessage({ ping: true });
      setTimeout(done, 5000, false);
    });
  const lacks = () =>
    new Promise((done) => {
      measured = done;
      card.postMessage({ measure: 1 });
      setTimeout(done, 1000, null);
    });
  /** The size at which all that's in it now fits, tried out here as the board does (fitNow in desk.js): [width, height] of its page, or null. */
  async function comfort() {
    let [w, h] = [width, height],
      l = await lacks();
    if (!l || l.off) return null;
    const said = (v, most) => (Number.isFinite(v) && v > 0 ? Math.min(most, v) : 0),
      own = [said(l.size?.width, 1200), said(l.size?.height, 1200)];
    const at = async (a, b) => {
      [w, h] = [a, b];
      frame.width = w;
      frame.height = h;
      await wait(60);
      return lacks();
    };
    if (own[0] || own[1]) l = await at(own[0] || w, own[1] ? own[1] - spec.bar : h);
    for (let i = 0; l && (l.w > 0 || l.h > 0) && i < 4 && performance.now() < until; i++) {
      const had = [w, h],
        to = [
          l.w > 0 ? Math.max(w, Math.min(720, w + l.w)) : w,
          l.h > 0 ? Math.max(h, Math.min(624 - spec.bar, h + l.h)) : h,
        ];
      if (to[0] === w && to[1] === h) break;
      const then = await at(...to);
      if (!then) break;
      const back = [to[0] > had[0] && then.w >= l.w, to[1] > had[1] && then.h >= l.h];
      if (back[0] || back[1]) await at(back[0] ? had[0] : w, back[1] ? had[1] : h);
      l = { w: back[0] ? 0 : then.w, h: back[1] ? 0 : then.h };
    }
    return [w, h];
  }
  /** One message into the card, and into its data part, which doesn't hear of pictures or controls. */
  function into(m, handed = []) {
    if (!card || ended) {
      for (const x of handed) x.close();
      return false;
    }
    card.postMessage(m, handed);
    if (!m.picture && !m.pictures && !m.files && !controlAt(m.in)) data?.postMessage(m);
    return true;
  }
  /** What the agent puts into an inlet. */
  async function put(name, value) {
    const { type } = hears(ports).find((x) => x.name === name);
    if (type === 'video') {
      const c = el('canvas', { width: 320, height: 240 }),
        g = c.getContext('2d');
      ['#d33', '#3a3', '#36c', '#dc3'].forEach((f, i) => {
        g.fillStyle = f;
        g.fillRect((i % 2) * 160, i > 1 ? 120 : 0, 160, 120);
      });
      const picture = await createImageBitmap(c);
      return into({ in: name, picture }, [picture]);
    }
    if (type === 'image') return into({ in: name, pictures: SAMPLES.map((x) => ({ ...x, at: Date.now() })) });
    if (type === 'file') return into({ in: name, files: [SAMPLE_FILE] });
    if (type === 'touch') return into({ in: name, touch: [{ ...value, t: Date.now() }] });
    if (type === 'text') return into({ in: name, text: value, parts: [{ title: 'Test', text: value }] });
    return into({ in: name, [type]: type === 'trigger' ? true : value });
  }
  return {
    ports,
    into,
    put,
    /** A picture of another card's video, while it isn't still at work on the one before. It's handed over, or closed. */
    film(name, picture) {
      if (looking && performance.now() - looking < 1000) return picture.close();
      looking = performance.now();
      into({ in: name, picture }, [picture]);
    },
    /** Whether it came up in time. */
    async ready() {
      for (const t = performance.now(); !hand && !ended && performance.now() - t < START;) await wait(50);
      if (!card || !hand) return false;
      if ([...ports.in, ...ports.out].some((p) => p.type === 'sound')) card.postMessage({ sound: QUIET });
      return true;
    },
    please,
    answers,
    comfort,
    /** Why it was stopped, or ''. */
    ended: () => ended,
    /** What came out of it and went wrong since the last time: { gave, problems }, each only if there is some. */
    since() {
      const gave = said.done(),
        p = problems;
      problems = [];
      return { ...(gave ? { gave } : {}), ...(p.length ? { problems: p } : {}) };
    },
    /** What's on it now, and what it asked for and saved. */
    async told() {
      const r = await please({ read: true });
      if (r)
        Object.assign(out, {
          text: String(r.text ?? '').slice(0, 2000),
          controls: Array.isArray(r.controls) ? r.controls.slice(0, 30) : [],
          ...(r.over > 0 ? { wider: Math.round(r.over) } : {}),
        });
      if (saved !== undefined && JSON.stringify(saved).length <= READS) out.saved = saved;
      else if (saved !== undefined)
        (out.notes ||= []).push(`It saved ${JSON.stringify(saved).length} characters, too many to show here.`);
      return out;
    },
    gone() {
      removeEventListener('message', hello);
      card?.close();
      data?.close();
      hand?.close();
      frame.remove();
    },
  };
}
