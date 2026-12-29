// How two versions of one type of content are compared: a view for each type, for whatever card it's on. Each only shows, and changes nothing.
import { wordsOf, leaves, short } from '../settings/site-diff.js';
import { textDiff } from './compare-rules.js';
import { FETCHED, MOST, kindOf } from './file-ends.js';
import { dataUrl } from './file-shown.js';

const FEW = 40, // changed settings shown one by one
  many = (n, one) => `${n.toLocaleString('en-US')} ${one}${n === 1 ? '' : 's'}`;

/** The two sides of what can't be shown in one: each under the name of its version. */
const sides = (el, names, was, now) =>
  el(
    'div',
    { class: 'v-sides' },
    [was, now].map((x, i) =>
      el(
        'figure',
        { class: 'cv-side' },
        el('figcaption', {}, names[i]),
        x ?? el('p', { class: 'v-quiet' }, 'Not in this version.'),
      ),
    ),
  );

function text({ el }, was = '', now = '') {
  const d = textDiff(was, now);
  if (d.same) return null;
  const node = el('div', { class: 'cv-text' });
  for (const r of d.runs) {
    if (r.how !== 'fold') node.append(r.how ? el(r.how === 'gone' ? 'del' : 'ins', {}, r.text) : r.text);
    else {
      const b = el(
        'button',
        { type: 'button', class: 'cv-fold', onclick: () => b.replaceWith(r.text) },
        `Show ${many(r.words, 'unchanged word')}`,
      );
      node.append(b);
    }
  }
  const sum = el(
    'small',
    { class: 'cv-sum', 'aria-label': `${many(d.added, 'word')} added, ${d.removed.toLocaleString('en-US')} removed` },
    d.added || d.removed
      ? [
          d.added ? el('b', { class: 'in' }, `+${d.added.toLocaleString('en-US')}`) : null,
          d.removed ? el('b', { class: 'out' }, `−${d.removed.toLocaleString('en-US')}`) : null,
          d.added + d.removed === 1 ? 'word' : 'words',
        ]
      : 'Punctuation or spacing',
  );
  return { node, sum };
}
const value = ({ el }, was, now) =>
  was === now
    ? null
    : {
        line: el('span', { class: 'cv-values' }, was ? el('del', {}, was) : null, now ? el('ins', {}, now) : null),
      };

/** Two pictures side by side, or one over the other with a line to drag between them. */
function picture({ el, fill }, was, now, { names }) {
  if (was === now) return null;
  const img = (src, i) =>
      el('img', {
        src,
        alt: names[i],
        draggable: 'false',
        onerror: (e) => e.target.replaceWith(el('p', { class: 'v-quiet' }, 'This picture isn’t kept any more.')),
      }),
    box = el('div'),
    beside = () => sides(el, names, was && img(was, 0), now && img(now, 1));
  if (!was || !now) return { node: beside() };
  const over = () => {
    const at = el('input', {
        type: 'range',
        min: '0',
        max: '100',
        value: '50',
        'aria-label': `How much of ${names[0]} shows`,
      }),
      root = el(
        'div',
        { class: 'cv-over' },
        img(now, 1),
        img(was, 0),
        el('i', {}),
        el('span', {}, names[0]),
        el('span', {}, names[1]),
        at,
      );
    at.addEventListener('input', () => root.style.setProperty('--at', `${at.value}%`));
    return root;
  };
  const tab = (label, make) =>
      el(
        'button',
        {
          type: 'button',
          class: 'v-tab',
          'aria-pressed': String(make === beside),
          onclick: (e) => {
            for (const b of tabs.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));
            fill(box, make());
          },
        },
        label,
      ),
    tabs = el(
      'div',
      { class: 'v-tabs', role: 'group', 'aria-label': 'View' },
      tab('Side by side', beside),
      tab('Slider', over),
    );
  fill(box, beside());
  return { node: box, sum: tabs };
}
const clip = ({ el }, was, now, { names }) => {
  const film = (src) => src && el('video', { src, controls: true, loop: true, playsinline: true, preload: 'metadata' });
  return was === now ? null : { node: sides(el, names, film(was), film(now)) };
};

