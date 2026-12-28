// Links in what's written in a card's chat, without writing them out: paste an address over chosen words, press ⌘K or Link in the +, or type @ (or [[)
// for a card or a board. A card or board is a block in the field, as in the sent message (chat-field.js); words with an address stay words, and a row above
// the field says where each leads. Only as it's sent do they become
// Markdown, as in a note: [words](address), and [[card:ID]] for a card, so its name doesn't go along to an AI. A link to a board does carry the board's name.
// A card or board that's named this way may be read by the Claude Code that answers, also on another board (src/agents/elsewhere.js).
import { inline, render } from '../notes/markdown.js';
import { hasBlocks } from './chat-marks.js';
import { readLink } from '../shared/links.js';

export const MAC = /Mac|iP(hone|ad)/.test(globalThis.navigator?.platform || '');
const ADDRESS = /^(https?:\/\/|mailto:)\S+$/i,
  SHOWN = 7;

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Where links are after the text changed from was to now: those before the change stay, those after it move along, and one whose own words changed goes. */
export function shifted(links, was, now) {
  let a = 0,
    b = 0;
  const most = Math.min(was.length, now.length);
  while (a < most && was[a] === now[a]) a++;
  while (b < most - a && was.at(-1 - b) === now.at(-1 - b)) b++;
  const end = was.length - b,
    by = now.length - was.length;
  return links.flatMap((l) =>
    l.end <= a ? [l] : l.start >= end ? [{ ...l, start: l.start + by, end: l.end + by }] : [],
  );
}
/** The text with its links written out. */
export function written(text, links) {
  let out = '',
    at = 0;
  for (const l of [...links].sort((x, y) => x.start - y.start)) {
    const words = text.slice(l.start, l.end);
    out += text.slice(at, l.start);
    out += l.card
      ? `[[card:${l.card}]]`
      : `[${words.replace(/[[\]\\]/g, '\\$&').replace(/\n/g, ' ')}](${l.href.replace(/\(/g, '%28').replace(/\)/g, '%29')})`;
    at = l.end;
  }
  return out + text.slice(at);
}
/** The other way round: words in which cards stand as [[card:ID]], as the field has them, { text, links }. places: as makeTalkLinks has them. */
export function named(words, places) {
  const links = [];
  let text = '',
    at = 0;
  for (const m of words.matchAll(/\[\[card:([\w-]{1,64})\]\]/g)) {
    const p = places.find((x) => x.card === m[1]);
    text += words.slice(at, m.index);
    const start = text.length;
    text += p ? p.name.replace(/\s+/g, ' ').trim() || 'Card' : 'a card';
    if (p) links.push({ start, end: text.length, card: p.card, icon: p.icon, on: p.on });
    at = m.index + m[0].length;
  }
  return { text: text + words.slice(at), links };
}
/** Words put under what's being written, unless they're there already. kept: the links of that, which are moved along and added to. Answers the whole text, most characters long. */
export function withWords(kept, had, words, places, most) {
  const was = had?.trimEnd() || '',
    { text, links } = named(words, places);
  if (was.includes(text)) return was;
  const by = was ? was.length + 2 : 0;
  kept.text = `${was}${was && '\n\n'}${text}`.slice(0, most);
  kept.links = [...kept.links, ...links.map((l) => ({ ...l, start: l.start + by, end: l.end + by }))].filter(
    (l) => l.end <= kept.text.length,
  );
  return kept.text;
}
/** What's typed before the caret when it asks for a card or board: { start, words }, or null. */
export function asksFor(before) {
  const m = /(?:^|[\s(（])(@)([^\s@][^@\n]{0,40})?$|(\[\[|【【)([^[\]【】\n]{0,40})$/.exec(before);
  if (!m) return null;
  const words = m[2] ?? m[4] ?? '';
  return { start: before.length - words.length - (m[1] || m[3]).length, words };
}
/** What was typed in the link field, as an address, or '' when it isn't one. */
export function addressOf(typed) {
  const t = typed.trim();
  if (ADDRESS.test(t)) return t;
  return /^[\w-]+(\.[\w-]+)+(:\d+)?([/?#]\S*)?$/.test(t) ? `https://${t}` : '';
}

/** What the owner wrote, with its links. chip(place): a button for { card } or { board } on this Hetu. */
export function linkedWords(text, chip, here = location.origin) {
  const box = document.createDocumentFragment();
  const how = {
    onWiki: (t) => chip({ card: /^card:([\w-]{1,64})$/.exec(t)?.[1] }) || document.createTextNode(`[[${t}]]`),
  };
  box.append(...(hasBlocks(text) ? [render(text, how)] : inline(text, how)));
  for (const a of box.querySelectorAll('a')) {
    const to = readLink(a.href, here),
      own = (to?.card || to?.board) && !to.open && chip(to, a.textContent);
    if (own) a.replaceWith(own);
  }
  return box;
}

/** A message of the owner's in a chat, with its lists and code laid out as in an answer. words(text): with its links. */
export const yourWords = (el, text, words) =>
  hasBlocks(text)
    ? el('div', { class: 'talk-words notes-view', role: 'group', 'aria-label': 'You' }, words(text))
    : el('p', { class: 'talk-words' }, el('span', { class: 'sr-only' }, 'You: '), words(text));

/** area: the field (chat-field.js). places(): the cards and boards there are, [{ card or board, name, about, icon, href, on: the name of the board, for a card on another one }], the nearest first. kept: where links wait with a draft.
 *  changed(): called when the words or their links did.
 *  Answers { ask(): for a link, pick, row, point(card), putAll([words or card]), cards(): the linked ones, named(): those and the boards, for the server, picking(): a list is open, text(): what's to be sent, clear() }. */
export function makeTalkLinks(
  { el, fill, iconButton, icon },
  { area, places, kept = { links: [], text: '' }, changed = () => {} },
) {
  const row = el('div', { class: 'talk-links', hidden: true, 'aria-label': 'Links in this message' }),
    pick = el('div', { class: 'talk-pick card-root', hidden: true });
  let menu = null, // { from: 'typed' or 'link', items, at, start }
    muted = -1;
  const links = () => kept.links,
    isPlace = (l) => !!(l.card || l.board);

  function drawRow() {
    changed();
    area.links = links();
    // Without the engine there are no blocks, so cards and boards stand here too.
    const here = links().filter((l) => area.plain || !isPlace(l));
    row.hidden = !here.length;
    fill(
      row,
      here.map((l) =>
        el(
          'span',
          { class: 'talk-link', title: l.href || '' },
          icon(l.icon || 'link'),
          el('span', {}, area.value.slice(l.start, l.end)),
          l.card || l.board ? l.on && el('small', {}, l.on) : el('small', {}, hostOf(l.href)),
          iconButton('close', 'Take the link off', () => {
            kept.links = links().filter((x) => x !== l);
            drawRow();
            area.focus({ preventScroll: true });
          }),
        ),
      ),
    );
  }
  const hostOf = (href) => {
    try {
      const u = new URL(href);
      return u.host.replace(/^www\./, '') || u.pathname;
    } catch {
      return href;
    }
  };
  /** Put words in the field in place of what's from start to end. Undo knows of it. */
  function put(start, end, words) {
    area.focus({ preventScroll: true });
    putCalm(start, end, words);
  }
  /** The same without the keyboard coming up, for a card that's pressed on the board. */
  function putCalm(start, end, words) {
    area.setRangeText(words, start, end);
  }
  /** Cards pressed on the board, put where the caret is with words round them: a list of words and places. */
  function putAll(parts) {
    const at = area.selectionEnd;
    if (at && !/\s$/.test(area.value.slice(0, at))) putCalm(at, at, ' ');
    for (const x of parts) {
      const from = area.selectionEnd;
      if (typeof x === 'string') {
        putCalm(from, from, x);
        continue;
      }
      const name = x.name.replace(/\s+/g, ' ').trim() || 'Card';
      putCalm(from, from, `${name} `);
      add(from, from + name.length, toPlace(x));
    }
  }
  /** A card that's pressed goes into the message, and out of it when it's pressed again. */
  function point(p) {
    const had = links().find((l) => l.card === p.card);
    if (had) putCalm(had.start, had.end + (area.value[had.end] === ' ' ? 1 : 0), '');
    else putAll([p]);
  }
  function add(start, end, to) {
    kept.links = [...links().filter((l) => l.end <= start || l.start >= end), { start, end, ...to }];
    drawRow();
  }
  const toPlace = ({ card, board, href, icon: sign, on }) => ({ card, board, href, icon: sign, on });
  /** The card or board of this Hetu that an address leads to, as in the list, or null. */
  const placeAt = (href) => {
    const to = readLink(href, location.origin);
    return to && !to.open
      ? places().find((p) => (to.card ? p.card === to.card : to.board && p.board === to.board))
      : null;
  };
  function putPlace(start, end, p) {
    const name = p.name.replace(/\s+/g, ' ').trim() || 'Card';
    put(start, end, `${name} `);
    add(start, start + name.length, toPlace(p));
  }
  /** Pick the card or board that the text has only by its address or as [[card:ID]]: its name takes that place, with a chip. to: { card } or { board }. */
  function pickHere(to) {
    const p = places().find((x) => (to.card ? x.card === to.card : x.board === to.board));
    if (!p) return;
    const id = `(?:\\?|\\?[^\\s<>()]*&)${to.card ? 'card' : 'board'}=${to.card || to.board}(?![\\w-])(?:[^\\s<>()]*[^\\s<>().,;:!?'"])?`, // as a note reads an address: without the full stop after it
      at = new RegExp(
        `\\[\\[card:${to.card || '-'}\\]\\]|(?:\\[[^\\]\\n]{1,300}\\]\\()?${escaped(location.origin)}/${id}\\)?`,
      );
    for (let n = 0, m; n < 20 && (m = at.exec(area.value)); n++) {
      const name = p.name.replace(/\s+/g, ' ').trim() || 'Card',
        end = m.index + m[0].length;
      put(m.index, end, name);
      add(m.index, m.index + name.length, toPlace(p));
    }
    area.setSelectionRange(area.value.length, area.value.length);
  }
  /** Leave the chosen words as they are, and link them. Without any, the address or the name stands there itself. */
  function link(start, end, to) {
    while (start < end && /\s/.test(area.value[start])) start++;
    while (end > start && /\s/.test(area.value[end - 1])) end--;
    if (to.name && start === end) return putPlace(start, end, to);
    if (start === end) {
      put(start, end, to.href);
      return;
    }
    area.focus({ preventScroll: true });
    area.setSelectionRange(end, end);
    add(start, end, toPlace(to));
  }

  // ---------- the list over the field ----------
  function found(q) {
    const w = q.trim().toLowerCase(),
      all = places(),
      rank = (p) => {
        const n = p.name.toLowerCase();
        return n.startsWith(w) ? 0 : n.split(/[\s\-–:/]+/).some((x) => x.startsWith(w)) ? 1 : n.includes(w) ? 2 : 3;
      };
    if (!w) return all.slice(0, SHOWN);
    return [0, 1, 2].flatMap((r) => all.filter((p) => rank(p) === r)).slice(0, SHOWN);
  }
  const list = () =>
    el(
      'ul',
      { class: 'card-pick', role: 'listbox', 'aria-label': 'Cards and boards' },
      menu.items.map((p, i) =>
        el(
          'li',
          { role: 'presentation' },
          el(
            'button',
            {
              type: 'button',
              role: 'option',
              tabindex: '-1',
              'aria-selected': String(i === menu.at),
              'aria-current': String(i === menu.at),
              onclick: () => menu.choose(p),
            },
            icon(p.icon),
            el('span', {}, p.name),
            el('small', {}, p.about),
          ),
        ),
      ),
    );
  function shut() {
    menu = null;
    pick.hidden = true;
    fill(pick);
  }
  /** The keys of the list. True when one was for it. */
  function moves(e) {
    if (!menu?.items.length) return false;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const n = menu.items.length;
      menu.at = (menu.at + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
      menu.draw();
      pick.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
      return true;
    }
    return false;
  }
  function watch() {
    if (menu?.from === 'link') return;
    const at = area.selectionStart,
      asks = at === area.selectionEnd && document.activeElement === area ? asksFor(area.value.slice(0, at)) : null;
    if (!asks) muted = -1;
    const items = asks && asks.start !== muted ? found(asks.words) : [];
    if (!items.length) return shut();
    if (menu?.start === asks.start && menu.words === asks.words) return;
    menu = {
      from: 'typed',
      start: asks.start,
      words: asks.words,
      items,
      at: 0,
      choose: (p) => {
        shut();
        putPlace(asks.start, area.selectionStart, p);
      },
      draw: () => fill(pick, list()),
    };
    menu.draw();
    pick.hidden = false;
  }
  /** ⌘K or the +: an address, or a card or board by its name, for the chosen words. */
  function ask() {
    if (menu?.from === 'link') {
      shut();
      return area.focus({ preventScroll: true });
    }
    const start = area.selectionStart,
      end = area.selectionEnd,
      chosen = area.value.slice(start, end).trim();
    const field = el('input', {
        type: 'text',
        inputmode: 'url',
        placeholder: 'An address, or a card or board',
        'aria-label': chosen ? `What “${chosen.slice(0, 40)}” leads to` : 'What to link to',
        autocapitalize: 'off',
        autocomplete: 'off',
        spellcheck: 'false',
      }),
      under = el('div', {});
    const go = () => {
      const href = addressOf(field.value),
        p = !href && menu.items[menu.at];
      if (!href && !p) {
        field.setCustomValidity('That’s no address, and no card or board has that name.');
        field.reportValidity();
        return;
      }
      shut();
      link(start, end, p || placeAt(href) || { href });
    };
    menu = {
      from: 'link',
      items: found(''),
      at: 0,
      choose: (p) => {
        shut();
        link(start, end, p);
      },
      draw: () => fill(under, menu.items.length ? list() : null),
    };
    field.addEventListener('input', () => {
      field.setCustomValidity('');
      menu.items = addressOf(field.value) ? [] : found(field.value);
      menu.at = 0;
      menu.draw();
    });
    field.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.isComposing) return;
      const k = e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey);
      if (moves(e)) e.preventDefault();
      else if (e.key === 'Enter') {
        e.preventDefault();
        go();
      } else if (e.key === 'Escape' || k) {
        e.preventDefault();
        shut();
        area.focus({ preventScroll: true });
      }
    });
    fill(pick, el('div', { class: 'talk-ask' }, field, iconButton('check', 'Set the link', go)), under);
    menu.draw();
    pick.hidden = false;
    field.focus({ preventScroll: true });
  }
  // A press here leaves what's chosen in the field, and a phone's keyboard, as they are.
  pick.addEventListener('mousedown', (e) => {
    if (!e.target.closest('input')) e.preventDefault();
  });

  // ---------- the field ----------
  area.addEventListener('plain', drawRow);
  area.addEventListener('input', () => {
    const { places: blocks, value } = area; // a block knows where it stands, also when it comes back by Undo
    kept.links = shifted(links(), kept.text, value);
    if (blocks)
      kept.links = [
        ...links().filter((l) => !isPlace(l) || value.slice(l.start, l.end).includes('\n')),
        ...blocks,
      ].sort((a, b) => a.start - b.start);
    kept.text = area.value;
    drawRow();
    watch();
  });
  area.addEventListener('click', watch);
  area.addEventListener('blur', () => {
    if (menu?.from === 'typed') shut();
  });
  pick.addEventListener('focusout', (e) => {
    if (menu?.from === 'link' && e.relatedTarget && !pick.contains(e.relatedTarget)) shut();
  });
  // Before the field's own keys, where Enter sends.
  area.addEventListener(
    'keydown',
    (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      const mine = () => {
        e.preventDefault();
        e.stopImmediatePropagation();
      };
      if (e.key.toLowerCase() === 'k' && (MAC ? e.metaKey : e.ctrlKey) && !e.shiftKey && !e.altKey) {
        mine();
        ask();
      } else if (menu?.from === 'typed') {
        if (moves(e)) mine();
        else if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
          mine();
          menu.choose(menu.items[menu.at]);
        } else if (e.key === 'Escape') {
          mine();
          muted = menu.start;
          shut();
        }
      }
    },
    true,
  );
  area.addEventListener('paste', (e) => {
    const href = e.clipboardData?.getData('text/plain').trim() || '',
      { selectionStart: start, selectionEnd: end } = area,
      chosen = area.value.slice(start, end).trim();
    if (!ADDRESS.test(href) || ADDRESS.test(chosen)) return;
    const p = placeAt(href);
    if (!chosen && !p) return;
    e.preventDefault();
    link(start, end, p || { href });
  });
  /** The field was filled from elsewhere: links that still fit its words stay. */
  function took() {
    kept.links = shifted(links(), kept.text, area.value);
    kept.text = area.value;
    drawRow();
  }
  took();
  return {
    ask,
    pick,
    row,
    took,
    point,
    pickHere,
    putAll,
    cards: () => links().flatMap((l) => (l.card ? [l.card] : [])),
    named: () => links().flatMap((l) => (l.card ? [{ card: l.card }] : l.board ? [{ board: l.board }] : [])),
    picking: () => !!menu,
    text: () => written(area.value, links()),
    clear() {
      kept.links = [];
      kept.text = '';
      shut();
      drawRow();
    },
  };
}
