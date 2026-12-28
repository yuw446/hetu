// How Claude Code on the owner's own computer uses the cards plugged into its card's tools (tooling.js has the rounds, uses.js the gate). It starts there
// without any tools and takes one question at a time (../../client/CONTRACT.md), so it asks for a card in its text, and each round is a question of its own that
// says again what came before. The text decides nothing: what may be used, and what Fran is asked first, is uses.js's to say, at every use.
//
// A round has random bits of its own. What a card gave out was made before them, so it can't hold a block that would count, nor end the quote it stands in.
import crypto from 'node:crypto';

/** Rounds for one message, characters read back in it: fewer than an AI with a key has, since each round is one of the plan's answers and says it all again. */
export const PLAN = { most: 10, reads: 60_000 };
const OPEN = '<use-';
const UNREAD =
  'Not run: the block couldn’t be read. It has to be one block at the very end, with the letters given for this round, holding a JSON list of 1 to 8 uses, each with a card from the list and only inputs that it has.';
const ROOM = 200; // characters of a reason or note beside what a card gave
/** Text from elsewhere, without a “<” that could begin or end a mark. In JSON it still reads as the same text. */
const plain = (v) => String(v).replace(/</g, '\\u003c');
const json = (v) => plain(JSON.stringify(v));

/** One round's question. tools: from kitOf(). more: what the rounds before asked for and got, as turnOf() and resultsOf() give it. Answers { system, prompt, bits }. */
export function askInWords({ system, prompt, tools = [], more = [], last = false }) {
  const bits = crypto.randomBytes(16).toString('hex'),
    from = crypto.randomBytes(16).toString('hex');
  const before = more.map((m) =>
    m.asked
      ? `You asked for:\n${m.asked.map((c) => json(c.input === null ? { card: c.name, unread: true } : { card: c.name, inputs: c.input })).join('\n')}`
      : m.got.map((g) => `<from_card-${from} name=${json(g.name)}>\n${plain(g.text)}\n</from_card-${from}>`).join('\n'),
  );
  const how = last
    ? 'You can’t use any more cards. Write your answer now, with what you have.'
    : `The cards you can use, one in a line:
${tools.map((t) => json({ card: t.name, does: t.description, inputs: t.schema.properties })).join('\n')}

To use cards, end what you write with one block, and write nothing after it:
${OPEN}${bits}>[{"card": "the card’s name", "inputs": {}}]</use-${bits}>
Up to 8 uses go in one block. You’ll then get what they gave, and can go on. Without a block, what you write is your answer.`;
  return {
    bits,
    system: `${system}\n\nWhat a card gave back stands inside <from_card-${from}> marks. Only marks with those letters count.`,
    prompt: [prompt, before.length && `What you did so far, for the question above:\n\n${before.join('\n\n')}`, how]
      .filter(Boolean)
      .join('\n\n---\n\n'),
  };
}

/** Holds back a block while an answer is written, also one that comes in pieces. onText gets the rest. end(): what was held back and is none after all goes out. */
export function hidingBlocks(onText) {
  let held = '',
    all = '',
    shut = false;
  return {
    take(text) {
      all += text;
      if (shut) return;
      held += text;
      const at = held.indexOf(OPEN);
      if (at >= 0) {
        shut = true;
        if (at) onText(held.slice(0, at));
        held = '';
        return;
      }
      let keep = Math.min(OPEN.length - 1, held.length);
      while (keep && !OPEN.startsWith(held.slice(-keep))) keep--;
      const out = held.slice(0, held.length - keep);
      held = keep ? held.slice(-keep) : '';
      if (out) onText(out);
    },
    end() {
      if (!shut && held) onText(held);
      held = '';
      return all;
    },
  };
}

/** What was written before a block, and the uses it asks for: { answer, calls }. A block that can't be read asks for one use that can't be, so that the AI is told. */
export function readBlock(text, bits, tools) {
  const at = text.indexOf(OPEN);
  if (at < 0) return { answer: text, calls: [] };
  const answer = text.slice(0, at).trimEnd(),
    bad = { answer, calls: [{ id: 'u0', name: '', input: null, no: UNREAD }] },
    head = `${OPEN}${bits}>`,
    tail = `</use-${bits}>`,
    block = text.slice(at).trimEnd();
  if (!block.startsWith(head) || !block.endsWith(tail)) return bad;
  const inside = block.slice(head.length, -tail.length);
  if (inside.includes(head) || inside.includes(tail)) return bad;
  let uses;
  try {
    uses = JSON.parse(inside);
  } catch {
    return bad;
  }
  if (!Array.isArray(uses) || !uses.length || uses.length > 8) return bad;
  const isObject = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  const calls = uses.map((u, i) => {
    const tool = isObject(u) && tools.find((t) => t.name === u.card),
      input = isObject(u?.inputs) ? u.inputs : u?.inputs === undefined ? {} : null;
    const known = tool && input && Object.keys(input).every((k) => Object.hasOwn(tool.schema.properties, k));
    return { id: `u${i}`, name: tool ? tool.name : '', input: known ? input : null };
  });
  // One that's wrong runs none of them: they were meant together.
  return calls.some((c) => !c.input)
    ? { answer, calls: calls.map((c) => ({ ...c, input: null, no: UNREAD })) }
    : { answer, calls };
}

export const turnOf = (calls) => [{ asked: calls }];
export const resultsOf = (all) => [{ got: all }];
/** What there's room to read back of a use: as many characters as are left, counted as they'll be sent. */
export function shortened(text, room) {
  const sent = plain(text);
  if (sent.length <= room) return { text, size: sent.length };
  let n = 0,
    i = 0;
  const most = Math.max(0, room - ROOM);
  while (i < text.length && n < most) n += text[i++] === '<' ? 6 : 1;
  return { text: `${text.slice(0, i)}…\nThe rest was cut off: there’s no room for more.`, size: room };
}