/** Two files: as pictures or as text when both are, or else each to open. */
async function file(h, was, now, more) {
  const { el } = h;
  if (was?.href === now?.href) return null;
  const kinds = [was, now].map((f) => f && kindOf(f.name)),
    all = (...of) => kinds.every((k) => !k || of.includes(k)),
    line = was && now && was.name !== now.name ? value(h, was.name, now.name).line : null,
    get = async (f, most) => {
      const r = f && (await fetch(f.href));
      if (!f) return null;
      if (!r.ok) throw new Error('gone');
      const b = await r.blob();
      return b.size > most ? undefined : b;
    };
  if (all('image', 'drawing')) {
    const src = async (f) =>
      f && FETCHED.has(f.name.split('.').at(-1).toLowerCase()) ? dataUrl(await get(f, Infinity)) : f?.href;
    return { ...picture(h, await src(was), await src(now), more), line };
  }
  if (all('video')) return { ...clip(h, was?.href, now?.href, more), line };
  if (all('text', 'table')) {
    const [a, b] = await Promise.all([get(was, MOST.text), get(now, MOST.text)]);
    if (a !== undefined && b !== undefined) {
      const d = text(h, (await a?.text()) ?? '', (await b?.text()) ?? '');
      return d || line ? { ...d, line } : null;
    }
  }
  const link = (f) => f && el('a', { href: f.href, target: '_blank', rel: 'noopener', download: f.name }, f.name);
  return {
    node: el(
      'div',
      { class: 'cv-files' },
      sides(el, more.names, link(was), link(now)),
      el('p', { class: 'v-quiet' }, 'Hetu can’t compare files of this type or size. Download both to compare them.'),
    ),
  };
}

/** What a card saved, setting by setting, by the names its own code gives them. */
function data(h, was, now, { code }) {
  const { el } = h,
    all = leaves(was ?? null, now ?? null);
  if (!all.length) return null;
  const names = wordsOf(code),
    // Numbers in a long list, and settings that the card shows no name for, would only be noise.
    known = all.filter((x) => names.known(x.path) || (!x.among && [x.was, x.now].some((v) => typeof v === 'string'))),
    say = (x, v) => (v === undefined ? '' : (names.value(x.path, v) ?? short(v))),
    rows = known.slice(0, FEW).map((x) => {
      const a = say(x, x.was),
        b = say(x, x.now),
        long = [x.was, x.now].some((v) => typeof v === 'string') && (a === null || b === null),
        d = long ? text(h, String(x.was ?? ''), String(x.now ?? '')) : null;
      return el(
        'li',
        { class: d ? 'long' : null },
        el('span', {}, names.name(x.path)),
        d
          ? d.sum
          : a === null || b === null || a === b
            ? el('span', { class: 'v-quiet' }, 'Changed')
            : value(h, a, b).line,
        d?.node,
      );
    }),
    rest = all.length - rows.length,
    json = (v) => JSON.stringify(v ?? null, null, 2),
    raw = el(
      'details',
      { class: 'cv-raw' },
      el(
        'summary',
        {},
        rest ? `${many(rest, rows.length ? 'other value' : 'value')} changed. Show as JSON` : 'Show as JSON',
      ),
    );
  raw.addEventListener('toggle', () => raw.childElementCount < 2 && raw.append(text(h, json(was), json(now)).node));
  return {
    node: el('div', { class: 'cv-data' }, rows.length ? el('ul', { class: 'cv-rows' }, rows) : null, raw),
    sum: el('small', { class: 'cv-sum' }, many(all.length, 'change')),
  };
}

/** By type of content: (helpers, was, now, { names: of the two versions, code }) → null when they're the same, or { node, sum: beside the heading, line: in place of a node when it's short }. */
export const VIEWS = { text, value, picture, clip, file, data };
