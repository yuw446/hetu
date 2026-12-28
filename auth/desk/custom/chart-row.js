// The row under a card that has a chart of its own in its code (shapes.js): use it for every chart, or for those that ask for it by its name, and the way back.
// The desk draws it in Hetu's own look (data-own-look). The card's code can't press it, and isn't told.
import { settledRow } from './look-row.js';

/** el: the desk's. draws: { list(), use(card, { as, made, key }), stop(as) }, each of the two answering what went wrong or ''. root: where the row goes. chart: { name, key } as it is in the card's code now. */
export function makeChartRow({ el, fill }, { draws, root, card, made, chart, given = () => false }) {
  const settled = settledRow(root),
    says = el('span', { class: 'look-says', role: 'status' }),
    does = el('span', { class: 'look-does' }),
    more = el('div', { class: 'look-more' });
  let busy = false,
    wrong = '',
    shown = '',
    watch = 0;
  fill(root, el('div', { class: 'made-look card-root', 'data-own-look': '' }, says, does, more));
  root.hidden = false;
  const run = async (go) => {
    busy = true;
    wrong = '';
    draw(true);
    wrong = await go();
    busy = false;
    draw(true);
  };
  const button = (words, go, kind = '') =>
    el(
      'button',
      {
        type: 'button',
        class: kind || null,
        disabled: busy || null,
        onclick: (e) => {
          if (!busy && settled.takes(e)) run(go);
        },
      },
      words,
    );
  function draw(anyway = false) {
    const all = draws.list(),
      at = (as) => all.find((d) => d.as === as),
      its = (d) => d?.made === made,
      every = at('chart'),
      named = at(chart.name);
    const key = JSON.stringify([all.map((d) => [d.as, d.made, d.key]), given()]);
    if (key === shown && !anyway) return;
    if (key !== shown) settled.anew();
    shown = key;
    const old = [every, named].some((d) => its(d) && d.key !== chart.key),
      focused = root.contains(document.activeElement);
    const use = (as) => () => draws.use(card, { as, made, key: chart.key });
    fill(
      says,
      its(every)
        ? 'Draws every chart'
        : its(named)
          ? `Drawn where a card asks for “${chart.name}”`
          : `A chart of its own, “${chart.name}”`,
    );
    const row = (as, d, words) =>
      its(d)
        ? [
            d.key !== chart.key ? button('Use the new version', use(as), 'look-use') : null,
            button(as === 'chart' ? 'Back to Hetu’s own' : 'Stop using its name', () => draws.stop(as)),
          ]
        : button(words, use(as), as === 'chart' ? 'look-use' : '');
    fill(does, row(chart.name, named, `Use as “${chart.name}”`), row('chart', every, 'Use for every chart'));
    fill(
      more,
      wrong ? el('p', { class: 'bad' }, wrong) : null,
      old ? el('p', {}, 'Its code has changed since your press. The one from then is still in use.') : null,
      !its(every) && every ? el('p', {}, `“${every.name}” draws every chart now.`) : null,
      !its(named) && named ? el('p', {}, `Another card is in use as “${chart.name}” now.`) : null,
      given()
        ? el(
            'p',
            {},
            'This card’s code came from someone else. It gets the numbers of each chart it draws, and can’t send them anywhere.',
          )
        : null,
    );
    more.hidden = !more.childNodes.length;
    if (focused && !root.contains(document.activeElement))
      does.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
  }
  draw();
  watch = setInterval(() => (root.isConnected ? settled.moved() : clearInterval(watch)), 250);
  return {
    draw,
    end() {
      clearInterval(watch);
      fill(root);
      root.hidden = true;
    },
  };
}
