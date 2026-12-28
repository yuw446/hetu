// "What changes" in the window for websites (site.js): what the next Update does to the page that's online, in the words people see on the cards.
// The server tells the two apart (src/cards/site-changes.js); this puts it into words, a part for each card, and site-rows.js shows them.
// A value a card keeps with no word for it on the card, like the number a pattern starts from, is only counted, and can be read in the lines below.
import { LEAVING } from '../cards/leaving-rules.js';
import { KEY, nameOf } from '../cards/shape-rules.js';
import { changes as linesApart } from '../custom/difference.js';

const FEW = 8, // settings told of one by one; the rest are in the lines below them
  LOOKED = 4 * FEW, // looked at for those, since several can read the same. Finding a word goes through the card's whole code
  WIDE = 400, // characters of a line shown
  LONG = 80,
  MOST = 4, // things a row names, folded
  LINES = 400; // of a comparison, shown at most
const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const asJson = (t) => {
  try {
    const v = JSON.parse(t);
    return v && typeof v === 'object' ? v : undefined;
  } catch {
    return undefined;
  }
};
/** dotSize, dot-size → Dot size */
const spaced = (key) => {
  const s = key
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/[-_]+/g, ' ')
    .trim()
    .toLowerCase();
  return s ? s[0].toUpperCase() + s.slice(1) : key;
};

/** Where two saved values differ: [{ path, was, now }], with among for one in a list of numbers. Lists of the same length are gone through, others count as one. */
export function leaves(was, now, path = [], among = false) {
  if (JSON.stringify(was) === JSON.stringify(now)) return [];
  if (path[0] === KEY && path.length < 3) [was, now] = [was ?? {}, now ?? {}]; // the first value of a shape, or its last one gone: it's told by its name
  const lists = Array.isArray(was) && Array.isArray(now) && was.length === now.length;
  if (path.length < 6 && (lists || (isMap(was) && isMap(now))))
    return [...new Set([...Object.keys(was), ...Object.keys(now)])].flatMap((k) =>
      leaves(was[k], now[k], [...path, k], lists && [...was, ...now].some((x) => typeof x === 'number')),
    );
  return [{ path, was, now, ...(among ? { among } : {}) }];
}

