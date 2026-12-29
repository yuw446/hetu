// The Invite tree card: who invited whom, back to the owner. It only shows the invitations that are there (src/cards/invites.js). Inviting
// someone and cutting them off stay on the account page. It's for the owner alone, so nothing of it is kept in the browser or goes out by a socket.
import { api } from '../shared/api.js';
import { dayOf } from '../shared/day.js';
import { belowOf, drawingOf, kidsOf, lineOf, namesOf, stepFrom } from './invites-rules.js';
import { vouchesOn } from './invites-vouches.js';

const EVERY = 60_000,
  SMALLEST = 0.75; // ms between looks; how far a big tree is shrunk before it scrolls
const SVG = 'http://www.w3.org/2000/svg';
const people_ = (n) => `${n.toLocaleString('en-US')} ${n === 1 ? 'person' : 'people'}`;
const and = (all) => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`);

/** h: the desk's helpers. */
export function makeInvites(h) {
  const { el, fill, iconButton } = h,
    views = new Set();
  let people = null,
    vouches = [],
    trouble = '',
    timer = 0,
    turn = 0;

  async function look() {
    clearTimeout(timer);
    for (const v of views)
      if (v.root.isConnected) v.seen = true;
      else if (v.seen) views.delete(v);
    if (!views.size) return;
    const mine = ++turn;
    let r = null;
    try {
      const a = await api('/desk/api/invites', { signal: AbortSignal.timeout(15_000) });
      if (a.ok) r = await a.json();
    } catch {}
    if (mine !== turn) return;
    if (Array.isArray(r?.people)) {
      people = r.people;
      vouches = r.vouches || [];
      trouble = '';
    } else trouble = 'The invitations didn’t come. Check your connection.';
    for (const v of views) v.show();
    if (!document.hidden) timer = setTimeout(look, EVERY);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearTimeout(timer);
    else if (views.size) look();
  });

  function view(p) {
    let chosen = '',
      drawn = '',
      size = null,
      placed = false;
    const lines = document.createElementNS(SVG, 'svg'),
      dots = new Map(),
      tip = `tip-${p.id}`;
    lines.setAttribute('aria-hidden', 'true');
    const tree = el('div', { class: 'invites-tree', role: 'tree', 'aria-label': 'Who invited whom' }),
      room = el('div', { class: 'invites-room' }, tree),
      scroll = el('div', { class: 'invites-scroll' }, room);
    const none = el('p', { class: 'card-empty' }),
      who = el('b'),
      way = el('span'),
      facts = el('span'),
      about = el('div', { class: 'invites-about card-copy', role: 'status' }, who, way, facts);
    const count = el('b', {}, '–'),
      unit = el('span', {}, 'people');
    const again = el(
      'button',
      {
        type: 'button',
        onclick: async () => {
          again.disabled = true;
          again.setAttribute('aria-busy', 'true');
          await look();
          again.disabled = false;
          again.removeAttribute('aria-busy');
        },
      },
      'Try again',
    );
    const said = el('span'),
      bad = el('p', { class: 'card-said bad', role: 'status', hidden: true }, said, again);
    const info = el(
      'span',
      { class: 'card-info' },
      iconButton('info', 'About', () => {}, { 'aria-expanded': 'false', 'aria-describedby': tip }),
      el(
        'span',
        { class: 'card-tip', id: tip, role: 'tooltip' },
        'Only you can see this. A filled dot may invite others. Someone invited into several apps stands where their first invitation puts them. The handshake shows who vouches for whom, once both agreed. People the server’s settings let in aren’t here, since nobody invited them.',
      ),
    );
    const vouch = vouchesOn(h, {
      id: tip,
      and,
      turned: () => {
        look_.classList.toggle('vouches', vouch.on());
        choose(chosen);
        tally();
      },
    });
    const bar = el(
      'div',
      { class: 'card-bar' },
      el('p', { class: 'card-figure' }, count, ' ', unit, vouch.more),
      iconButton('open', 'Invite people or cut someone off, on the account page', () =>
        window.open('/account', '_blank', 'noopener'),
      ),
      info,
      vouch.button,
    );
    const look_ = el('div', { class: 'card-look full invites-look' }, scroll, none),
      root = el('div', { class: 'card-root' }, look_, about, bad, bar);

    /** The count in the bar: of people, or of vouches while those show. */
    function tally() {
      const { n, unit: of } =
        vouch.on() && people?.length
          ? vouch.count()
          : { n: people?.length, unit: people?.length === 1 ? 'person' : 'people' };
      if (!vouch.on()) vouch.more.textContent = '';
      count.textContent = n?.toLocaleString('en-US') ?? '–';
      unit.textContent = of;
    }
    /** Show someone, and the way from the root to them. */
    function choose(email, focus = false) {
      chosen = email;
      const on = new Set(lineOf(people, email));
      for (const [e, b] of dots) {
        b.classList.toggle('on', on.has(e));
        b.setAttribute('aria-selected', String(e === email));
        b.tabIndex = e === email ? 0 : -1;
      }
      for (const l of [...lines.children]) {
        const lit = on.has(l.dataset.to);
        if (lit !== l.classList.contains('on')) {
          l.classList.toggle('on', lit);
          if (lit) lines.append(l);
        }
      }
      const near = vouch.choose(email);
      for (const [e, b] of dots) b.classList.toggle('vouch-far', vouch.on() && !!email && !near.has(e));
      const names = namesOf(people),
        kids = kidsOf(people),
        x = people.find((q) => q.email === email),
        mine = kids.get(email).length,
        more = belowOf(kids, email) - mine;
      const brought = mine
        ? `${email ? 'Brought in' : 'You invited'} ${people_(mine)}${more ? `, who brought in ${more.toLocaleString('en-US')} more` : ''}.`
        : '';
      who.textContent = email || 'You';
      way.textContent = email
        ? lineOf(people, email)
            .map((e) => names.get(e))
            .join(' › ')
        : 'Everyone here goes back to you.';
      facts.textContent = x
        ? [...said_(x, names), brought || (x.may ? 'May invite others.' : '')].filter(Boolean).join(' ')
        : brought;
      if (vouch.on()) [who.textContent, way.textContent, facts.textContent] = vouch.says(email);
      for (const n of [who, way, facts]) n.title = n.textContent;
      if (focus) {
        const b = dots.get(email);
        b.focus({ preventScroll: true });
        b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    }
    /** Which apps someone was let into, since when, and by whom where that's someone else. */
    function said_(x, names) {
      const same = x.apps.filter((a) => a.by === (x.lost || x.by)),
        other = x.apps.filter((a) => !same.includes(a));
      return [
        `${and(same.map((a) => a.name))} since ${dayOf(x.since)}.`,
        ...other.map((a) => `${a.name} by ${a.by ? names.get(a.by) || a.by : 'you'}.`),
        x.lost ? `Invited by ${x.lost}, who isn’t here any more.` : '',
      ];
    }
    function fit() {
      if (!size || !scroll.clientWidth) return;
      const c = getComputedStyle(scroll),
        side = parseFloat(c.paddingLeft),
        wide = scroll.clientWidth - 2 * side,
        high = scroll.clientHeight - 2 * parseFloat(c.paddingTop),
        by = Math.max(SMALLEST, Math.min(1, wide / size.width, high / size.height));
      room.style.width = `${size.width * by}px`;
      room.style.height = `${size.height * by}px`;
      tree.style.transform = by < 1 ? `scale(${by})` : '';
      if (!placed) {
        placed = true;
        scroll.scrollLeft = side + size.spots.get('').x * by - scroll.clientWidth / 2;
      }
    }
    function draw() {
      const had = tree.contains(document.activeElement),
        names = namesOf(people),
        kids = kidsOf(people);
      size = drawingOf(people);
      dots.clear();
      tree.style.width = `${size.width}px`;
      tree.style.height = `${size.height}px`;
      lines.replaceChildren(
        ...size.lines.map(({ to, d }) => {
          const l = document.createElementNS(SVG, 'path');
          l.setAttribute('d', d);
          l.dataset.to = to;
          return l;
        }),
      );
      vouch.draw(people, vouches, size, names);
      const one = (email, x) => {
        const s = size.spots.get(email),
          row = x ? kids.get(x.by) : [x],
          b = el(
            'button',
            {
              type: 'button',
              role: 'treeitem',
              class: !x ? 'root' : x.may ? 'may' : null,
              title: email || null,
              style: { left: `${s.x}px`, top: `${s.y}px` },
              'aria-level': String(s.level + 1),
              'aria-posinset': String(row.indexOf(x) + 1),
              'aria-setsize': String(row.length),
              onclick: () => choose(email),
            },
            el('span', { class: 'invites-dot' }),
            el('span', {}, names.get(email)),
          );
        dots.set(email, b);
        return b;
      };
      fill(
        tree,
        lines,
        vouch.layer,
        one('', undefined),
        people.map((x) => one(x.email, x)),
      );
      if (!dots.has(chosen)) {
        chosen = '';
        placed = false;
      }
      choose(chosen, had);
      fit();
    }
    tree.addEventListener('keydown', (e) => {
      if (
        !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home'].includes(e.key) ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey
      )
        return;
      e.preventDefault();
      e.stopPropagation();
      choose(stepFrom(people, chosen, e.key), true);
    });
    new ResizeObserver(fit).observe(scroll);

    const v = {
      root,
      seen: false,
      show() {
        const has = !!people?.length,
          key = JSON.stringify([people, vouches]);
        said.textContent = trouble;
        bad.hidden = !trouble;
        none.textContent = !people
          ? trouble
            ? ''
            : 'Getting the invitations…'
          : 'Nobody is invited yet. The arrow below opens the page where you invite someone.';
        none.setAttribute('aria-busy', String(!people && !trouble));
        none.hidden = has || (!people && !!trouble);
        scroll.hidden = !has;
        about.hidden = !has;
        vouch.button.disabled = !has;
        if (has && key !== drawn) draw();
        drawn = key;
        tally();
      },
    };
    views.add(v);
    v.show();
    if (!turn || trouble || !people) look();
    else if (views.size === 1) look();
    return root;
  }
  return { view };
}
