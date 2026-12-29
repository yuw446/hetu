// Asking an AI for the outputs of a card (given-outputs.js) in its own strict format, which holds it to that shape as it writes. One that has none, or turns it down, is asked
// in words. Either way the answer comes out as the same Markdown. No page in here: the server uses it, and the open board (local-ai.js).
import { askFilling, askGiving, readFilled, schemaOf } from './given-outputs.js';

/** How each format of minds.js takes a JSON Schema: what it adds to the body of a request. */
const STRICT = {
  // https://platform.claude.com/docs/en/build-with-claude/structured-outputs
  anthropic: (body, schema) => ({ output_config: { ...body.output_config, format: { type: 'json_schema', schema } } }),
  // https://developers.openai.com/api/docs/guides/structured-outputs
  openai: (_, schema) => ({ text: { format: { type: 'json_schema', name: 'answer', strict: true, schema } } }),
  // https://ai.google.dev/gemini-api/docs/generate-content/structured-output
  gemini: (body, schema) => ({
    generationConfig: {
      ...body.generationConfig,
      responseFormat: { text: { mimeType: 'APPLICATION_JSON', schema } },
    },
  }),
  // https://openrouter.ai/docs/guides/features/structured-outputs
  chat: (_, schema) => ({
    response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema } },
  }),
};
const loose = new Set(); // the models that turned a strict format down, until this program starts again
const keyOf = (mind) => `${mind.base} ${mind.model}`;
const NO = [400, 404, 422]; // how a maker says it can't take the request

/** The free text of an answer in fields, as it comes in: hear(more) → what that adds to it. */
export function listening() {
  let rest = '',
    began = false,
    held = '';
  return (more) => {
    rest += more;
    if (!began) {
      const m = /^\s*(?:```(?:json)?\s*)?\{\s*"answer"\s*:\s*"/.exec(rest);
      if (!m) return '';
      began = true;
      rest = rest.slice(m[0].length);
    }
    const whole = /^(?:[^"\\]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*/.exec(rest)[0];
    rest = rest.slice(whole.length); // from its closing quote on nothing matches any more
    let text = held;
    try {
      text += JSON.parse(`"${whole.replace(/[\n\r\t]/g, ' ')}"`);
    } catch {
      return '';
    }
    held = /[\ud800-\udbff]$/.test(text) ? text.at(-1) : ''; // half of a character: its other half is on its way
    return held ? text.slice(0, -1) : text;
  };
}
/** One way to ask for these outputs. */
function way(outputs, strict) {
  const hear = strict ? listening() : (t) => t;
  let raw = '',
    heard = '';
  return {
    strict,
    prompt: (p) => `${p}\n\n${strict ? askFilling(outputs) : askGiving(outputs)}`,
    request: (format, ask) =>
      strict ? { ...ask, body: { ...ask.body, ...STRICT[format](ask.body, schemaOf(outputs)) } } : ask,
    /** What came in → what of it to show. */
    hear: (text) => {
      raw += text;
      const more = hear(text);
      heard += more;
      return more;
    },
    /** All that came in, as Markdown. What broke off in the middle of its fields is only the text it got to. */
    whole: () => (strict ? (readFilled(raw, outputs) ?? (/^\s*(```|\{)/.test(raw) ? heard : raw)) : raw),
  };
}
/** Ask in the strict format if this AI has one, and in words when it turns that down, which costs nothing. ask(how) sends the request and throws an error with its status.
 *  Answers { r, how }: what came back, and the way it was asked. words: only in words, as for a card that uses tools. */
export async function inShape(mind, outputs, ask, words = false) {
  const key = keyOf(mind);
  if (!words && Object.hasOwn(STRICT, mind.format) && !loose.has(key)) {
    const how = way(outputs, true);
    try {
      return { r: await ask(how), how };
    } catch (err) {
      if (!NO.includes(err.status)) throw err;
    }
    const plain = way(outputs, false),
      r = await ask(plain);
    loose.add(key); // the same request without the format went through
    return { r, how: plain };
  }
  const how = way(outputs, false);
  return { r: await ask(how), how };
}
