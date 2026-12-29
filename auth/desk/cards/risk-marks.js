// How the risks of agents/risks.js are drawn: the symbols on a card's bar with their list, the rows in a question, and the line before Start.
// A symbol alone is only on a card's bar, where its list is one press away. Wherever something is asked, each has its word and its reason, all are
// shown, and with none it says so: an empty place would read as a promise.
import { came } from '../friends/came.js';
import { byKind, mixOf, NONE, RISKS, risksAhead, risksOfPane } from '../agents/risks.js';
import { asRun } from '../agents/board-ai.js';
import { everyName } from '../agents/uses.js';
import { joined, ownId } from '../boards/nest.js';
import { icon } from '../shared/icons.js';
import { colourCss, openBeside } from './dress.js';

const SHOWN = 3; // on a bar, then a number

/** A kind's symbol, in its colour. */
function symbol(kind) {
  const svg = icon(RISKS[kind].icon);
  svg.style.color = colourCss(RISKS[kind].colour);
  return svg;
}
const listed = (names) => new Intl.ListFormat('en-GB').format(names);
/** One row each: symbol, word and what brings it. says: [[why, [names]]], or none for the kind's own sentence. together: what's worse as a pair. */
export const riskList = (el, rows, together = '') =>
  el(
    'div',
    { class: 'risk-list' },
    rows.length
      ? el(
          'ul',
          {},
          rows.map(({ kind, says = [] }) =>
            el(
              'li',
              {},
              symbol(kind),
              el(
                'div',
                {},
                el('b', {}, RISKS[kind].word),
                (says.length ? says : [[RISKS[kind].says, []]]).map(([why, names]) =>
                  el(
                    'small',
                    {},
                    names.length
                      ? `${everyName(names)
                          .map((n) => `“${n}”`)
                          .join(', ')}: ${why}`
                      : why,
                  ),
                ),
              ),
            ),
          ),
        )
      : el('p', {}, NONE),
    together ? el('p', { class: 'risk-mix' }, together) : null,
  );
/** The same from what the rules found ([{ kind, by, why }]). nameOf(card): its name, or '' for the card it's all about. */
export const riskRows = (risks, nameOf) =>
  byKind(risks).map(({ kind, by }) => {
    const says = new Map(); // a reason → the cards that bring it
    for (const { card, why } of by) says.set(why, [...(says.get(why) || []), nameOf(card)].filter(Boolean));
    return { kind, says: [...says] };
  });
/** Symbols with their words, in a line. */
export const riskWords = (el, kinds) =>
  el(
    'span',
    { class: 'risk-words' },
    kinds.map((k) => el('span', { title: RISKS[k].says }, symbol(k), RISKS[k].word)),
  );

/** desk: { el, iconButton, S, board(), paneEls, made (made.js), titleFor(id) }, the last two read when they're needed. */
export function makeRiskMarks(desk) {
  const { el, iconButton, S, paneEls } = desk;
  const facts = {
    hosts: (p) => desk.made.here?.codeOf(p.id)?.hosts ?? null,
    asRun: (p, b) => asRun(p, b.ai),
  };
  const boards = () => joined(S.boards, true),
    named = (id) => desk.titleFor([...paneEls.keys()].find((x) => ownId(x) === id) || id);
  let later = 0,
    tries = 0;

  function open(p, button) {
    const id = ownId(p.id),
      all = boards(),
      rows = riskRows(risksAhead(all, id, facts), (x) => (x === id ? '' : named(x))),
      pop = openBeside(
        {
          el,
          title: 'What it may do',
          label: `What ${desk.titleFor(p.id)} may do`,
          beside: button,
          restore: () => paneEls.get(p.id)?.querySelector('.pane-bar > .risks'),
          kind: 'risk-pop',
          head: iconButton('close', 'Close', () => pop.close()),
        },
        riskList(el, rows, mixOf(all, id, facts)),
        el('p', { class: 'dress-about' }, 'This counts the cards its cords lead to.'),
      );
    pop.root.querySelector('button').focus({ preventScroll: true });
  }
  /** The symbols on every card's bar, of what the card does itself. A bar changes only when its card's do. */
  function show() {
    clearTimeout(later);
    later = 0;
    const b = board();
    let waits = false;
    for (const [id, node] of paneEls) {
      const p = b?.layout.panes.find((x) => x.id === id),
        bar = node.querySelector(':scope > .pane-bar'),
        was = bar?.querySelector(':scope > .risks');
      if (!p || !bar) continue;
      const coming = p.app === 'made' && !facts.hosts(p); // its code isn't here yet, so nothing's said of it
      waits ||= coming;
      const kinds = coming || came.has(id) ? [] : byKind(risksOfPane(S.boards, b, p, facts)).map((x) => x.kind),
        key = kinds.join(' ');
      if ((was?.dataset.kinds || '') === key) continue;
      was?.remove();
      if (!kinds.length) continue;
      const words = kinds.map((k) => RISKS[k].word).join(', '),
        button = el(
          'button',
          {
            type: 'button',
            class: 'risks',
            'data-kinds': key,
            'aria-haspopup': 'dialog',
            'aria-label': `What it may do: ${words}`,
            title: words,
            onclick: () => {
              const now = board()?.layout.panes.find((x) => x.id === id);
              if (now) open(now, button);
            },
          },
          kinds.slice(0, SHOWN).map((k) => symbol(k)),
          kinds.length > SHOWN ? el('span', {}, `+${kinds.length - SHOWN}`) : null,
        );
      bar.querySelector(':scope > .title').after(button);
    }
    if (!waits) tries = 0;
    else if (tries < 7)
      later = setTimeout(
        () => {
          tries++; // only a look of its own counts: the board changes often while it opens
          show();
        },
        400 * 2 ** tries,
      );
  }
  const board = () => desk.board();

  /** The line in the bar with Start: every kind that pressing it lets these cards do, with which bring it. ais: the AIs they use, by name. */
  function ahead(panes, ais) {
    const all = boards(),
      found = new Map();
    for (const p of panes) for (const r of risksAhead(all, ownId(p.id), facts)) found.set(`${r.kind} ${r.by}`, r);
    const kinds = byKind([...found.values()]);
    return el(
      'span',
      { class: 'risk-line' },
      kinds.length
        ? kinds.map(({ kind, by }) => {
            const names = everyName([...new Set(by.map((x) => x.card))].map(named)),
              who = names.length > 3 ? `${names.length} cards` : listed(names);
            return el(
              'span',
              {},
              symbol(kind),
              el(
                'span',
                {},
                el('b', {}, RISKS[kind].word),
                ' ',
                el('small', {}, kind === 'money' && ais.length ? `${who}, with ${listed(ais)}` : who),
              ),
            );
          })
        : NONE,
    );
  }
  return { show, ahead };
}
