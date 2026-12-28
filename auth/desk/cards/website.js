// A Website card: a page of theirs that anyone can open, as a card. It shows the picture plugged into it, as the page does, and what's done on that picture
// goes out as cords, so a click's way can be seen and changed on the board. src/cards/site.js puts the same cords on the page itself.
//
// What it shows is the board's own picture, or, once Page is pressed, the real page run in the card (site-page.js). Never both: the one that isn't shown rests.
//
// Nothing here loads the page that's online, and nothing a visitor does comes back: what goes out of this card was done here, by the person at this board.
// It gives nothing in answer to what comes in, which is why its cords may lead back to its own picture (fromSite in ../cords/patch.js).
import { startsByStats, wild } from '../cords/patch.js';
import { api } from '../shared/api.js';
import { visitsView } from './visits.js';
import { LEAVING, leavingOf } from './leaving-rules.js';
import { pageParts } from './page-parts.js';
import { KNOWN, MOST, WIDE, idFrom, nameOf, ratioOf, safeShapes, shapesOf } from './shape-rules.js';
import { lettersView } from './letters.js';
import { chainInto, outline } from './shaping.js';
import { realPage } from './site-page.js';
import { pressChain, siteOf } from './site-press.js';

const STILL = 6; // px a pointer may move between its press and its end, and still make a click

/** What the card shows of it: { label, links: [name] }, or null. */
export function footSays(parts) {
  const says = pageParts(parts);
  return says && { label: says.label, links: says.links.map((l) => l.text) };
}

/** Where on a picture a pointer is: `at` across and `press` down, 0 to 1 each, or null beside it. box: the element's. w, h: the picture's own size, which
 *  is shown whole in the middle of the box, with black beside it or above and below. */
export const placeOn = (box, x, y, w, h) => {
  const { at, press } = placeBy(box, x, y, w, h);
  return at >= 0 && at <= 1 && press >= 0 && press <= 1 ? { at, press } : null;
};
/** The same, but less than 0 or more than 1 beside the picture, where a page can have something to press too. ratio: the picture's. */
const placeBy = (box, x, y, w = box.width, h = box.height) => {
  const k = Math.min(box.width / w, box.height / h),
    at = (x - box.left - (box.width - w * k) / 2) / (w * k),
    press = (y - box.top - (box.height - h * k) / 2) / (h * k);
  return { at, press, ratio: w / h };
};

/** h: the desk's helpers. watch(p, how): a view of the video that comes in (video.js). made: the custom cards. page(id): the texts plugged into Page.
 *  shaping: which shape of screen is on show (shaping.js). set(id, change): changes the card, unless it's locked. menuUnder: a list under a button.
 *  open(id, from): the window that puts it online. here(): the open board's id. flowSoon(): send texts along the cords. */
