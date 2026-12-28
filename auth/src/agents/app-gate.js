// What holds an agent back in a connected app. Every use of one goes through pass() here, and nothing else in Hetu asks an app to do anything:
// a test looks for that. It runs in the process that holds the sign-ins (app-apart.js).
//
// - What a use does (doesOf): it looks, it changes something, or it weighs more: deleting for good, sharing or inviting, paying, sending to
//   someone. For an app Hetu knows that stands in its table (app-checked.js). For any other app it's the app's own word, and where that
//   leaves a doubt it weighs more. A tool that could do two of these counts as the heavier one.
// - Looking in an app Hetu knows runs without asking, with only the fields of the table.
// - Changing something, and any use of another app, wants a yes of Fran's, who sees all that's put in: for that one input, once, for as long as the
//   tool stays as it was, or for a session (app-sessions.js), which YOLO mode stands in for, and so does an app Fran set to go ahead without asking.
// - What weighs more wants a yes for that one input every time. No session, YOLO mode or setting of an app covers it.
// - An agent changes things only where Fran let it do that too, and never with a sign-in that was given for reading.
// - A tool can be let through without asking only when nothing can be written into it: every field is a yes or no, or one of a few fixed words.
//   Even a number can carry a message out.
// - A tool that changed since Fran switched it on is off until Fran looks again.
import crypto from 'node:crypto';
import { CHECKED, fits } from './app-checked.js';

export const MAX_INPUT = 8000,
  MAX_CHANGE = 24_000; // to an app Hetu knows
/** Words by which a tool of an app Hetu doesn't know weighs more, whatever the app says: in its name, title and fields, and fewer of them in what it says of itself. */
const HEAVY =
    /\b(delet|remov|destroy|eras|purg|drop|clear|wip(e|ing)|trash|empty|reset|revok|send|sent|mail|e-?mail|messag|sms|dm|notif|post|publish|tweet|reply|repl(y|ies)|forward|broadcast|call|shar(e|ing)|invit|grant|permission|member|role|public|visib|access|pay|buy|purchas|order|charg|refund|transfer|checkout|subscri|donat|book(ing)?|spend|recipient|attendee|guest)/i,
  HEAVY_SAID =
    /\b(delet|destroy|eras|purg|wip(e|es|ing)|send(s|ing)?|e-?mail|notif|publish|shar(e|es|ing)|invit|pay(s|ing|ment)?|buy|purchas|charg|refund)/i;
const sorted = (v) =>
  Array.isArray(v)
    ? v.map(sorted)
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, sorted(v[k])]),
        )
      : v;
const sha = (v) =>
  crypto
    .createHash('sha256')
    .update(JSON.stringify(sorted(v)))
    .digest('hex');
/** What a schema takes, without the words that explain it. */
const bare = (v) =>
  Array.isArray(v)
    ? v.map(bare)
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.entries(v)
            .filter(([k, x]) => !(k === 'description' && typeof x === 'string'))
            .map(([k, x]) => [k, bare(x)]),
        )
      : v;
/** Stands for a tool as its app describes it: to the letter, but for an app Hetu knows, where the table holds agents back and not those words, only what it takes and what it says it does. */
export const stampOf = (t, kind = 'custom') =>
  sha(
    kind === 'custom'
      ? [t.name, t.title, t.description, t.inputSchema, t.outputSchema, t.annotations]
      : [t.name, bare(t.inputSchema), t.annotations],
  );
/** Stands for one input. */
export const inputOf = (app, tool, input) => sha([app, tool, input]);

const fieldsOf = (t) =>
  t.inputSchema?.properties && typeof t.inputSchema.properties === 'object' ? t.inputSchema.properties : {};
const saysOf = (t) => (t.annotations && typeof t.annotations === 'object' ? t.annotations : {});
const inTable = (kind, name) =>
  Object.hasOwn(CHECKED, kind) && Object.hasOwn(CHECKED[kind].tools, name) ? CHECKED[kind].tools[name] : null;
