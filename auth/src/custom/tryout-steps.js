// What an agent asks a test to do (tryout.js): the steps and the answers of services, checked before anything runs.
import { endsOf, heldIn, saysEnds } from '../../desk/cards/number-rules.js';
import { safeLight, safeTouch } from '../../desk/cords/signals.js';
import { safePower } from '../../desk/cords/power.js';

export const MAX_STEPS = 20,
  MAX_TEXT = 16_000;
const KINDS = ['in', 'press', 'drag', 'fill', 'key', 'wait', 'look'];
/** Its words go to the agent. */
export class No extends Error {}
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v, what, max = 200) => {
  if (typeof v !== 'string' || !v.trim() || v.length > max)
    throw new No(`${what} is a text of up to ${max} characters.`);
  return v;
};
const pair = (v, what) => {
  if (!Array.isArray(v) || v.length !== 2 || !v.every((x) => Number.isFinite(x) && Math.abs(x) <= 2000))
    throw new No(`${what} is two numbers of pixels, like [40, 0].`);
  return v;
};

/** The steps an agent gave, checked against the card's inlets. others: Map(card → its inlets), for the cards tested along with it. */
export function stepsOf(list, own, others = new Map()) {
  if (list === undefined) return [];
  if (!Array.isArray(list) || list.length > MAX_STEPS) throw new No(`steps is a list of up to ${MAX_STEPS}.`);
  return list.map((s, i) => {
    const at = `Step ${i + 1}`,
      on = isObject(s) ? s.card : undefined;
    if (on !== undefined && !others.has(on))
      throw new No(`${at}: “${String(on).slice(0, 40)}” isn’t in this test. Name it in with too, or leave card out.`);
    const step = stepOf(s, at, on === undefined ? own : others.get(on));
    return on === undefined ? step : { ...step, card: on };
  });
}
function stepOf(s, at, inlets) {
  const kinds = isObject(s) ? KINDS.filter((k) => s[k] !== undefined) : [];
  if (kinds.length !== 1) throw new No(`${at} needs exactly one of: ${KINDS.join(', ')}.`);
  const kind = kinds[0],
    scalar = (v) => ['string', 'number', 'boolean'].includes(typeof v) && String(v).length <= MAX_TEXT;
  if (kind === 'in') {
    const p = inlets.find((x) => x.name === s.in);
    if (!p)
      throw new No(
        `${at}: there’s no inlet “${String(s.in).slice(0, 40)}”. ${inlets.length ? `It has: ${inlets.map((x) => x.name).join(', ')}.` : 'The card has none.'}`,
      );
    if (p.type === 'sound')
      throw new No(
        `${at}: a test has no sound to give “${p.name}”. The card is told it’s off, so test its buttons and sliders.`,
      );
    if (['trigger', 'video', 'image', 'file'].includes(p.type)) return { in: p.name };
    if (p.type === 'number') {
      if (s.value === null) return { in: p.name, value: null };
      const n = Number(s.value);
      if (s.value === undefined || !Number.isFinite(n) || n !== heldIn(n, endsOf(p)))
        throw new No(
          `${at}: “${p.name}” takes a value from ${saysEnds(endsOf(p))}, or null for a number that stopped.`,
        );
      return { in: p.name, value: n };
    }
    if (p.type === 'midi') {
      if (!isObject(s.value) || JSON.stringify(s.value).length > 1000)
        throw new No(
          `${at}: “${p.name}” takes a MIDI event as its value, like { "kind": "down", "note": 60, "value": 0.8, "channel": 1 }.`,
        );
      return { in: p.name, value: s.value };
    }
    if (p.type === 'touch') {
      const v = safeTouch(s.value);
      if (!v)
        throw new No(
          `${at}: “${p.name}” takes a touch as its value, like { "id": 1, "kind": "down", "at": 0.5, "press": 0.8 }.`,
        );
      return { in: p.name, value: v };
    }
    if (p.type === 'light') {
      const v = s.value === null ? null : safeLight(s.value);
      if (!v && s.value !== null)
        throw new No(
          `${at}: “${p.name}” takes light as its value, like { "points": [{ "at": 0.5, "level": 1 }], "fade": 0.5 }, or null for a cord pulled out.`,
        );
      return { in: p.name, value: v };
    }
    if (p.type === 'power') {
      const all = Array.isArray(s.value) && s.value.length <= 20 ? s.value.map(safePower) : [null];
      if (all.includes(null))
        throw new No(
          `${at}: “${p.name}” takes a list as its value, one for each cord, like [{ "volts": 12, "watts": 10 }].`,
        );
      return { in: p.name, value: all };
    }
    if (!scalar(s.value)) throw new No(`${at}: “${p.name}” takes a text of up to ${MAX_TEXT} characters as its value.`);
    return { in: p.name, value: String(s.value) };
  }
  if (kind === 'press')
    return { press: text(s.press, `${at}: press`), ...(s.at === undefined ? {} : { at: pair(s.at, `${at}: at`) }) };
  if (kind === 'drag')
    return {
      drag: text(s.drag, `${at}: drag`),
      by: pair(s.by, `${at}: by`),
      ...(s.at === undefined ? {} : { at: pair(s.at, `${at}: at`) }),
    };
  if (kind === 'fill') {
    if (!scalar(s.value)) throw new No(`${at}: fill needs a value.`);
    return { fill: text(s.fill, `${at}: fill`), value: s.value };
  }
  if (kind === 'key') {
    if (typeof s.key !== 'string' || !s.key || s.key.length > 20)
      throw new No(`${at}: key is one key, like "Enter" or "a".`);
    return { key: s.key, ...(s.on === undefined ? {} : { on: text(s.on, `${at}: on`) }) };
  }
  if (kind === 'wait') {
    if (!(s.wait >= 0 && s.wait <= 5000)) throw new No(`${at}: wait is up to 5000 ms.`);
    return { wait: Math.round(s.wait) };
  }
  return { look: true };
}
/** What hetu.fetch is answered with. */
export function repliesOf(list) {
  if (list === undefined) return [];
  if (!Array.isArray(list) || list.length > 10) throw new No('replies is a list of up to 10.');
  return list.map((r) => {
    const body = typeof r?.body === 'string' ? r.body : JSON.stringify(r?.body ?? ''),
      status = r?.status ?? 200;
    if (!Number.isInteger(status) || status < 200 || status > 599 || body.length > 100_000)
      throw new No('Each reply has a url, a status from 200 to 599 and a body of up to 100000 characters.');
    return {
      url: text(r?.url, 'A reply’s url', 300),
      status,
      type: typeof r?.body === 'string' ? 'text/plain' : 'application/json',
      body,
    };
  });
}
