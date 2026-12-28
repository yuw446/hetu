import { askIn, canAsk } from '../agents/ask-chat.js';

// What went wrong in a custom card's code, told without the code's own words. An error's message can quote what someone typed or
// what a cord brought, and the code may be a stranger's. So where nobody asked to read it, only one of the kinds below and the
// line are said, and the agent reads the rest with artifact_get.
const NAMED = [
  'TypeError',
  'ReferenceError',
  'SyntaxError',
  'RangeError',
  'URIError',
  'EvalError',
  'AggregateError',
  'DOMException',
];
const KINDS = {
  error: 'an error',
  blocked: 'it tried to reach the network by itself',
  drawing: 'it asks for an icon that Hetu doesn’t have',
  sent: 'it gave out something that its outlet doesn’t take, or saved too much',
  slow: 'it didn’t finish starting, so its code may never end',
};
export const GRABBED =
  'It took the keyboard again and again without being pressed, so it was stopped. Call focus() only after a press or a key in the card.';
export const LOST =
  'It lost its WebGL context twice in ten minutes, so it was stopped. The browser’s graphics may have failed while it started or drew. Compile few and short shaders, without waiting for each, and draw less.';
export const SLOW = 'The card didn’t finish starting within 12 seconds. Its code may never end.';

/** Every kind of problem there is. */
export const WHATS = [...NAMED, ...Object.keys(KINDS)];

/** Firefox's own slip, not the card's: made-frame.js says why, and sends none any more. Some were kept from before. */
export const isStray = (text) => /^Error: Permission denied to access property "?[\w.]+"?$/.test(text);

/** { kind, line } of a problem as the card or the desk put it (made-frame.js, made.js). line: 0 when it isn't known. */
export function kindOfProblem(text) {
  const t = String(text),
    name = /^(\w+):/.exec(t)?.[1];
  const kind =
    t === SLOW
      ? 'slow'
      : t.startsWith('Blocked: ')
        ? 'blocked'
        : t.startsWith('There’s no icon') || t.startsWith("There's no icon")
          ? 'drawing'
          : /^hetu\.(send|save): /.test(t)
            ? 'sent'
            : NAMED.includes(name)
              ? name
              : 'error';
  return { kind, line: Number(/ \(line (\d{1,6}) of the code\)$/.exec(t)?.[1] || 0) };
}
/** "TypeError at line 12". Nothing else can come out of here, whatever goes in. */
export const inShort = ({ kind, line }) =>
  `${NAMED.includes(kind) ? kind : Object.hasOwn(KINDS, kind) ? KINDS[kind] : KINDS.error}${Number.isInteger(line) && line > 0 ? ` at line ${line}` : ''}`;

/** What stands ready in a broken card's chat. Like what's copied, it goes as their own words, so the card's own are left out. An agent there reads them with the card. */
export const inChat = (problem) =>
  `This card has a problem: ${inShort({ kind: kindOfProblem(problem).kind })}. Tell me what’s wrong, and fix it.`;
/** The same when what the card with this id gives it has changed its shape. */
export const twoInChat = (from) =>
  `What [[card:${from}]] gives this card isn’t shaped as before. Tell me what no longer fits, and fix it.`;
/** Several at once, for the board's chat. all: [{ card, problem }, or { from, to: [ids] }]. */
export const manyInChat = (all) =>
  [
    ...all.map((x) =>
      x.from
        ? `What [[card:${x.from}]] gives ${x.to.map((id) => `[[card:${id}]]`).join(', ')} isn’t shaped as before.`
        : `[[card:${x.card}]] has a problem: ${inShort({ kind: kindOfProblem(x.problem).kind })}.`,
    ),
    'Tell me what’s wrong, and fix it.',
  ].join('\n');

/** What Fran pastes to an agent about a broken card, where it has no chat. It becomes their own words there, so it has nothing that an agent or the code wrote: not
 *  the error's words, not the line it claims, and not the card's name. */
export const toAgent = ({ artifact, version, problem }) =>
  `One of my Hetu cards has a problem: ${inShort({ kind: kindOfProblem(problem).kind })} (artifact ${artifact}, version ${version}). Read it with artifact_get, tell me what’s wrong, and fix it.`;

/** The same when what one card gives another has changed its shape (made-fits.js). It names nothing that's in the data. */
export const twoToAgent = ({ from, version, to }) =>
  `What one of my Hetu cards gives another isn’t shaped as before: from artifact ${from}, version ${version}, into artifact ${to}. Read both with artifact_get, tell me what no longer fits, and fix it.`;

export const ASK = 'Ask in chat',
  COPY = 'Copy for your agent';
/** The button that opens the chat of a card, or of the board with card '', with these words ready. say(), words(): what goes there and what's copied where there's no chat, as it is at the press. before(): done first. */
export function askButton(el, { card, say, words, before = null, copy = COPY }, kind = null) {
  if (canAsk(card))
    return el(
      'button',
      {
        type: 'button',
        class: kind,
        title: `Opens the ${card ? 'card' : 'board'}’s chat with a message ready to send`,
        onclick: () => {
          before?.();
          askIn(card, say(), !!before);
        },
      },
      ASK,
    );
  let later = 0;
  const b = el(
    'button',
    {
      type: 'button',
      class: kind,
      title: 'Copy what to paste to your agent',
      onclick: async () => {
        let done = 'Copied';
        b.style.minWidth = `${b.offsetWidth}px`; // so nothing moves as its word changes
        try {
          await navigator.clipboard.writeText(words());
        } catch {
          done = 'Couldn’t copy';
        }
        b.textContent = done;
        clearTimeout(later);
        later = setTimeout(() => {
          b.textContent = copy;
        }, 1500);
      },
    },
    copy,
  );
  return b;
}

/** Where a card broke, from fixed lists, so that nothing a page sends gets further than one of these words. */
const DEVICES = ['iPhone', 'iPad', 'Android', 'Mac', 'Windows', 'Linux'],
  BROWSERS = ['Firefox', 'Edge', 'Chrome', 'Safari'];
/** { device, browser } of this page. An iPad says it's a Mac, but only an iPad is touched. */
export function placeHere({ userAgent: a = '', maxTouchPoints: touch = 0 } = globalThis.navigator || {}) {
  return {
    device: /iPhone/.test(a)
      ? 'iPhone'
      : /iPad/.test(a) || (/Macintosh/.test(a) && touch > 1)
        ? 'iPad'
        : /Android/.test(a)
          ? 'Android'
          : /Macintosh/.test(a)
            ? 'Mac'
            : /Windows/.test(a)
              ? 'Windows'
              : 'Linux',
    browser: /Firefox\/|FxiOS/.test(a)
      ? 'Firefox'
      : /Edg(e|A|iOS)?\//.test(a)
        ? 'Edge'
        : /Chrom(e|ium)\/|CriOS/.test(a)
          ? 'Chrome'
          : 'Safari',
  };
}
/** "iPhone, Safari (WebKit)", or ''. Every browser on an iPhone or iPad runs on WebKit. */
export function placeWords(at) {
  const device = DEVICES.find((x) => x === at?.device),
    browser = BROWSERS.find((x) => x === at?.browser);
  if (!device || !browser) return '';
  return `${device}, ${browser} (${/^iP/.test(device) || browser === 'Safari' ? 'WebKit' : browser === 'Firefox' ? 'Gecko' : 'Blink'})`;
}
