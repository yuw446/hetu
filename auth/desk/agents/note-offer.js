// Changes to a note's text that Claude Code suggests in a Work chat, at the end of it: each passage as it is and as it would be, and Cancel or Apply
// for all of them. The server says what they do, in whole lines, and makes them on the note as it is then (src/agents/note-offers.js).
import { late } from '../shared/late.js';
import { cardChip } from './card-chip.js';
import { farLine } from './read-for.js';

const MOST = 600, // words of a passage that are compared one by one
  BOX = /^(\s*)[-*+] \[([ xX])\] /gm;
/** A passage as it reads: a box as a box. One that has such a sign itself stays as it's written. */
const read = (text) =>
  /[☐☑]/.test(text) ? text : text.replace(BOX, (all, before, x) => `${before}${x === ' ' ? '☐' : '☑'} `);
/** What its boxes begin with. */
const signs = (text) => [...text.matchAll(BOX)].map((m) => m[0].trim()[0]).join('');

/** What's different between two texts, word by word: [{ is: 'same' | 'was' | 'now', text }]. When little stays, all of the one and then all of the other. */
export function changeIn(was, now) {
  const [a, b] = [was, now].map((s) => s.match(/[\p{L}\p{M}\p{N}]+(?:[:.,'’-][\p{L}\p{M}\p{N}]+)*|\s+|[^]/gu) || []),
    whole = [
      { is: 'was', text: was },
      { is: 'now', text: now },
    ];
  if (a.length > MOST || b.length > MOST) return whole;
  // The longest run of words that both have in order, from the end, so that it can be read from the start.
  const len = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      len[i][j] = a[i] === b[j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
  const out = [];
  let kept = 0;
  const say = (is, text) => {
    if (out.at(-1)?.is === is) out.at(-1).text += text;
    else out.push({ is, text });
  };
  for (let i = 0, j = 0; i < a.length || j < b.length;) {
    if (i < a.length && a[i] === b[j]) {
      kept += a[i].length;
      say('same', a[i++]);
      j++;
    } else if (j >= b.length || (i < a.length && len[i + 1][j] >= len[i][j + 1])) say('was', a[i++]);
    else say('now', b[j++]);
  }
  if (kept * 3 < Math.max(was.length, now.length)) return whole;
  // A word or two that stay between changes only break them up: they go with both.
  const joined = [];
  let gone = '',
    come = '';
  const flush = () => {
    if (gone) joined.push({ is: 'was', text: gone });
    if (come) joined.push({ is: 'now', text: come });
    gone = come = '';
  };
  out.forEach((x, n) => {
    if (x.is === 'was') gone += x.text;
    else if (x.is === 'now') come += x.text;
    else if ((gone || come) && n < out.length - 1 && x.text.trim().length < 6 && !x.text.includes('\n')) {
      gone += x.text;
      come += x.text;
    } else {
      flush();
      joined.push(x);
    }
  });
  flush();
  return joined;
}

/** desk: as talks.js has it, with noteSaved(id): what was written in that note's card on this page is in. Answers { got(all), of(card), view(card, told, tell) }, as board-offer.js, and for chat-waits.js waits(), says(x), answer(x, what, told) and undo(x, told). */
export function makeNoteOffer({ el, icon, iconButton }, desk) {
  let all = [];
  const seen = new Map(), // a suggestion by its id → { key, at: since when it shows as it does now, node, top }
    unfolded = new Set(); // those applied that are open: the chat is drawn anew while they're read
  const of = (card) => all.filter((x) => x.card === card),
    count = (n) => `${n} ${n === 1 ? 'change' : 'changes'}`;
  function chip(x) {
    const c = desk.card(x.at);
    return cardChip({ el, icon }, { ...c, name: x.name, n: desk.numberOf?.(x.at) }, `Go to ${x.name}`, () => c?.go());
  }
  const text = (...parts) => el('pre', { class: 'note-text' }, ...parts);
  /** A passage with what goes and what comes, in one text where that reads well. */
  function changed(p) {
    // As it's written when that says more: boxes that begin with another sign now.
    const same = signs(p.was).startsWith(signs(p.now)) || signs(p.now).startsWith(signs(p.was)),
      [was, now] = same && read(p.was) !== read(p.now) ? [read(p.was), read(p.now)] : [p.was, p.now];
    if (!now) return text(el('del', {}, was));
    const all = changeIn(was, now),
      apart = all.every((x) => x.is !== 'same') && was.length + now.length > 60 ? 'apart' : '';
    return text(
      all.map((x) => (x.is === 'same' ? x.text : el(x.is === 'was' ? 'del' : 'ins', { class: apart }, x.text))),
    );
  }
  /** What each kind of change is called, its icon, and its text. */
  function said(p) {
    if (p.do === 'title') return ['pencil', 'Change the title', changed(p)];
    if (p.do === 'tick') return ['check', 'Tick', text(p.now)];
    if (p.do === 'clear') return ['minus', 'Untick', text(p.now)];
    if (p.do === 'change') return p.gone ? ['trash', 'Take out', changed(p)] : ['pencil', 'Change', changed(p)];
    const it = el('ins', {}, read(p.now));
    if (p.at === 'after') return ['plus', 'Add', text(read(p.beside), '\n', it)];
    if (p.at === 'before') return ['plus', 'Add', text(it, '\n', read(p.beside))];
    return ['plus', p.at === 'top' ? 'Add at the top' : 'Add at the end', text(it)];
  }
  const lines = (x) =>
    el(
      'ol',
      {},
      x.parts.map((p) => {
        const [sign, word, what] = said(p);
        return el('li', {}, icon(sign), el('div', {}, el('b', {}, word), what));
      }),
    );
  const undo = async (x, told) => (await desk.noteSaved(x.note)) || (await told('agent', { do: 'undo', id: x.id }));
  /** One that was applied: what it did, folded, and Undo while nothing came after it. */
  const did = (x, told, tell) =>
    el(
      'div',
      { class: 'card-root talk-next talk-board talk-done' },
      el(
        'details',
        {
          open: unfolded.has(x.id),
          ontoggle: (e) => e.currentTarget.isConnected && unfolded[e.currentTarget.open ? 'add' : 'delete'](x.id),
        },
        el(
          'summary',
          {},
          icon('unfold'),
          el('span', {}, `Made ${count(x.parts.length)}${x.at === x.card ? '' : ` to ${x.name}`}`),
        ),
        lines(x),
      ),
      el(
        'div',
        { class: 'talk-ends' },
        x.undo
          ? el(
              'button',
              {
                type: 'button',
                class: 'plain',
                onclick: async (e) => {
                  const b = e.currentTarget;
                  b.disabled = true;
                  const no = await undo(x, told);
                  tell(no || 'The note is as it was before.', !!no);
                  b.disabled = false;
                },
              },
              'Undo',
            )
          : null,
        iconButton('close', 'Put this away. The note’s versions keep it', async (e) => {
          const b = e.currentTarget;
          b.disabled = true;
          tell(await told('agent', { do: 'away', id: x.id }), true);
          b.disabled = false;
        }),
      ),
      x.undo ? null : el('small', {}, 'The note changed since. Its versions can take it back.'),
    );
  /** What one that waits says, over its buttons. */
  const says = (x) => [
    x.stamp
      ? lines(x)
      : el(
          'p',
          { class: 'talk-reach' },
          icon('info'),
          el('span', {}, 'The note is different now, so this can’t be made any more. Ask again if you still want it.'),
        ),
    farLine(el, icon, x.from),
    x.why ? el('p', { class: 'talk-why' }, `Its reason: “${x.why}”`) : null,
  ];
  /** what: 'apply' or 'cancel'. Answers what went wrong, or ''. */
  const answer = async (x, what, told) =>
    (what === 'apply' && (await desk.noteSaved(x.note))) ||
    (await told('agent', { do: what, id: x.id, stamp: x.stamp }));
  function waits(x, told, tell) {
    const key = x.id + (x.stamp || ''),
      had = seen.get(x.id),
      now = had?.key === key && had.node.isConnected ? had : { key, at: performance.now() };
    seen.set(x.id, now);
    const press = (what) => async (e) => {
      const both = [...e.currentTarget.parentNode.children];
      for (const b of both) b.disabled = true;
      const no = await answer(x, what, told);
      tell(no, true);
      if (no) for (const b of both) b.disabled = false;
    };
    const button = (name, what, kind) =>
      el('button', { type: 'button', class: kind, onclick: (e) => late(press(what), now.at)(e) }, name);
    now.node = el(
      'section',
      { class: 'card-root talk-next talk-board', 'data-asks': '', 'aria-label': `Suggested changes to ${x.name}` },
      x.at === x.card
        ? el('b', {}, `Claude Code suggested ${count(x.parts.length)}`)
        : el('p', {}, el('b', {}, `Claude Code suggested ${count(x.parts.length)} to`), ' ', chip(x)),
      says(x),
      el(
        'div',
        { class: 'talk-yes' },
        button('Cancel', 'cancel', 'plain'),
        x.stamp ? button('Apply', 'apply', 'card-go') : null,
      ),
    );
    // Drawn again in another place, the buttons take no press for a moment either.
    requestAnimationFrame(() => {
      const { top } = now.node.getBoundingClientRect();
      if (now.top !== undefined && Math.abs(top - now.top) > 4) now.at = performance.now();
      now.top = top;
    });
    return now.node;
  }
  return {
    got: (list) => {
      all = list || [];
      for (const id of seen.keys()) if (!all.some((x) => x.id === id && !x.done)) seen.delete(id);
    },
    of,
    waits: () => all.filter((x) => !x.done),
    says,
    answer,
    undo,
    view: (card, told, tell) => of(card).map((x) => (x.done ? did : waits)(x, told, tell)),
  };
}