/** The words a card's own code has for a setting. The code is only read, never run: a parsed document runs no script and loads nothing. */
export function wordsOf(code) {
  const doc = new DOMParser().parseFromString(code || '', 'text/html');
  for (const n of doc.querySelectorAll('script, style')) n.remove();
  const own = new Map(
    [
      ...String(code || '').matchAll(
        /hetu\.control\(\s*(['"])([\w-]+)\1\s*,\s*\{[^}]{0,300}?\blabel:\s*(['"])(.{0,80}?)\3/g,
      ),
    ].map((m) => [m[2], m[4]]),
  );
  const fields = new Set();
  for (const f of doc.querySelectorAll('input, select, textarea'))
    for (const k of [f.id, f.id.replace(/-of$/, ''), f.name, f.dataset.key]) if (k) fields.add(k);
  const keyOf = (path) => String(path.findLast((k) => !/^\d+$/.test(k)) ?? '');
  const found = new Map();
  const field = (key) => {
    if (!found.has(key)) found.set(key, find(CSS.escape(key)));
    return found.get(key);
  };
  const find = (k) =>
    doc.querySelector(
      [`#${k}`, `[name="${k}"]`, `[data-key="${k}"]`, `#${k}-of`]
        .map((s) => `:is(input, select, textarea)${s}`)
        .join(', '),
    );
  const label = (f) => {
    const l = (f.id && doc.querySelector(`label[for="${CSS.escape(f.id)}"]`)) || f.closest('label');
    if (!l) return f.getAttribute('aria-label') || '';
    const copy = l.cloneNode(true);
    for (const n of copy.querySelectorAll('input, select, textarea, output, button')) n.remove();
    return copy.textContent.replace(/\s+/g, ' ').trim();
  };
  return {
    /** Whether the card shows this setting: it has a control for it. */
    known: (path) => fields.has(keyOf(path)) || own.has(keyOf(path)),
    name: (path) => {
      const key = keyOf(path),
        f = key && field(key);
      const said = (f && label(f)) || own.get(key) || spaced(key) || 'What it saved';
      return path[0] === KEY && path.length > 2 ? `${said}, ${nameOf(path[1])}` : said;
    },
    value: (path, v) => {
      const f = field(String(path.at(-1) ?? ''));
      if (f?.tagName !== 'SELECT') return null;
      return [...f.options].find((o) => o.value === String(v))?.textContent.trim() || null;
    },
  };
}
/** Whether a value holds words, which people may read, and not only numbers, colours and marks. */
const hasWords = (v) =>
  typeof v === 'string'
    ? v.length > 3 && !/^(#[\da-f]{3,8}|[-+.\d\s,%]+)$/i.test(v)
    : !!v && typeof v === 'object' && Object.values(v).some(hasWords);
/** A value in a few characters, or null when it doesn't fit in them. */
export function short(v) {
  if (v === undefined || v === null || v === '') return 'nothing';
  if (v === true) return 'on';
  if (v === false) return 'off';
  if (typeof v === 'number') return String(Math.round(v * 1000) / 1000);
  return typeof v === 'string' && v.length <= LONG && !v.includes('\n') ? v : null;
}

/** Where to start showing a long line: a little before it differs from the one it takes the place of. */
const startOf = (t, other) => {
  if (t.length <= WIDE || other === undefined) return 0;
  let i = 0;
  while (i < t.length && t[i] === other[i]) i++;
  return i < WIDE / 2 ? 0 : Math.max(0, i - 40);
};

/** What differs: { say, parts: [{ card, name, sum, kids }] }. c: the server's `changes`. sum: in a few words each; kids: all of it, as elements. */
export function siteDiff({ el }, c) {
  const from = (name, was, now) =>
    was === null || now === null
      ? el('li', {}, el('b', {}, name), ' changed')
      : el('li', {}, el('b', {}, name), ' from ', el('del', {}, was), ' to ', el('ins', {}, now));
  const line = (...kids) => el('li', {}, ...kids);
  const lines = (label, was, now, open = false) => {
    const a = was.split('\n'),
      b = now.split('\n'),
      rows = [],
      row = (sign, t, start = 0) => {
        const n = el(
          'p',
          { class: sign === '−' ? 'line-out' : sign === '+' ? 'line-in' : null },
          el('i', {}, sign),
          `${start ? '…' : ''}${t.slice(start, start + WIDE)}${t.length > start + WIDE ? '…' : ''}`,
        );
        rows.push(n);
      };
    let at = 0;
    for (const x of linesApart(a, b)) {
      const lead = Math.max(at, x.from - 2);
      if (lead > at) row(' ', '⋯');
      for (const t of a.slice(lead, x.from)) row(' ', t);
      const gone = a.slice(x.from, x.to);
      gone.forEach((t, i) => row('−', t, startOf(t, x.lines[i])));
      x.lines.forEach((t, i) => row('+', t, startOf(t, gone[i])));
      at = x.to;
    }
    for (const t of a.slice(at, at + 2)) row(' ', t);
    const shown = rows.slice(0, LINES);
    return el(
      'details',
      { class: 'site-lines', open },
      el('summary', {}, label),
      el(
        'div',
        { class: 'editor-diff', tabindex: '0', role: 'group', 'aria-label': label },
        ...shown,
        rows.length > LINES ? el('p', {}, `${rows.length - LINES} more lines`) : null,
      ),
    );
  };
  /** Settings, one by one. A number that only shows the same once rounded is left to the lines below. */
  const settings = (was, now, code) => {
    if (!known.has(code)) known.set(code, wordsOf(code));
    const words = known.get(code),
      each = leaves(was, now),
      all = each.filter((x) => words.known(x.path) || (!x.among && (hasWords(x.was) || hasWords(x.now)))),
      own = each.length - all.length,
      seen = new Set(),
      list = [];
    let looked = 0;
    for (const x of all.slice(0, LOOKED)) {
      if (list.length === FEW) break;
      looked++;
      const say = (v) => words.value(x.path, v) ?? short(v),
        one = { name: words.name(x.path), was: say(x.was), now: say(x.now) },
        k = `${one.name}\n${one.was}\n${one.now}`;
      if (!seen.has(k)) list.push(one);
      seen.add(k);
    }
    const rest = all.length - looked;
    return {
      items: [
        ...list.map((x) => (x.was === x.now ? from(x.name, null, null) : from(x.name, x.was, x.now))),
        ...(rest ? [line(rest === 1 ? '1 more setting' : `${rest} more settings`)] : []),
        ...(own ? [line(ownSay(own))] : []),
      ],
      sum: [...new Set(list.map((x) => x.name)), ...(rest ? [`${rest} more`] : []), ...(own ? [ownSay(own)] : [])],
      rough: rest > 0 || own > 0 || list.some((x) => x.was === null || x.now === null || x.was === x.now),
    };
  };
  const ownSay = (n) => `${n.toLocaleString('en')} value${n === 1 ? '' : 's'} it keeps for itself`;
  const known = new Map(); // by code: many texts can come from the same card
  const part = (name, sum, items, more = [], card = '') => ({
    card,
    name,
    sum: sum.length > MOST ? [...sum.slice(0, MOST - 1), `${sum.length - MOST + 1} more changes`] : sum,
    kids: [...(items.length ? [el('ul', {}, ...items)] : []), ...more],
  });
  const pretty = (v) => JSON.stringify(v ?? null, null, 1);

  const out = [];
  if (c.board !== undefined)
    return {
      say: c.board
        ? 'The page shows one card now. This puts the cards ticked below there instead.'
        : 'The page shows a whole board now. This puts only this card there instead.',
      parts: [],
    };
  if (c.by)
    out.push(part('Whose it is', [c.by.now || 'nobody'], [from('By', c.by.was || 'nobody', c.by.now || 'nobody')]));
  if (c.title) out.push(part('The page’s title', [c.title.now], [from('Title', c.title.was, c.title.now)]));
  if (c.events) {
    const line1 = ({ by, to }) => `${by} sets off ${to}`,
      { more, less } = c.events;
    out.push(
      part(
        'What visitors set off',
        [...more.map(line1), ...less.map((x) => `${x.by} no longer sets off ${x.to}`)],
        [
          ...more.map((x) => line(el('ins', {}, line1(x)))),
          ...less.map((x) => line(el('del', {}, line1(x)), ' no more')),
        ],
      ),
    );
  }
  if (c.letters !== undefined)
    out.push(
      part(
        'Message box',
        [c.letters ? 'Visitors can write to you' : 'Visitors can no longer write to you'],
        [
          line(
            c.letters
              ? 'The page gets a box to write in. You read what comes on the Website card.'
              : 'The box goes. What came stays on the Website card.',
          ),
        ],
      ),
    );
  if (c.foot) {
    const was = c.foot.was || { label: '', links: [], buttons: true },
      now = c.foot.now || { label: '', links: [], buttons: true },
      items = [];
    if (was.label !== now.label)
      items.push(
        !was.label
          ? line('Label added: ', el('ins', {}, now.label))
          : !now.label
            ? line('Label removed: ', el('del', {}, was.label))
            : from('Label', was.label, now.label),
      );
    const left = [...was.links];
    for (const l of now.links) {
      const i = left.findIndex((x) => x.text === l.text),
        old = i < 0 ? null : left.splice(i, 1)[0];
      if (!old) items.push(line('Link added: ', el('b', {}, l.text), ' to ', el('ins', {}, l.url)));
      else if (old.url !== l.url) items.push(from(`Link “${l.text}”`, old.url, l.url));
    }
    for (const l of left) items.push(line('Link removed: ', el('b', {}, l.text), ' to ', el('del', {}, l.url)));
    if (was.buttons !== now.buttons)
      items.push(line(now.buttons ? 'The page’s buttons show' : 'The page’s buttons no longer show'));
    if (!items.length) items.push(line('The links are in another order'));
    out.push(part('Under the picture', ['Label, links or buttons'], items));
  }
  if (c.leaving) {
    const asks = (v) => LEAVING.find((x) => x.id === v)?.name ?? 'Never',
      { was, now } = c.leaving,
      tabs = was === null;
    out.push(
      part(
        'Links',
        [...(tabs ? ['Open in a new tab'] : []), `Ask first: ${asks(now).toLowerCase()}`],
        [
          ...(tabs ? [from('Open in', 'the same tab', 'a new tab')] : []),
          ...(asks(was) === asks(now) ? [] : [from('Ask first', asks(was).toLowerCase(), asks(now).toLowerCase())]),
        ],
      ),
    );
  }
  for (const x of c.cards) {
    if (x.kind !== 'changed') {
      out.push(part(x.name, [x.kind === 'added' ? 'New on the website' : 'No longer on the website'], [], [], x.card));
      continue;
    }
    const items = [],
      more = [],
      sum = [];
    for (const t of x.texts || []) {
      const whose = t.from && t.from !== t.label ? `${t.from}, in ${t.label}` : t.label;
      if (t.was === null || t.now === null) {
        sum.push(t.was === null ? `${whose} plugged in` : `${whose} unplugged`);
        items.push(line(el('b', {}, whose), t.was === null ? ' plugged in' : ' no longer plugged in'));
        const said = t.was ?? t.now;
        if (!asJson(said)) more.push(lines(`The text of ${whose}`, t.was ?? '', t.now ?? '', true));
        continue;
      }
      const a = asJson(t.was),
        b = asJson(t.now);
      if (a && b) {
        const { items: list, rough } = settings(a, b, t.code);
        sum.push(whose);
        items.push(el('li', {}, el('b', {}, whose), el('ul', {}, ...list)));
        if (rough) more.push(lines(`Compare what ${whose} gives`, pretty(a), pretty(b)));
        continue;
      }
      sum.push(whose);
      if (short(t.was) !== null && short(t.now) !== null) items.push(from(whose, short(t.was), short(t.now)));
      else more.push(lines(`The text of ${whose}`, t.was, t.now, true));
    }
    if (x.saved) {
      const { items: list, rough, sum: named } = settings(x.saved.was, x.saved.now, x.words);
      items.push(...list);
      sum.push(...named);
      if (rough) more.push(lines('Compare what it saved', pretty(x.saved.was), pretty(x.saved.now)));
    }
    if (x.cord) {
      items.push(line('Plugged in another way'));
      sum.push('Plugged in another way');
    }
    if (x.code) {
      const { from: a, to: b } = x.code;
      sum.unshift('New code'); // first, so that it's never among those only counted
      items.push(
        line(el('b', {}, 'New code'), a && a !== b ? `, version ${b} instead of ${a}` : b ? `, version ${b}` : ''),
      );
      more.push(lines('Compare the code', x.code.was, x.code.now));
    }
    out.push(part(x.name, sum, items, more, x.card));
  }
  if (c.named)
    out.push(
      part(
        'Names of cards',
        c.named.map((x) => x.now),
        c.named.map((x) => from('Name', x.was, x.now)),
      ),
    );
  if (c.cords)
    out.push(
      part(
        'Cords',
        [`${c.cords.plugged.length} plugged in, ${c.cords.unplugged.length} unplugged`],
        [
          ...c.cords.plugged.map(([a, b]) => line(el('ins', {}, `${a} into ${b}`), ' plugged in')),
          ...c.cords.unplugged.map(([a, b]) => line(el('del', {}, `${a} into ${b}`), ' no longer plugged in')),
        ],
      ),
    );
  if (c.moved) out.push(part('Places and sizes', c.moved, [line(c.moved.join(', '))]));
  if (c.coloured) out.push(part('Colours of cards', c.coloured, [line(c.coloured.join(', '))]));
  if (c.order) out.push(part('The order of the cards', ['Another order'], [line(c.order.join(', then '))]));
  if (c.colour) out.push(part('The card’s colour', ['Another colour'], []));
  if (c.notices) out.push(part('Notices that go along', ['Not the same ones. They’re shown whole below.'], []));
  return {
    say: c.page ? 'Something else on the page is different. Look at all that goes out, below.' : '',
    parts: out,
  };
}
