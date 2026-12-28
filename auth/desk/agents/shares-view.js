// Work that the board's Claude Code hands to several cards (src/agents/shares.js), at the end of the board's chat: the list with Cancel and Start, then how
// each card is doing, with Stop, and what came of it, folded. The server makes the list and tries it anew on Start.
import { late } from '../shared/late.js';
import { cardChip } from './card-chip.js';
import { listed, mayLine } from './read-for.js';
import { makeBrief } from './talk-long.js';

/** How a part stands: its icon and words. */
const STANDS = {
  waits: ['clock', 'Waits its turn'],
  on: ['bolt', 'At work'],
  done: ['check', 'Done'],
  failed: ['info', 'Didn’t work'],
  stopped: ['close', 'Stopped'],
};
const many = (n) => `${n} ${n === 1 ? 'card' : 'cards'}`;

/** desk: as talks.js has it. Answers { got(all), of(card), view(card, told, tell) }, as board-offer.js. */
export function makeSharesView({ el, icon }, desk) {
  let all = [];
  const seen = new Map(), // the list of a board's chat: { key, at: since when it shows as it does now }
    unfolded = new Set(),
    brief = makeBrief({ el, icon });
  const of = (card) => all.find((x) => x.card === card);
  function chip({ card, name }) {
    const c = desk.card(card);
    return cardChip({ el, icon }, { ...c, name, n: desk.numberOf?.(card) }, `Go to ${name}`, () => c?.go());
  }
  /** x: its list. Each card has a short note, and the whole message to it under "Details". Before Start that's open where text from outside was read, since that can be in it. */
  const row = (x, p, stands) =>
    el(
      'li',
      { class: `share-${p.state}` },
      icon(stands ? STANDS[p.state][0] : 'enter'),
      el(
        'div',
        {},
        el(
          'span',
          { class: 'talk-end' },
          chip(p),
          stands
            ? [
                ' ',
                el(
                  'span',
                  { class: 'talk-which' },
                  p.state === 'done' && p.suggested ? 'Change ready' : STANDS[p.state][1],
                ),
              ]
            : null,
        ),
        brief(`${x.id} ${p.card} ${stands}`, {
          note: p.note,
          text: p.part,
          open: !stands && !!x.wary,
          of: `the whole message to ${p.name}`,
        }),
        p.why ? el('p', { class: 'talk-why' }, p.why) : null,
      ),
    );
  const titleOf = (x) => `Claude Code would hand work to ${many(x.parts.length)}`;
  /** Under the list, before Start: why, what the runs may read, and what they cost. */
  const about = (x) => [
    x.why ? el('p', { class: 'talk-why' }, `Its reason: “${x.why}”`) : null,
    mayLine(el, icon, x.may, 'Each card’s run'),
    x.wary
      ? el(
          'p',
          { class: 'talk-reach' },
          icon('info'),
          el(
            'span',
            {},
            `Text from outside Hetu or from another board${x.from ? ` (${listed(x.from)})` : ''} was read for this. Look at each card’s details before you start it.`,
          ),
        )
      : null,
    el(
      'p',
      { class: 'talk-reach' },
      icon('info'),
      el(
        'span',
        {},
        x.stamp
          ? `Takes ${x.runs} runs of Claude Code. ${x.today} of the usual 20 a day ${x.today === 1 ? 'is' : 'are'} used. Each card’s change waits for you.`
          : 'A card in it was closed or is gone, or it’s too old by now, so it can’t be started. Ask again if you still want it.',
      ),
    ),
  ];
  /** what: 'start' or 'drop'. Answers what went wrong, or ''. */
  const answer = async (x, what, told) =>
    (what === 'start' && (await desk.saved())) || (await told('agent', { do: what, id: x.id, stamp: x.stamp }));
  function view(card, told, tell) {
    const x = of(card);
    if (!x) {
      seen.delete(card);
      return null;
    }
    const n = x.parts.length,
      key = `${x.id} ${x.state} ${x.stamp ?? ''}`,
      had = seen.get(card),
      since = had?.key === key ? had.at : performance.now();
    seen.set(card, { key, at: since });
    const button = (name, what, kind) =>
      el(
        'button',
        {
          type: 'button',
          class: kind,
          onclick: (e) =>
            late(async () => {
              const both = [...e.currentTarget.parentNode.children];
              for (const b of both) b.disabled = true;
              const no = await answer(x, what, told);
              tell(no, true);
              if (no) for (const b of both) b.disabled = false;
            }, since)(e),
        },
        name,
      );
    if (['done', 'stopped'].includes(x.state))
      return el(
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
            `${x.state === 'done' ? 'Handed work to' : 'Stopped: work for'} ${many(n)}`,
          ),
          el(
            'ol',
            {},
            x.parts.map((p) => row(x, p, true)),
          ),
        ),
      );
    const waits = x.state === 'waits';
    return el(
      'section',
      {
        class: 'card-root talk-next talk-board talk-shares',
        ...(waits ? { 'data-asks': '' } : {}),
        'aria-label': 'Work for several cards',
      },
      el(
        'b',
        {},
        waits ? titleOf(x) : x.state === 'after' ? 'All cards are done. It’s looking them over' : `Work in ${many(n)}`,
      ),
      el(
        'ol',
        {},
        x.parts.map((p) => row(x, p, !waits)),
      ),
      waits ? about(x) : null,
      el(
        'div',
        { class: 'talk-yes' },
        waits ? button('Cancel', 'drop', 'plain') : button('Stop', 'drop', 'plain'),
        waits && x.stamp ? button('Start', 'start', 'card-go') : null,
      ),
    );
  }
  return {
    got: (list) => {
      all = list || [];
    },
    of,
    waits: () => all.filter((x) => x.state === 'waits'),
    says: (x) => [
      el(
        'ol',
        {},
        x.parts.map((p) => row(x, p, false)),
      ),
      ...about(x),
    ],
    titleOf,
    answer,
    view,
  };
}
