// What an AI's tokens cost, and reading how many an answer used. The server counts with it (src/agents/usage.js), and so does the open
// board, where the AI is asked from the browser (local-ai.js).

// Dollars for a million tokens: [in, out, read from the cache], from https://platform.claude.com/docs/en/about-claude/pricing,
// December 2026. Writing to the cache costs 1.25 times "in", or twice as much to keep it an hour. What Anthropic charges is
// in its Console: this is an estimate.
const PRICES = {
  'fable-5-2': [8, 40, 0.2],
  'mythos-5-2': [8, 40, 0.2],
  'fable-5-1': [10, 50, 0.25],
  'mythos-5-1': [10, 50, 0.25],
  'fable-5': [10, 50, 1],
  'mythos-5': [10, 50, 1],
  'opus-5-6': [4, 20, 0.2],
  'opus-5-5': [4, 20, 0.2],
  'opus-5': [5, 25, 0.5],
  'opus-4-8': [5, 25, 0.5],
  'opus-4-7': [5, 25, 0.5],
  'opus-4-6': [5, 25, 0.5],
  'opus-4-5': [5, 25, 0.5],
  'sonnet-5-6': [2, 10, 0.1],
  'sonnet-5-5': [2, 10, 0.1],
  'sonnet-5': [2, 10, 0.2],
  'sonnet-4-6': [3, 15, 0.3],
  'sonnet-4-5': [3, 15, 0.3],
  'haiku-5-5': [0.1, 0.5, 0.01],
  'haiku-4-5': [1, 5, 0.1],
};
// The same for other AIs, from https://developers.openai.com/api/docs/pricing and https://ai.google.dev/gemini-api/docs/pricing,
// December 2026. OpenAI's cache writes cost 1.25 times "in". Google doubles 3.8 Flash on January 1, 2027.
const OTHERS = {
  'gpt-6.3-astra': [8, 40, 0.4],
  'gpt-6.2-astra': [8, 40, 0.4],
  'gpt-6-astra': [10, 50, 1],
  'gpt-6.2-sol': [2, 10, 0.1],
  'gpt-6.1-sol': [2, 10, 0.1],
  'gpt-6-sol': [2, 10, 0.2],
  'gpt-6.1-terra': [1, 5, 0.05],
  'gpt-6-luna': [0.1, 0.5, 0.01],
  'gemini-3.5-flash': [1.5, 9, 0.15],
  'gemini-3.1-flash-lite': [0.25, 1.5, 0.025],
};
const otherPrice = (name, at) =>
  name === 'gemini-3.8-flash'
    ? at < Date.UTC(2027, 0, 1)
      ? [0.75, 3.75, 0.075]
      : [1.5, 7.5, 0.15]
    : Object.hasOwn(OTHERS, name)
      ? OTHERS[name]
      : null;
const LONG = { 'haiku-5-5': [100_000, [0.5, 2.5, 0.05]] }; // dearer once a prompt is longer than that
/** What a model costs, [in, out, read from the cache] for a million tokens, or null when it has no price here. */
export const priceOf = (model) => (Object.hasOwn(PRICES, plain(model)) ? PRICES[plain(model)] : null);
const SEARCH = 0.01; // dollars for one web search

const count = (v) => (Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
/** A model's name without "claude-" and the date some carry. */
export const plain = (model) =>
  String(model || '')
    .replace(/^claude-/, '')
    .replace(/-\d{8}$/, '')
    .slice(0, 60);

/** One "usage" from the API, as { model, in, out, cost }: in counts what came from the cache too. cost is null for a model without a price here. */
function oneUse(model, u) {
  const read = count(u.cache_read_input_tokens),
    write = count(u.cache_creation_input_tokens),
    hour = Math.min(write, count(u.cache_creation?.ephemeral_1h_input_tokens));
  const fresh = count(u.input_tokens),
    all = fresh + read + write,
    out = count(u.output_tokens),
    name = plain(model);
  const price =
    Object.hasOwn(LONG, name) && all > LONG[name][0]
      ? LONG[name][1]
      : Object.hasOwn(PRICES, name)
        ? PRICES[name]
        : null;
  const cost =
    price &&
    (((fresh + 1.25 * (write - hour) + 2 * hour) * price[0] + read * price[2] + out * price[1]) / 1e6) *
      (u.speed === 'fast' ? 2 : 1) +
      SEARCH * count(u.server_tool_use?.web_search_requests);
  return { model: name, in: all, out, cost };
}
/** What an answer from another AI used, as oneUse() gives it. all: tokens in, those read from (read) and written to (write) its cache included. */
export function priced(model, { all, read, write, out }, at = Date.now()) {
  const name = String(model || '')
      .replace(/-\d{4}-\d{2}-\d{2}$/, '')
      .slice(0, 60),
    price = otherPrice(name, at),
    n = { all: count(all), read: count(read), write: count(write), out: count(out) };
  if (!n.all && !n.out) return [];
  return [
    {
      model: name,
      in: n.all,
      out: n.out,
      cost:
        price &&
        ((Math.max(0, n.all - n.read - n.write) + 1.25 * n.write) * price[0] + n.read * price[2] + n.out * price[1]) /
          1e6,
    },
  ];
}
const NEWEST = { opus: 'opus-5-6', sonnet: 'sonnet-5-6', haiku: 'haiku-5-5' };
/** About what an answer from a Claude plan would have cost with an API key. The program there says only "Opus", so it's the newest one's price. 0 when it isn't known. */
export function ifMetered(name, { in: all, out }) {
  const family = /\b(opus|sonnet|haiku)\b/i.exec(String(name || ''))?.[1].toLowerCase();
  return family ? oneUse(NEWEST[family], { input_tokens: all, output_tokens: out }).cost : 0;
}
/** What one answer from the API used, for each model that worked on it: a request another model took over has a part for each. */
export function usesOf(model, usage) {
  if (!usage || typeof usage !== 'object') return [];
  const parts = (Array.isArray(usage.iterations) ? usage.iterations : []).filter((x) => x && typeof x === 'object');
  const uses = parts.length
    ? parts.map((x) => oneUse(x.model || model, { speed: usage.speed, ...x }))
    : [oneUse(model, usage)];
  if (parts.length) {
    const n = count(usage.server_tool_use?.web_search_requests);
    if (n && uses[0].cost !== null) uses[0].cost += SEARCH * n;
  }
  return uses.filter((x) => x.in || x.out);
}
/** Adds up a streamed answer, event by event: note(event), then uses(). model: the one that was asked, until the answer names its own. */
export function tally(model = '') {
  let usage = null;
  return {
    note(ev) {
      if (ev?.type === 'message_start') {
        model = ev.message?.model || model;
        usage = { ...ev.message?.usage };
      }
      // Each of these carries the whole so far, not what was added; what it leaves out stays as it was.
      else if (ev?.type === 'message_delta' && ev.usage)
        usage = {
          ...usage,
          ...Object.fromEntries(Object.entries(ev.usage).filter(([, v]) => v !== null && v !== undefined)),
        };
    },
    uses: () => usesOf(model, usage),
  };
}