const spaced = (s) => String(s ?? '').replace(/([a-z0-9])([A-Z])|[_./-]+/g, (m, a, b) => (a ? `${a} ${b}` : ' '));
/** What a tool does: 'looks', 'changes' or 'weighs'. input: for that use of it, and was: what stands there now, whole, or ''. Without an input, what it may do without weighing more, if it can. */
export function doesOf(kind, t, input = null, was = '') {
  if (kind !== 'custom') {
    const its = inTable(kind, t.name);
    if (!its) return 'weighs';
    if (!its.does) return 'looks';
    return its.weighs === true || (input && its.weighs?.(input, was)) ? 'weighs' : 'changes';
  }
  const a = saysOf(t);
  if (a.readOnlyHint === true && a.destructiveHint !== true) return 'looks';
  if (a.readOnlyHint === true || a.destructiveHint !== false) return 'weighs';
  const names = [t.name, t.title, a.title, ...Object.keys(fieldsOf(t))].map(spaced).join(' \n ');
  return HEAVY.test(names) || HEAVY_SAID.test(String(t.description ?? '')) ? 'weighs' : 'changes';
}
/** Why agents can't have a tool, or ''. kind: a name in CHECKED, or 'custom'. */
export function barred(kind, t) {
  if (kind === 'custom') return '';
  const a = saysOf(t),
    its = inTable(kind, t.name);
  if (!its) return 'Hetu hasn’t checked it.';
  if (!its.does && (a.readOnlyHint === false || a.destructiveHint === true)) return 'It can change things.';
  const needs = Array.isArray(t.inputSchema?.required) ? t.inputSchema.required : [];
  return needs.some((f) => !Object.hasOwn(its.fields, f) && !Object.hasOwn(its.fixed ?? {}, f))
    ? 'It wants something Hetu hasn’t checked.'
    : '';
}
/** Whether nothing can be written into a tool: only yes or no, and one of a few words. */
export function wordless(t) {
  const s = t.inputSchema ?? {};
  // Anything a reader of the schema could overlook makes it a no.
  if (
    Object.keys(s).some(
      (k) => !['type', 'properties', 'required', 'additionalProperties', '$schema', 'title', 'description'].includes(k),
    )
  )
    return false;
  return Object.values(fieldsOf(t)).every(
    (f) =>
      f &&
      typeof f === 'object' &&
      (f.type === 'boolean' ||
        (Array.isArray(f.enum) &&
          f.enum.length > 0 &&
          f.enum.length <= 20 &&
          f.enum.every((x) => typeof x === 'string'))),
  );
}
/** Says to an agent why a value isn't passed on. */
function wontFit(k, f, app) {
  if (f.is === 'place') return `${k} has to be an id, or a link on ${app}’s own site.`;
  if (f.is === 'one') return `${k} has to be one of: ${f.of.join(', ')}.`;
  if (f.of)
    return `Hetu doesn’t pass that on in ${k}. It takes ${f.max ? `up to ${f.max}, each` : 'one'} with only these fields: ${Object.keys(f.of).join(', ')}.`;
  return `Hetu doesn’t pass on that value for ${k}.${f.is === 'text' ? ` It can have ${f.max} characters.` : ''}`;
}
/** What would be sent: { send }, or { no } in words for the agent. */
export function readInput(kind, t, input) {
  const no = (why) => ({ no: why });
  if (!input || typeof input !== 'object' || Array.isArray(input))
    return no('inputs has to be an object: a value for each of the tool’s fields, by name.');
  if (JSON.stringify(input).length > (inTable(kind, t.name)?.does ? MAX_CHANGE : MAX_INPUT))
    return no('That’s too much to put in.');
  const has = fieldsOf(t);
  if (kind === 'custom') {
    for (const [k, v] of Object.entries(input)) {
      if (!Object.hasOwn(has, k)) return no('One of those fields isn’t the tool’s. app_tools has its fields.');
      if (wordless(t) && !(has[k].type === 'boolean' ? typeof v === 'boolean' : has[k].enum.includes(v)))
        return no('One of those values isn’t one the tool takes.');
    }
    return { send: input };
  }
  const its = CHECKED[kind].tools[t.name];
  for (const [k, v] of Object.entries(input)) {
    if (!Object.hasOwn(its.fields, k) || !Object.hasOwn(has, k))
      return no(`Hetu passes on only these fields: ${Object.keys(its.fields).join(', ')}.`);
    if (!fits(v, its.fields[k], CHECKED[kind].hosts)) return no(wontFit(k, its.fields[k], CHECKED[kind].name));
  }
  const fixed = Object.fromEntries(Object.entries(its.fixed ?? {}).filter(([k]) => Object.hasOwn(has, k)));
  return { send: { ...input, ...fixed } };
}

/** call(app, tool, input, { signal, once }): asks the app, once it's let through. */
export function makeGate({ call }) {
  /**
   * app: { id, kind, reads }. tool: the app's own description of it now. on: Fran's switch for it, { stamp, free }, or null. yes: what Fran said yes to, from inputOf, or ''.
   * changer: this agent may change things there. wary: ask even for a tool that was let through. holds(changes): 'session', 'skip', 'yolo' or '', what stands in for a yes (app-sessions.js). was: what stands there before a change, whole, or ''.
   * most: how much of the answer is taken, when it isn't for an agent.
   * Answers { no }, { ask: input, does, hash } or { does, by, send, go }: go() asks the app, once.
   */
  function pass({
    app,
    tool,
    on,
    input,
    yes = '',
    changer = false,
    wary = false,
    holds = () => '',
    was = '',
    signal = null,
    most = undefined,
  }) {
    const NOT = { no: 'That isn’t a tool you may use. app_tools lists those that are.' };
    if (!on || !tool || on.stamp !== stampOf(tool, app.kind)) return NOT;
    if (barred(app.kind, tool)) return NOT;
    if (doesOf(app.kind, tool) !== 'looks') {
      if (!changer) return NOT;
      if (app.reads)
        return {
          no: 'Hetu’s sign-in to that app only reads. Fran can sign in for changes in Settings, under Connected apps.',
        };
    }
    const { send, no } = readInput(app.kind, tool, input);
    if (no) return { no };
    const does = doesOf(app.kind, tool, send, was),
      changes = does !== 'looks',
      hash = inputOf(app.id, on.stamp, send),
      open = !changes && (app.kind !== 'custom' || (on.free && wordless(tool) && !wary)),
      by = open ? 'open' : yes === hash ? 'once' : does === 'weighs' ? '' : holds(changes);
    if (!by) return { ask: send, does, hash };
    return {
      does,
      by,
      send,
      go: () => call(app, tool.name, send, { signal, once: changes, ...(most ? { most } : {}) }),
    };
  }
  return { pass };
}
