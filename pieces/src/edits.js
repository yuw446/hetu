// Changing a passage of a note without sending the whole of it: for Claude's tools (tools.js), and for what Claude Code suggests in a Work chat of
// the desk (desk-notes.js, /desk/notes/<id>/edit). The edits are made on the note as it is at that moment, all of them or none, so what someone wrote
// elsewhere in it meanwhile stays.
import { Invalid, joinNote, splitNote } from './store.js';
import { plain, withPart } from './order.js';

export const MOST_EDITS = 40;
const BOX = /^(\s*(?:[-*+]|\d{1,9}[.)])\s+\[)([ xX])(\]\s+)(.*)$/,
  FENCE = /^\s{0,3}(`{3,}|~{3,})/,
  KINDS = ['old', 'add', 'tick'],
  FIELDS = ['old', 'new', 'add', 'after', 'before', 'at', 'tick', 'on'],
  ONE = 'Each edit is one of { old, new }, { add, after | before | at } or { tick, on }.';
const flat = (s) => s.replace(/\r\n?/g, '\n'),
  short = (s) => (s.length > 80 ? `${s.slice(0, 79)}…` : s);

/** The schema of a list of edits, for the tools that take one. */
export const EDITS = {
  type: 'array',
  minItems: 1,
  maxItems: MOST_EDITS,
  description:
    'Made in order, all or none. { old, new } puts new in place of old, a passage of the body that has to be there exactly once, to the letter (new: "" takes it out). { add } puts new lines in, with after or before a passage that is there once (as lines of their own, right after or before the line it’s on), or with at: "top" or "end" (as a paragraph of their own; left out, on the side where the note grows). { tick, on } ticks the box whose words are these, or clears it with on: false.',
  items: {
    type: 'object',
    properties: {
      old: { type: 'string' },
      new: { type: 'string' },
      add: { type: 'string', description: 'Markdown' },
      after: { type: 'string' },
      before: { type: 'string' },
      at: { type: 'string', enum: ['top', 'end'] },
      tick: { type: 'string', description: 'The words beside the box' },
      on: { type: 'boolean', description: 'Default true' },
    },
  },
};

/** Where a passage is: { from, to }. It has to be there exactly once. */
function placeOf(body, passage, no) {
  const text = flat(passage);
  if (!text.trim()) no('has an empty passage. Name one that’s in the note.');
  const from = body.indexOf(text);
  if (from < 0)
    no(
      `: “${short(text)}” isn’t in the note’s body like this. Read the note again and copy the passage to the letter.`,
    );
  if (body.indexOf(text, from + 1) >= 0)
    no(`: “${short(text)}” is in the note more than once. Take in more of the text round it.`);
  return { from, to: from + text.length };
}
/** The whole lines that a place is on. */
const linesAt = (body, { from, to }) => {
  const end = body.indexOf('\n', to);
  return { from: body.lastIndexOf('\n', from - 1) + 1, to: end < 0 ? body.length : end };
};
const lined = (s) => `\n${s}\n`;
/**
 * What it does to put text where a passage is, as whole lines before and after: { was, now, gone }. The lines before stand in the note once, and those
 * after take their place exactly, since it's what someone says yes to. A line that gets joined to the passage is in both. gone: no line is left there.
 */
function changeOf(body, at, text) {
  const from = body.lastIndexOf('\n', at.from - 1) + 1,
    next = body.indexOf('\n', at.to),
    to = next < 0 ? body.length : next,
    out = put(body, at, text),
    end = at.from + text.length;
  // Both end where a line does, so the next one isn't touched. It's shown all the same when the lines alone could be others in the note.
  if (body[at.to - 1] === '\n' && (!end || out[end - 1] === '\n')) {
    const was = body.slice(from, at.to - 1),
      all = lined(body),
      first = all.indexOf(lined(was));
    if (all.indexOf(lined(was), first + 1) < 0)
      return { out, was, now: out.slice(from, Math.max(from, end - 1)), gone: end === from };
  }
  // Whole lines that go take a line's end along, so that no empty line is left in a list.
  if (!text && at.from === from && at.to === to)
    return {
      out: next < 0 ? body.slice(0, Math.max(0, from - 1)) : put(body, { from, to: to + 1 }, ''),
      was: body.slice(from, to),
      now: '',
      gone: true,
    };
  return { out, was: body.slice(from, to), now: out.slice(from, to + text.length - (at.to - at.from)), gone: false };
}
const put = (body, { from, to }, text) => body.slice(0, from) + text + body.slice(to);

/** The one box with these words: its place among the lines. Whole words count before a part of them. */
function boxOf(lines, said, no) {
  const want = said.trim(),
    boxes = [];
  let open = '';
  lines.forEach((line, i) => {
    const f = FENCE.exec(line)?.[1];
    if (open) {
      if (f && f[0] === open[0] && f.length >= open.length) open = '';
    } else if (f) open = f;
    else if (BOX.test(line)) boxes.push({ i, words: BOX.exec(line)[4].trim() });
  });
  if (!want) no('needs the words beside the box.');
  const same = boxes.filter((b) => b.words === want),
    found = same.length ? same : boxes.filter((b) => b.words.includes(want));
  if (!found.length) no(`: no box in the note says “${short(want)}”.`);
  if (found.length > 1) no(`: ${found.length} boxes say “${short(want)}”. Give all the words beside the one you mean.`);
  return found[0].i;
}

function one(body, e, no, grow) {
  const kinds = KINDS.filter((k) => e?.[k] !== undefined);
  if (kinds.length !== 1 || Object.keys(e).some((k) => !FIELDS.includes(k))) no(`isn’t one Hetu knows. ${ONE}`);
  for (const k of ['old', 'new', 'add', 'after', 'before', 'tick'])
    if (e[k] !== undefined && typeof e[k] !== 'string') no(`: ${k} has to be text.`);
  if (kinds[0] === 'old') {
    if (e.new === undefined) no('needs new: what goes in place of old. "" takes it out.');
    const { out, was, now, gone } = changeOf(body, placeOf(body, e.old, no), flat(e.new));
    return { body: out, part: { do: 'change', was, now, ...(gone ? { gone } : {}) } };
  }
  if (kinds[0] === 'tick') {
    if (e.on !== undefined && typeof e.on !== 'boolean') no(': on is true or false.');
    const lines = body.split('\n'),
      i = boxOf(lines, e.tick, no),
      [, head, , mid, words] = BOX.exec(lines[i]),
      on = e.on !== false;
    lines[i] = `${head}${on ? 'x' : ' '}${mid}${words}`;
    return { body: lines.join('\n'), part: { do: on ? 'tick' : 'clear', now: words } };
  }
  const text = plain(e.add),
    where = ['after', 'before', 'at'].filter((k) => e[k] !== undefined);
  if (!text.trim()) no('has nothing to add.');
  if (where.length > 1) no('takes one place: after, before or at.');
  if (e.at !== undefined && !['top', 'end'].includes(e.at)) no(': at is "top" or "end".');
  if (e.after === undefined && e.before === undefined) {
    const top = e.at ? e.at === 'top' : grow.newest;
    return { body: withPart(body, grow.bodies, text, top), part: { do: 'add', at: top ? 'top' : 'end', now: text } };
  }
  // Without the line's end, so that the line that's shown beside it is in the note once.
  const by = flat(e.after ?? e.before).trim(),
    row = linesAt(body, placeOf(body, by, no)),
    beside = body.slice(row.from, row.to),
    side = e.after === undefined ? 'before' : 'after';
  return {
    body:
      side === 'after'
        ? put(body, { from: row.to, to: row.to }, `\n${text}`)
        : put(body, { from: row.from, to: row.from }, `${text}\n`),
    part: { do: 'add', at: side, beside, now: text },
  };
}

/**
 * A note's text with the edits made: { text, parts }. parts say what each does, in whole lines: { do: 'change', was, now, gone }, { do: 'add', at, beside, now },
 * { do: 'tick' | 'clear', now } or { do: 'title', was, now }. Throws Invalid, and then nothing was changed.
 * bodies: the note's versions, oldest first, which say what in it is its heading (order.js).
 */
export function edited(content, { title, edits }, { newest = false, bodies = [] } = {}) {
  const cur = splitNote(content),
    parts = [];
  if (title !== undefined && (typeof title !== 'string' || !title.trim()))
    throw new Invalid('A note needs a title. Nothing was changed.');
  if (edits !== undefined && !Array.isArray(edits)) throw new Invalid(`edits is a list. ${ONE} Nothing was changed.`);
  if (!edits?.length && title === undefined) throw new Invalid(`Say what to change. ${ONE}`);
  if (edits?.length > MOST_EDITS) throw new Invalid(`At most ${MOST_EDITS} edits at a time. Nothing was changed.`);
  let body = cur.body.trimEnd();
  const name = title?.replace(/\s+/g, ' ').trim(); // as joinNote keeps it
  if (title !== undefined && name !== cur.title) parts.push({ do: 'title', was: cur.title, now: name });
  (edits || []).forEach((e, i) => {
    const no = (why) => {
      throw new Invalid(`Edit ${i + 1}${why.startsWith(':') ? '' : ' '}${why} Nothing was changed.`);
    };
    const r = one(body, e, no, { newest, bodies });
    if (r.body !== body) parts.push(r.part);
    body = r.body;
  });
  return { text: parts.length ? joinNote(title ?? cur.title, body) : content, parts };
}
