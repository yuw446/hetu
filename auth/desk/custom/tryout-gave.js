// What an agent hears of each step of a test (tryout.js): what the step was called, and what a card gave out in it.
import { endsOf, heldIn, saysEnds, statedEnds } from '../cards/number-rules.js';
import { safeLight, safeTouch } from '../cords/signals.js';
import { safePower } from '../cords/power.js';

const MAX_SAID = 1000;

/** What a step is called in the answer. */
export function named(s) {
  const say = (v) => {
    const t = typeof v === 'string' ? v : JSON.stringify(v);
    return t.length > 40 ? `${t.slice(0, 40)}…` : t;
  };
  return 'in' in s
    ? `into ${s.in}${s.value === undefined ? '' : `: ${say(s.value)}`}`
    : 'press' in s
      ? `press ${say(s.press)}`
      : 'drag' in s
        ? `drag ${say(s.drag)} by ${s.by.join(', ')}`
        : 'fill' in s
          ? `fill ${say(s.fill)}: ${say(s.value)}`
          : 'key' in s
            ? `key ${s.key === ' ' ? 'Space' : say(s.key)}`
            : 'wait' in s
              ? `wait ${s.wait} ms`
              : 'look';
}

/** What came out of a card since the last step. send(outlet, value, picture) and done() → { outlet: … } or null. */
export function gathering(outlets) {
  let got = {};
  const said = new Map(); // outlet → the ends its code gave it with hetu.ends
  const endsNow = (p) => endsOf(said.get(p.name) || p);
  return {
    /** hetu.ends. Answers why not, or ''. */
    ends(told) {
      const p = outlets.find((x) => x.name === told.name),
        now = statedEnds(told);
      if (p?.type !== 'number') return 'hetu.ends takes the name of a number outlet.';
      if (!now) return `hetu.ends: "${p.name}" takes { from, to }, two numbers, from below to.`;
      said.set(p.name, now);
      return '';
    },
    send(name, value, isPicture = false) {
      const p = outlets.find((x) => x.name === name);
      if (!p) return `hetu.send: there’s no outlet called "${String(name).slice(0, 40)}".`;
      if ((p.type === 'video') !== isPicture)
        return isPicture
          ? `hetu.send: "${name}" gives out ${p.type}, not a canvas.`
          : 'hetu.send: a video outlet takes a canvas.';
      const g = (got[name] ||= { times: 0 });
      g.times++;
      if (p.type === 'touch' || p.type === 'light') {
        const safe = p.type === 'touch' ? safeTouch(value) : safeLight(value);
        if (!safe)
          return `hetu.send: "${name}" got something that isn’t ${p.type}. desk_docs, “Touch and light”, has its shape.`;
        g.last = JSON.stringify(safe).slice(0, MAX_SAID);
        // A light of many points is longer than what's told, so how strong its brightest point was is said by itself.
        if (p.type === 'light' && safe.points.length) {
          const v = Math.max(...safe.points.map((x) => x.level));
          Object.assign(g, { brightest: v, lowest: Math.min(g.lowest ?? v, v), highest: Math.max(g.highest ?? v, v) });
        }
      }
      if (p.type === 'power') {
        const safe = safePower(value);
        if (!safe) return `hetu.send: "${name}" takes { volts, watts }, as numbers. Leave out what isn’t known.`;
        g.last = JSON.stringify(safe);
      }
      if (p.type === 'text') g.last = String(value ?? '').slice(0, MAX_SAID);
      if (p.type === 'number') {
        if (value === null) {
          g.last = null;
          return '';
        } // nothing, from now on
        const n = Number(value);
        if (!Number.isFinite(n)) return `hetu.send: "${name}" takes a number from ${saysEnds(endsNow(p))}.`;
        const v = Math.round(heldIn(n, endsNow(p)) * 1000) / 1000;
        Object.assign(g, { last: v, lowest: Math.min(g.lowest ?? v, v), highest: Math.max(g.highest ?? v, v) });
        if (n !== heldIn(n, endsNow(p)))
          g.note = `It gave a number outside ${saysEnds(endsNow(p))}, which was cut to that.`;
      }
      return '';
    },
    done() {
      const out = got;
      got = {};
      return Object.keys(out).length ? out : null;
    },
  };
}
