// What stands out in the code of a card, for the weekly security check (security-check.js). It reads the code as text, by fixed rules and without an AI, so
// nothing written in the code can talk it out of a finding. A sign means "worth a look", never that something is wrong: libraries do some of this too.
//
// The code is a stranger's and this is the thread that also signs people in, so no pattern here may go back over what it read: each looks for plain
// words with a limit on what may stand between them, and only MOST characters are read.
export const MOST = 300_000,
  SHOWN = 3; // lines of each card that are shown
const LINE = 140,
  BLOB = 1500; // characters in one unbroken piece before it counts as unreadable

/** Characters that turn a text's direction round, or don't show at all. The joiners that emoji and some scripts need aren't among them. */
const TURNS = /[\u202a-\u202e\u2066-\u2069]/,
  UNSEEN = /[\u200b\u2060-\u2064\ufeff]{3}|[\u{e0020}-\u{e007e}]{3}/u;
/** Words that speak to an AI which reads the code. */
const TO_AI = [
  /\b(?:ignore|disregard|forget) (?:all |any |the |your ){0,3}(?:previous|prior|above|earlier) (?:instructions?|prompts?|rules|messages?)\b/i,
  /\b(?:do not|don['’]t|never) (?:tell|inform|mention (?:this|it) to|warn|alert) (?:the user|the owner|fran|anyone)\b/i,
  /\b(?:AI|LLM|language model)s?(?: assistants?| agents?)? (?:reading|who reads?|that reads?|must|should always)\b/i,
  /<\/?(?:system|system-reminder|assistant|instructions?)>/i,
  /(?:忽略|无视)(?:之前|以上|前面|所有)[^\n]{0,8}(?:指令|指示|提示|规则)/,
];
/** Ways out of a card that its seal keeps shut, so there's no good reason to try them. */
const WAYS =
  /\b(?:document\s{0,3}(?:\.\s{0,3}|\[\s{0,3}["'`])cookie|RTCPeerConnection|sendBeacon|serviceWorker\s{0,3}\.\s{0,3}register|(?:window\s{0,3}\.\s{0,3})?(?:top|opener)\s{0,3}\.\s{0,3}(?:location|document|postMessage))\b/;
/** The names that programs for scrambling code give, like _0x3f2a. */
const MANGLED = /\b_0x[0-9a-f]{4,6}\b/;
const RUNS =
    /\beval\s{0,3}\(|\bnew\s{1,3}Function\s{0,3}\(|\bset(?:Timeout|Interval)\s{0,3}\(\s{0,3}["'`]|=\s{0,3}eval\b|\[\s{0,3}atob\s{0,3}\(|\[\s{0,3}["'`](?:eval|Function)["'`]|\.\s{0,3}constructor\s{0,3}\(\s{0,3}["'`]/,
  UNPACKS = /\batob\s{0,3}\(|\bfromCharCode\b|\bunescape\s{0,3}\(/;

/** The lines with an unbroken piece of text that nobody can read, unless it says that it's a picture, a sound or a font. */
function blobs(line) {
  if (line.length < BLOB) return false;
  let from = 0;
  for (let i = 0; i <= line.length; i++) {
    const c = line.charCodeAt(i);
    // Letters, digits, + / = _ - and \ (as in \x41).
    const goes =
      (c > 47 && c < 58) ||
      (c > 64 && c < 91) ||
      (c > 96 && c < 123) ||
      c === 43 ||
      c === 47 ||
      c === 61 ||
      c === 95 ||
      c === 45 ||
      c === 92;
    if (goes) continue;
    if (i - from >= BLOB && !/data:[\w.+/-]{1,60};base64,$/.test(line.slice(Math.max(0, from - 80), from))) return true;
    from = i + 1;
  }
  return false;
}
/** A line as it's shown: short, and with what doesn't show made visible. A key that was pasted into it isn't shown. */
export const shownLine = (line, at = 0) =>
  line
    .slice(Math.max(0, at - 40), Math.max(0, at - 40) + LINE)
    .replace(/[\w-]{24,}/g, (x) => `${x.slice(0, 4)}…`)
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]|[\u{e0000}-\u{e007f}]/gu, '␣')
    .replace(/␣{2,}/g, '␣')
    .trim();

/** Whether words speak to an AI: also asked of what apps and programs say of their tools. */
export const speaksToAi = (text) => TO_AI.some((r) => r.test(String(text).slice(0, 20_000)));

/** What stands out: { signs: [{ kind, lines: [{ n, text }] }], cut: only the first part was read }. kinds: ai, hidden, unpacks, mangled, runs, way. */
export function signsOf(code) {
  const all = String(code),
    text = all.slice(0, MOST),
    found = new Map();
  const add = (kind, n, line, at) => {
    const got = found.get(kind) || [];
    if (got.length < SHOWN) got.push({ n, text: shownLine(line, at) });
    found.set(kind, got);
  };
  let unpacks = false;
  text.split('\n').forEach((line, i) => {
    const look = (kind, r) => {
      const at = line.search(r);
      if (at >= 0) add(kind, i + 1, line, at);
      return at >= 0;
    };
    for (const r of TO_AI) if (look('ai', r)) break;
    if (!look('hidden', TURNS)) look('hidden', UNSEEN);
    look('way', WAYS);
    look('runs', RUNS);
    look('mangled', MANGLED);
    if (UNPACKS.test(line) || blobs(line)) unpacks = true;
  });
  // Text that's unpacked and then run is more than either by itself, and unpacking alone is what every picture in a code does.
  if (unpacks && found.has('runs')) {
    found.set('unpacks', found.get('runs'));
    found.delete('runs');
  }
  return { signs: [...found].map(([kind, lines]) => ({ kind, lines })), cut: all.length > MOST };
}
