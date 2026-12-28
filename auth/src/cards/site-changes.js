// What a website's next update would change: the cards that are online (what site.js kept of them when they went out) beside those on the board now.
// Only its owner's window shows it (desk/settings/site.js). Nothing here goes on the page.

import { eventChanges } from './site-events.js';

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Each of the old ones with the new one it became: first by its card on the board, then by its code's id, for those kept without a card. */
function pairs(was, now) {
  const left = new Set(was),
    found = new Map();
  for (const fits of [(a, b) => a.card && a.card === b.card, (a, b) => !a.card && a.id === b.id])
    for (const b of now) {
      if (found.has(b)) continue;
      const a = [...left].find((x) => fits(x, b));
      if (!a) continue;
      found.set(b, a);
      left.delete(a);
    }
  return { found, gone: [...left] };
}

/** The texts plugged into one card: [{ inlet, label, from, was, now, code }]. was or now is null for one that came or went; code: whose words tell what it says. */
function textChanges(was, now) {
  const out = [];
  for (const inlet of new Set([...Object.keys(was.texts), ...Object.keys(now.texts)])) {
    const a = [...(was.texts[inlet] || [])],
      b = now.texts[inlet] || [],
      known = a.every((x) => x.card),
      label = b[0]?.label || a[0]?.label || inlet;
    // One kept without its card goes by its place.
    const mates = b.map((y, i) => (known ? a.find((x) => x.card === y.card) : a[i]));
    b.forEach((y, i) => {
      const x = mates[i];
      if (x?.text !== y.text)
        out.push({
          inlet,
          label,
          from: y.from,
          was: x?.text ?? null,
          now: y.text,
          ...(y.code ? { code: y.code } : {}),
        });
    });
    for (const x of a) if (!mates.includes(x)) out.push({ inlet, label, from: x.from || '', was: x.text, now: null });
  }
  return out;
}

/** Whether a card beside the chain gives its text to another card now. One read back knows that card only by its code's id. */
const movedOver = (a, b) => (a.into === undefined ? a.intoId !== b.intoId : a.into !== b.into);

/** What else a board's page has: the cords between its cards, and each card's name, place and colour. cards: { found } as above. */
function boardChanges(was, now, found) {
  const pairsOf = (a, b) => b.cords.filter((x) => !a.cords.some((y) => y.key === x.key)).map((x) => [x.from, x.to]),
    stayed = now.cards.filter((b) => found.has(b)),
    named = stayed.filter((b) => found.get(b).name !== b.name).map((b) => ({ was: found.get(b).name, now: b.name })),
    differs = (what) =>
      stayed.filter((b) => !same(was[what]?.[found.get(b).card], now[what]?.[b.card])).map((b) => b.name),
    plugged = pairsOf(was, now),
    unplugged = pairsOf(now, was),
    moved = differs('places'),
    coloured = differs('colours');
  return {
    ...(was.by === now.by ? {} : { by: { was: was.by, now: now.by } }),
    ...(named.length ? { named } : {}),
    ...(plugged.length || unplugged.length ? { cords: { plugged, unplugged } } : {}),
    ...(moved.length ? { moved } : {}),
    ...(coloured.length ? { coloured } : {}),
  };
}

/** was, now: { title, foot, accent, credits, cards: [{ card, id, name, version, stamp, code, saved, texts, takes, gives, side, into, intoId }] }.
 *  leaving: when its links ask first, and nothing for a page from before they opened a new tab. Answers { title, foot, leaving, cards }, each only with what differs. `page`: none of these does, though the page isn't the same. */