export function makeWebsite(h, { watch, made, layout, page, open, flash, here, flowSoon, shaping, menuUnder, set }) {
  const { el, fill, iconButton } = h,
    views = new Map(),
    asPage = new Set(); // the cards that show the real page. This page's only, like the shape: a board opens with its own picture
  let online = null, // { host, sites }, once it's known
    given = ''; // the texts that went out by Stats, to tell when one changed

  const asks = (p) => !!made.here?.codeOf(p.id)?.hosts.length;
  /** Whether what's done here may leave by an outlet now. A card behind it may have changed since its cord was plugged in. */
  const may = (id, out) => !wild(layout(), asks).some((c) => c.from === id && c.out === out);
  const mine = (id) => online?.sites.find((s) => s.card === id) || null;
  /** The message box of its page: { site, online, on, count, fresh }. Also of one that went offline, while there are messages left in it. */
  const boxOf = (id) => {
    const s = mine(id),
      boxes = online?.boxes ?? [];
    if (s) return { count: 0, fresh: 0, ...boxes.find((b) => b.site === s.name), site: s.name, online: true };
    return boxes.find((b) => b.card === id && b.count && !online.sites.some((x) => x.name === b.site)) || null;
  };

  async function look() {
    try {
      const r = await api('/desk/api/site/names');
      if (r.ok) online = await r.json();
    } catch {} // offline: what it said last stays
    for (const v of views.values()) v.show();
    const gives = JSON.stringify([...views.keys()].map(textOf));
    if (gives !== given) {
      given = gives;
      flowSoon();
    }
  }
  /** What goes out by Stats: the visits up to the last full hour. Nothing while that could set off a chain. */
  function textOf(id) {
    if (!online) return undefined;
    return startsByStats(layout()).some((c) => c.from === id) ? '' : mine(id)?.stats || '';
  }
  // Visits, and what visitors write, come in by themselves, so it looks again while someone can see it.
  setInterval(() => views.size && !document.hidden && look(), 60_000);
  addEventListener('hetu:sites', look); // the window put something online or took it off (../settings/site.js)

  function view(p) {
    const id = p.id,
      said = el('span', { class: 'card-said', role: 'status' }),
      foot = el('div', { class: 'site-foot', hidden: true }),
      go = el('button', { type: 'button', onclick: () => open(id, go) }, 'Put online…'),
      seen = visitsView(h),
      letters = lettersView(h, { flash, changed: look }),
      links = iconButton('link', 'When links ask first', () => asksFirst()),
      shapes = el('div', { class: 'site-shapes', role: 'group', 'aria-label': 'Shape of the screen' }),
      real = realPage(h, { card: id, shape: () => shaping.now(id), told: () => show(), flash }),
      way = (label, title, page) =>
        el('button', { type: 'button', title, 'aria-pressed': 'false', onclick: () => turn(page) }, label),
      ways = [
        way('Board', 'The board’s own picture. A press on it goes along the cords', false),
        way('Page', 'The real page, as visitors will get it. A press stays in it', true),
      ],
      again = iconButton('reload', 'Load the page again', () => real.again()),
      kinds = el(
        'div',
        { class: 'site-ways', role: 'group', 'aria-label': 'What this card shows', hidden: true },
        ...ways,
        again,
      );
    let told = '',
      shows = false, // a picture has come in
      looked = 0;
    const root = watch(p, {
      label: 'The page. Press it as a visitor would',
      unplugged: 'Plug a picture into Picture, on top.',
      bar: [shapes, kinds, said, seen.button, letters.button, links, go],
      drawn: () => {
        const now = performance.now();
        if (now - looked < 400) return;
        looked = now;
        footer();
        if (!shows) {
          shows = true;
          show();
        }
      },
      gone: () => {
        foot.hidden = true;
        shows = false;
        show();
      },
      unseen: () => false,
    });
    root.classList.add('site-card');
    // The visits and the messages open in the same place, so one shuts the other.
    const strips = [seen.button, letters.button],
      isOpen = (b) => b.getAttribute('aria-expanded') === 'true';
    strips.forEach((b, i) =>
      b.addEventListener('click', () => isOpen(b) && isOpen(strips[1 - i]) && strips[1 - i].click()),
    );
    links.classList.add('site-links');
    const canvas = root.querySelector('canvas');
    canvas.setAttribute('role', 'button');
    canvas.tabIndex = 0;
    root.querySelector('.video-screen').after(foot, real.root, seen.strip, letters.strip);
    root.querySelector('.video-screen').dataset.part = 'picture';

    function turn(page) {
      if (page) asPage.add(id);
      else asPage.delete(id);
      root.classList.toggle('shows-page', page); // its own picture rests meanwhile (../video/video.js)
      if (page) real.start();
      else if (real.on) real.stop();
      show();
    }

    function footer() {
      const says = footSays(page(id) || []),
        key = JSON.stringify(says);
      foot.hidden = !says;
      if (key === told) return;
      told = key;
      // data-part: what X-ray points at there (../agents/xray-page.js). An empty label is no part.
      if (says)
        fill(
          foot,
          el('span', says.label ? { 'data-part': 'label' } : {}, says.label),
          el('div', {}, ...says.links.map((t, i) => el('span', { 'data-part': `link ${i}` }, t))),
        );
    }
    function show() {
      const s = mine(id);
      kinds.hidden = !online; // only whoever can publish it may see the page
      ways.forEach((b, i) => b.setAttribute('aria-pressed', String(!!i === real.on)));
      again.hidden = !real.on;
      again.classList.toggle('due', real.changed); // a narrow card has room for it only then
      kinds.classList.toggle('is-due', real.changed);
      fill(
        said,
        ...(real.changed
          ? ['Out of date']
          : s
            ? [
                el(
                  'a',
                  {
                    href: `https://${s.name}.${online.host}/`,
                    title: `${s.name}.${online.host}`,
                    target: '_blank',
                    rel: 'noopener noreferrer',
                  },
                  `${s.name}.${online.host}`,
                ),
              ]
            : [online ? 'Not online' : '']),
      );
      seen.show(s?.seen || null);
      letters.show(boxOf(id));
      go.textContent = s ? 'Update…' : 'Put online…';
      go.hidden = !s && !shows;
    }

    // ---------- its links ----------
    function asksFirst() {
      const now = leavingOf(paneNow());
      menuUnder(
        links,
        [
          { hint: true, label: 'Ask visitors before a link opens' },
          ...LEAVING.map((x) => ({
            label: x.name,
            icon: x.id === now ? 'check' : null,
            one: true,
            checked: x.id === now,
            onSelect: () => x.id !== now && set(id, { leaving: x.id }),
          })),
          'sep',
          { hint: true, label: 'Links open in a new tab' },
        ],
        'Links',
      );
    }

    // ---------- the shape it's shown in ----------
    const paneNow = () => layout().panes.find((x) => x.id === id) || p;
    let drawnAs = '';
    function choose(shape) {
      shaping.show(id, shape);
      shapesNow();
      real.fit();
    }
    function shapesNow() {
      const all = shapesOf(paneNow());
      if (!all.includes(shaping.now(id))) shaping.show(id, WIDE.id); // it was taken away
      const key = JSON.stringify([all, shaping.now(id)]);
      if (key === drawnAs) return;
      drawnAs = key;
      const held = shapes.contains(document.activeElement) && document.activeElement.dataset.shape;
      fill(
        shapes,
        ...all.map((s) => {
          const b = el('button', {
            type: 'button',
            class: 'icon',
            'data-shape': s,
            'aria-pressed': String(s === shaping.now(id)),
            'aria-label': nameOf(s),
            title: s === WIDE.id ? 'Wide: what every shape uses until it has its own' : nameOf(s),
            onclick: () => choose(s),
          });
          b.append(outline(ratioOf(s)));
          return b;
        }),
        iconButton('plus', 'Add a shape', (e) => add(e?.currentTarget ?? shapes.lastElementChild)),
      );
      if (typeof held === 'string') shapes.querySelector(`[data-shape="${held}"]`)?.focus({ preventScroll: true });
    }
    const extras = () => safeShapes(paneNow().shapes);
    function put(shape) {
      if (!extras().includes(shape) && !set(id, { shapes: [...extras(), shape] })) return;
      choose(shape);
    }
    function add(button) {
      const has = extras(),
        full = has.length >= MOST;
      menuUnder(
        button,
        [
          ...(full
            ? [{ hint: true, label: `A page has up to ${MOST} more` }]
            : [
                ...KNOWN.filter((s) => !has.includes(s.id)).map((s) => ({
                  label: `${s.name} ${s.id}`,
                  onSelect: () => put(s.id),
                })),
                { label: 'Your own…', icon: 'pencil', onSelect: ask },
              ]),
          ...(has.length ? ['sep'] : []),
          ...has.map((s) => ({
            label: `Take ${nameOf(s)} away`,
            icon: 'close',
            onSelect: () => {
              set(id, { shapes: has.filter((x) => x !== s) });
              shapesNow();
            },
          })),
        ],
        'Add a shape',
      );
    }
    /** A ratio of their own, in the place of the buttons. */
    function ask() {
      const side = (name, value) =>
        el('input', { type: 'text', inputmode: 'decimal', 'aria-label': name, value, maxlength: 6, size: 3 });
      const w = side('Across', '4'),
        h = side('Down', '5');
      const done = (shape) => {
        drawnAs = '';
        if (shape) put(shape);
        shapesNow();
      };
      const form = el(
        'form',
        {
          class: 'site-ratio',
          onsubmit: (e) => {
            e.preventDefault();
            const shape = idFrom(w.value.replace(',', '.'), h.value.replace(',', '.'));
            if (shape) done(shape);
            else flash('Give two numbers, such as 4 and 5, neither more than ten times the other.');
          },
          onkeydown: (e) => {
            if (e.key !== 'Escape') return;
            e.stopPropagation();
            done('');
          },
        },
        w,
        ':',
        h,
        iconButton('check', 'Add this shape', () => form.requestSubmit()),
        iconButton('close', 'Leave it', () => done('')),
      );
      fill(shapes, form);
      w.focus();
      w.select();
    }

    // ---------- what's done on it ----------
    let down = null,
      inside = null, // the pointer that's over the card
      last = null; // where it was on the picture, while it's there
    const stopped = () =>
      flash('That went nowhere: a card it leads to costs money, keeps things or asks another site.');
    const click = () => {
      if (may(id, 'click')) made.fire(id, 'click');
      else stopped();
    };
    /** A press by hand: a card of the picture may have something of its own there, as on the page. */
    async function pressed(e) {
      const place = placeBy(canvas.getBoundingClientRect(), e.clientX, e.clientY, canvas.width, canvas.height),
        { passes, link } = await pressChain(chainInto(layout(), id), made.visit, place);
      const site = siteOf(link);
      if (site) flash(`On the website this opens ${site}.`);
      if (passes && canvas.isConnected) click();
    }
    const mouse = (e, gone) => {
      if (!e.isTrusted || !may(id, 'mouse')) return;
      const now = gone
          ? null
          : placeOn(canvas.getBoundingClientRect(), e.clientX, e.clientY, canvas.width, canvas.height),
        kind = !now ? 'up' : last ? 'move' : 'down';
      if (now || last) made.touched(id, 'mouse', 'touch', { id: String(e.pointerId), kind, ...(now || last) });
      last = now;
    };
    const leave = (e) => {
      if (inside !== e.pointerId) return;
      inside = null;
      mouse(e, true);
    };
    const enter = (e) => {
      if (inside !== null) return;
      inside = e.pointerId;
      mouse(e);
    };
    canvas.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && enter(e));
    canvas.addEventListener('pointerdown', (e) => {
      down = e.pointerType === 'mouse' ? [e.clientX, e.clientY] : null;
      enter(e);
    });
    canvas.addEventListener('pointermove', (e) => inside === e.pointerId && mouse(e));
    for (const type of ['pointerleave', 'pointercancel']) canvas.addEventListener(type, leave);
    canvas.addEventListener('click', (e) => {
      if (!e.isTrusted || (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) > STILL)) return;
      pressed(e);
    });
    canvas.addEventListener('keydown', (e) => {
      if (!e.isTrusted || e.repeat || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      e.stopPropagation();
      click();
    });

    views.get(id)?.end();
    views.set(id, { show, shapesNow, board: here(), end: () => real.on && real.stop() });
    if (asPage.has(id)) turn(true);
    else show();
    shapesNow();
    if (!online) look();
    return root;
  }
  /** Only these cards are on the board now. One closed by hand leaves its page online, and that's said. */
  function keep(ids) {
    for (const [id, v] of views)
      if (!ids.has(id)) {
        v.end();
        asPage.delete(id);
        views.delete(id);
        const s = v.board === here() && mine(id);
        if (s)
          flash(`${s.name}.${online.host} stays online. To take it offline, open “Put on a website…” on any card.`);
      } else v.shapesNow();
  }
  return { view, keep, textOf };
}
