// Who vouches for whom, as arrows over an Invite tree card (invites.js), while its handshake button is pressed. People ask, answer and end
// vouches in Settings (settings/vouching.js). The card only shows those that both agreed to.
import { countOf, curvesOf } from './vouch-curves.js';

const SVG = 'http://www.w3.org/2000/svg';
const make = (name, attrs) => {
  const n = document.createElementNS(SVG, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
};

/** id: the card's. and(names): them in a sentence. turned(): the button was pressed. */
export function vouchesOn({ el, iconButton }, { id, and, turned }) {
  const layer = make('svg', { class: 'vouch-curves', 'aria-hidden': 'true' }),
    tip = `${id}-vouch-tip`,
    more = el('span', { class: 'vouch-count' });
  let on = false,
    vouches = [],
    curves = [],
    names = new Map(),
    missing = 0;
  const button = iconButton(
    'handshake',
    'Show who vouches for whom',
    () => {
      on = !on;
      button.setAttribute('aria-pressed', String(on));
      button.classList.toggle('held', on);
      turned();
    },
    { 'aria-pressed': 'false' },
  );

  /** all: every vouch. size: the drawing (drawingOf). */
  function draw(people, all, size, called) {
    names = called;
    curves = curvesOf(people, all, size.spots, names);
    vouches = all.filter((v) => size.spots.has(v.from) && size.spots.has(v.to));
    const defs = make('defs', {}),
      point = make('marker', {
        ...{ id: tip, viewBox: '0 0 8 8', refX: 5, refY: 4, markerWidth: 7, markerHeight: 7 },
        ...{ markerUnits: 'userSpaceOnUse', orient: 'auto-start-reverse' },
      });
    point.append(make('path', { class: 'vouch-point', d: 'M0 .5 7 4 0 7.5z' }));
    defs.append(point);
    layer.replaceChildren(
      defs,
      ...curves.map((c) =>
        make('path', {
          class: 'vouch',
          d: c.d,
          'marker-end': `url(#${tip})`,
          ...(c.both ? { 'marker-start': `url(#${tip})` } : {}),
        }),
      ),
    );
    // Those with someone nobody invited, whom the server's settings let in.
    missing = all.length - vouches.length;
  }
  /** Lights up someone's own, and answers who's at their other ends, themselves too. */
  function choose(email) {
    const near = new Set([email]);
    [...layer.querySelectorAll('.vouch')].forEach((path, i) => {
      const c = curves[i],
        theirs = !!email && (c.from === email || c.to === email);
      path.classList.toggle('on', theirs);
      path.classList.toggle('off', !!email && !theirs);
      if (theirs) near.add(c.from).add(c.to);
    });
    return near;
  }
  /** The lines under the tree about someone, or about all. */
  function says(email) {
    if (!email)
      return vouches.length
        ? [
            'Everyone',
            'An arrow goes from someone to the person they vouch for.',
            missing ? `${missing} more, with people nobody invited, can’t be drawn.` : 'Press someone for only theirs.',
          ]
        : [
            'Everyone',
            missing ? `${missing} with people nobody invited can’t be drawn.` : 'Nobody vouches for anyone yet.',
            'People do that in Settings, under Vouching.',
          ];
    const list = (is, other) => vouches.filter((v) => v[is] === email).map((v) => names.get(v[other])),
      theirs = list('from', 'to'),
      by = list('to', 'from');
    return [
      email,
      theirs.length ? `Vouches for ${and(theirs)}.` : 'Vouches for nobody.',
      by.length ? `${and(by)} ${by.length > 1 ? 'vouch' : 'vouches'} for them.` : 'Nobody vouches for them.',
    ];
  }
  /** The count in the bar: { n, unit }. */
  function count() {
    const { all, across } = countOf(curves);
    more.textContent = on && across ? `${across} between branches` : '';
    return { n: all, unit: all === 1 ? 'vouch' : 'vouches' };
  }
  return { layer, button, more, draw, choose, says, count, on: () => on };
}