export function siteChanges(was, now) {
  const { found, gone } = pairs(was.cards, now.cards),
    cards = [];
  for (const b of now.cards) {
    const a = found.get(b),
      one = { name: b.name, ...(b.card ? { card: b.card } : {}), ...(b.side ? { side: true } : {}) };
    if (!a) {
      cards.push({ ...one, kind: 'added' });
      continue;
    }
    const more = {};
    if (a.stamp !== b.stamp) more.code = { was: a.code, now: b.code, from: a.version, to: b.version };
    if (!same(a.saved, b.saved)) more.saved = { was: a.saved, now: b.saved };
    const texts = textChanges(a, b);
    if (texts.length) more.texts = texts;
    if (a.takes !== b.takes || a.gives !== b.gives || !!a.side !== !!b.side || movedOver(a, b)) more.cord = true;
    if (Object.keys(more).length) cards.push({ ...one, kind: 'changed', ...more, words: b.code });
  }
  for (const a of gone) cards.push({ name: a.name, kind: 'removed' });
  // The order of those that stayed: a filter before or after another draws something else.
  const stayed = now.cards.filter((b) => found.has(b)),
    before = was.cards.filter((a) => stayed.some((b) => found.get(b) === a)),
    moved = stayed.some((b, i) => found.get(b) !== before[i]);
  const events = now.board ? null : eventChanges(was, now);
  const out = {
    ...(events ? { events } : {}),
    ...(was.title !== now.title ? { title: { was: was.title, now: now.title } } : {}),
    ...(same(was.foot, now.foot) ? {} : { foot: { was: was.foot, now: now.foot } }),
    ...((was.accent ?? '') === (now.accent ?? '') ? {} : { colour: true }),
    ...(!was.letters === !now.letters ? {} : { letters: !!now.letters }),
    ...(!was.credits || same(was.credits, now.credits) ? {} : { notices: true }),
    ...(was.leaving === now.leaving ? {} : { leaving: { was: was.leaving ?? null, now: now.leaving } }),
    ...(now.board ? boardChanges(was, now, found) : {}),
    ...(moved && !now.board ? { order: stayed.map((b) => b.name) } : {}),
    cards,
  };
  return Object.keys(out).length === 1 && !cards.length ? { ...out, page: true } : out;
}

// ---------- pages that went online before Hetu kept their cards beside them ----------
/** The JSON value that starts at `at`, and where it ends. */
function valueAt(s, at) {
  let deep = 0,
    quoted = false,
    i = at;
  for (; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '\\') i++;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === '{' || c === '[') deep++;
    else if (c === '}' || c === ']') {
      if (!deep) break;
      deep--;
    } else if (c === ',' && !deep) break;
  }
  return [JSON.parse(s.slice(at, i)), i];
}
const plain = (s) => s.replace(/&(lt|gt|quot|amp);/g, (_, n) => ({ lt: '<', gt: '>', quot: '"', amp: '&' })[n]);
const RUN = 'run(hetu, document, requestAnimationFrame) {';

/** What can be read back from a page that site.js made (buildPage), or null: a card that is the page itself isn't told apart from its frame.
 *  codes: { artifact id: stamp }, in the order its cards were written. together(css, html, run): a card's code in one piece. */
export function readBack(page, codes, title, together) {
  const start = page.indexOf('CHAIN = [\n'),
    middle = page.indexOf('\n], SIDES = [\n', start),
    ids = Object.entries(codes);
  if (start < 0 || middle < 0) return null;
  try {
    const chain = [],
      sides = [];
    for (let at = start; (at = page.indexOf('\n  { saved: ', at)) >= 0;) {
      const c = {},
        first = at;
      at += 5;
      while (!page.startsWith(RUN, at)) {
        const colon = page.indexOf(': ', at),
          key = page.slice(at, colon);
        if (!/^[a-z]{2,5}$/.test(key)) return null;
        [c[key], at] = valueAt(page, colon + 2);
        at += 2; // the comma and the space
      }
      at += RUN.length;
      const end = page.indexOf('\n  } },\n', at);
      if (end < 0) return null;
      const texts = Object.fromEntries(
        Object.entries(c.texts).map(([k, parts]) => [k, parts.map((x) => ({ from: '', text: x.text }))]),
      );
      (first < middle ? chain : sides).push({
        saved: c.saved,
        texts,
        takes: c.takes,
        gives: c.gives,
        code: together(c.css, c.html, page.slice(at, end)),
        ...(first < middle ? {} : { side: true, to: c.to }),
      });
      at = end;
    }
    const cards = [...sides, ...chain];
    for (const c of sides) c.intoId = ids[sides.length + c.to]?.[0];
    if (cards.length !== ids.length) return null; // the same code twice, say: which is which isn't known
    const foot = /<footer( class="alone")?>(.*?)<\/footer>/s.exec(page.slice(0, page.indexOf('<script>')));
    return {
      title,
      foot: foot && {
        label: plain(/<span>(.*?)<\/span>/s.exec(foot[2])?.[1] ?? ''),
        links: [...foot[2].matchAll(/<a href="([^"]*)">(.*?)<\/a>/gs)].map((m) => ({
          text: plain(m[2]),
          url: plain(m[1]),
        })),
        buttons: !foot[1],
      },
      cards: cards.map((c, i) => ({ ...c, id: ids[i][0], stamp: ids[i][1], name: 'A card' })),
      old: true,
    };
  } catch {
    return null;
  }
}
