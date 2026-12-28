// "Put on a website": what a card, with what's plugged into it, would put on a public page (src/cards/site.js), shown whole before anything goes out, and at which address.
import { keepToast, toast } from '../shared/toast.js';
import { bothOf, siteAlso } from './site-also.js';
import { makeAsk, FAILED, LIMITS } from './site-ask.js';
import { siteCards } from './site-cards.js';
import { siteCare } from './site-care.js';
import { siteDiff } from './site-diff.js';
import { siteMap, sitePictures, siteWays } from './site-look.js';
import { siteOthers } from './site-others.js';
import { sitePreview } from './site-preview.js';
import { newsRows, siteRows } from './site-rows.js';
import { fadeAway } from '../shared/fading.js';
import { showWindow } from '../shared/typing.js';

const when = (ms) =>
  new Date(ms).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
/** card: the card to put online, called title here. Or board: a whole board, with the cards ticked in the window; behind: the card it was opened from.
 *  other(dialog): open this window for the board of the card instead, or for a board's card alone, in the place of this one. over: the window it takes the
 *  place of. picture(): what the card shows now, a small JPEG or ''. story(name): the pages that were online there, until that window closes. limits: other times to wait than LIMITS, for tests. */
export async function openSite({
  el,
  fill,
  iconButton,
  restore,
  card = '',
  board = '',
  behind = '',
  other,
  over,
  picture = async () => '',
  story,
  name: title,
  limits = LIMITS,
}) {
  const key = board ? `board:${board}` : card; // what a site is kept under (src/cards/site.js)
  /** For a board: what was ticked and typed so far. What isn't here is as Hetu says. */
  const asks = { board, ...(behind ? { behind } : {}) };
  const { call, lookAt, send } = makeAsk({ card, board, asks, limits });
  const said = el('p', { class: 'said', role: 'status' }),
    go = el('button', { type: 'button', class: 'card-go save', disabled: true }, 'Put online'),
    off = el('button', { type: 'button', class: 'plain', hidden: true }, 'Take offline');
  const field = el('input', {
      type: 'text',
      id: 'site-name',
      maxlength: '32',
      autocomplete: 'off',
      autocapitalize: 'none',
      spellcheck: 'false',
      'aria-label': 'Address',
      'aria-describedby': 'site-where',
    }),
    after = el('span', { id: 'site-where' });
  const out = el('div', { class: 'site-out' }),
    looks = el('div', { class: 'site-looks' }),
    others = el('div', { class: 'site-others share-set' });
  const typed = (id, label, most, hint) => {
    const input = el('input', { type: 'text', id, maxlength: most, autocomplete: 'off', placeholder: hint });
    return { input, row: el('div', { class: 'site-at' }, el('label', { for: id }, label), input) };
  };
  const called = typed('site-called', 'Name on the page', '60', 'What visitors see at the top'),
    whose = typed('site-by', 'By', '40', 'Your name, if you like'),
    top = el('div', { class: 'site-top', hidden: true }, called.row, whose.row);
  const also = siteAlso({ el }, () => {
    clearTimeout(timer);
    wait();
    look(field.value);
  });
  const at = el('div', { class: 'site-name' }, field, after),
    side = el(
      'div',
      { class: 'site-side' },
      top,
      looks,
      el(
        'p',
        {},
        board
          ? 'Anyone on the internet can open these cards as a board of their own, and play with them. Nothing they do is kept or sent to you.'
          : 'Visitors get a copy. What you change later stays here until you press Update, and what they do on the page isn’t kept or sent to you.',
        ' Anyone can read the cards’ code, what they saved and their texts.',
      ),
    ),
    body = el('div', { class: 'site-main' }, side, el('div', { class: 'site-goes', tabindex: '-1' }, out, others));
  // Which of the two goes online. It's there once it's known that there are cards to show.
  const kind = (label, on) =>
      el(
        'button',
        {
          type: 'button',
          'aria-pressed': String(on),
          onclick: (e) => {
            if (on || busy) return;
            e.currentTarget.setAttribute('aria-busy', 'true');
            other(dialog);
          },
        },
        label,
      ),
    kinds = el(
      'div',
      { class: 'site-kind', role: 'group', 'aria-label': 'What goes online', hidden: !(other && board) },
      kind('Only the picture', !board),
      kind('The board with its cards', !!board),
    );
  const preview = sitePreview({ el, fill, iconButton, body, ask: send });
  const dialog = el(
    'dialog',
    { class: `connect share site-look${over ? ' over' : ''}`, 'aria-labelledby': 'site-title' },
    el(
      'div',
      { class: 'share-body' },
      el(
        'header',
        {},
        el('h2', { id: 'site-title' }, `“${title}” on a website`),
        kinds,
        iconButton('close', 'Close', () => dialog.close()),
      ),
      body,
      preview.stage,
      el('footer', {}, el('div', { class: 'site-to' }, at, also.row, said), off, go),
    ),
  );
  const link = (name) =>
    el('a', { href: `https://${name}.${host}/`, target: '_blank', rel: 'noopener noreferrer' }, `${name}.${host}`);
  let now = null, // the last look at an address, or null after one that failed
    host = '', // what comes after a website's name: known from the first look on
    timer = 0,
    turn = 0,
    busy = false,
    shown = false, // what would go out stands in the window
    care = null, // the warning on top, when there is one
    shot = '', // the card's picture as it is now
    own = false; // the address was typed, or is in use: until then it follows the page's name

  /** The line and buttons at the foot, for what's known now. */
  function state() {
    preview.at(now, busy || now?.name !== field.value, care);
    const live = now?.live,
      same = !!live && live.hash === now.hash;
    const held = now?.hold || now?.wrong;
    said.classList.toggle('bad', !!held && (!!field.value || !!called.input.value));
    fill(
      said,
      ...(held
        ? [held]
        : same
          ? [link(live.name), ` is online since ${when(live.at)}, the same as shown here.`]
          : !live
            ? ['Nothing is online at this address.']
            : live.card === key
              ? [link(live.name), ` is online since ${when(live.at)}. It changes when you press Update.`]
              : [
                  link(live.name),
                  ` shows “${live.title}” now. Updating it puts this ${board ? 'board' : 'card'} there instead.`,
                ]),
    );
    off.hidden = !live;
    off.disabled = busy || now?.name !== field.value;
    go.textContent = `${live ? 'Update' : 'Put online'}${care && !same ? ' anyway' : ''}`;
    go.disabled = busy || !now?.hash || same || now.name !== field.value; // another address was typed, and isn't looked up yet
  }
  /** Said at the top of the screen too, since the foot of a window is easily missed. */
  const tell = (what) => toast({ el, iconButton }, what),
    SOON = 'Visitors see it within 10 seconds.';
  const wrong = (t) => {
    said.textContent = t || FAILED;
    said.classList.add('bad');
  };
  const rest = () => siteOthers({ el, fill }, others, now, { link, leave });
  /** The cards to tick, and what goes with each. What had the keyboard, and what was open, stays so. */
  const picks = (r) => {
    const again = (change) => {
      change();
      clearTimeout(timer);
      wait();
      look(field.value);
    };
    return siteCards({ el }, r, {
      tick: (id, on) =>
        again(() => {
          const were = asks.cards || r.cards.filter((c) => c.on).map((c) => c.id);
          asks.cards = on ? [...were, id] : were.filter((x) => x !== id);
        }),
      keep: (id, on) =>
        again(() => {
          asks.saved = { ...asks.saved, [id]: on };
        }),
      spread: (on) =>
        again(() => {
          asks.spread = on;
        }),
    });
  };
  /** Until Hetu has looked again nothing can go out. */
  const wait = () => {
    turn++;
    go.disabled = off.disabled = true;
  };
  /** What Update would do to the page that's there: { say, parts }. Null for an address without one. */
  const news = (r) => {
    if (!r.live || r.wrong) return null;
    if (r.live.hash === r.hash) return { say: 'Nothing changed since the last time.', parts: [] };
    const second = also.news(r);
    if (r.changes) {
      const d = siteDiff({ el }, r.changes);
      return second ? { ...d, say: d.parts.length ? `${second} ${d.say || ''}`.trim() : second } : d;
    }
    return {
      say: `${second ? `${second} What else changes can’t` : 'This can’t'} be told yet, since the page went online before Hetu kept what it was made of. After one more Update it can.`,
      parts: [],
    };
  };
  /** The left side: pictures of the page, or a map of the board that goes. */
  const drawLooks = (r) => {
    const on = r.cards?.filter((c) => c.on) || [],
      same = !!r.live && r.live.hash === r.hash,
      online = r.live && { src: r.picture, note: `since ${when(r.live.at)}` };
    side.hidden = !!r.no;
    if (r.no) return;
    fill(
      looks,
      ...(board
        ? [
            siteMap(
              { el },
              on.map((c) => ({ name: c.name, at: r.places?.[c.id] || c.at })).filter((c) => c.at),
              r.cards.length,
            ),
          ]
        : sitePictures({ el }, { online, next: shot, same, alone: r.alone })),
      siteWays({ el }, preview.button, r.live && story ? () => story(r.live.name).then(() => look(field.value)) : null),
    );
  };
  /** In place of what would go out, which isn't known: why, and a way to try again. */
  function stuck(why, name) {
    fill(
      out,
      el('p', {}, why),
      el(
        'p',
        {},
        'Nothing was put online or changed. ',
        el('button', { type: 'button', class: 'plain site-again', onclick: () => look(name) }, 'Try again'),
      ),
    );
  }
  /** Look at what would go out at an address, and show it. However that ends, the window says so. */
  async function look(name) {
    const mine = ++turn,
      first = !shown;
    let slow = 0;
    if (first) {
      fill(out, el('p', { role: 'status' }, 'Looking at what would go out…'));
      slow = setTimeout(() => {
        if (mine === turn)
          fill(
            out,
            el(
              'p',
              { role: 'status' },
              'Hetu is still reading the cards and what they saved. A board with many cards can take a while.',
            ),
          );
      }, limits.slow);
    }
    const [r, seen] = await Promise.all([
      lookAt(name, also.picked()),
      first && !board ? picture().catch(() => '') : shot,
    ]);
    clearTimeout(slow);
    if (mine !== turn) return;
    shot = seen || shot;
    if (!r.ok) {
      now = null;
      go.disabled = off.disabled = true;
      if (first) stuck(r.error || FAILED, name);
      else wrong(r.error);
      return;
    }
    try {
      show(r, name);
      shown = true;
    } catch (e) {
      console.warn('The window for websites can’t show this', e);
      now = null;
      shown = false;
      go.disabled = off.disabled = true;
      said.textContent = '';
      stuck(
        `This window can’t show what would go out. This is a fault in Hetu, not in your cards (${e.message}).`,
        name,
      );
    }
  }
  function show(r, name) {
    now = r;
    host = r.host;
    if (name === undefined) field.value = r.name;
    if (board && !r.no) {
      if (name === undefined) {
        // What went out last time, or what's usual. From here on what's in the window counts.
        called.input.value = r.title;
        whose.input.value = r.by;
        own = !!r.name;
      }
      asks.cards = r.chosen.cards;
      asks.saved ??= Object.fromEntries(
        r.cards.filter((c) => 'keeps' in c && c.keeps !== !c.after.length).map((c) => [c.id, c.keeps]),
      );
      asks.title = called.input.value;
      asks.by = whose.input.value;
    }
    top.hidden = !board || !!r.no;
    const open = new Set([...out.querySelectorAll('details[open][data-key]')].map((n) => n.dataset.key)),
      focus = out.contains(document.activeElement) ? document.activeElement.dataset.key : '';
    after.textContent = `.${r.host}`;
    at.hidden = !!r.no;
    also.show(r);
    const what = r.no ? null : news(r);
    care = r.no ? null : siteCare({ el }, r.cards, !!r.live && r.live.hash === r.hash);
    if (!board) kinds.hidden = !other || !!r.no || r.cards.length < 2;
    drawLooks(r);
    fill(
      out,
      ...(r.no
        ? [el('p', {}, r.no)]
        : board
          ? [
              care,
              ...(what
                ? [
                    el('h3', {}, 'What changes'),
                    what.say ? el('p', {}, what.say) : null,
                    el('div', { class: 'site-news' }, ...newsRows({ el }, what.parts)),
                  ]
                : []),
              picks(r),
              r.stays?.length
                ? el('p', { class: 'site-stays' }, `These cords stay behind: ${r.stays.join(', ')}.`)
                : null,
            ]
          : [care, ...siteRows({ el }, r, what)]
      ).filter(Boolean),
    );
    for (const n of out.querySelectorAll('details[data-key]')) if (open.has(n.dataset.key)) n.open = true;
    if (focus) out.querySelector(`[data-key="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
    rest();
    state();
    if (r.no) said.textContent = '';
  }
  /** What's online now, as Hetu just said it. By then the window may be at another address, or have none. */
  const settle = (name, { live, sites }) => {
    dispatchEvent(new Event('hetu:sites')); // a Website card says where it's online (../cards/website.js)
    if (!now) return;
    now.sites = sites;
    if (now.name === name) now.live = live;
    rest();
  };
  /** After an answer that got lost: what's at that address, or null if that can't be told either. */
  const lookAgain = async (name) => {
    await new Promise((go) => setTimeout(go, 1000)); // what was sent may still be on its way
    const r = await lookAt(name, also.picked());
    return r.ok ? r : null;
  };
  const LOST = 'Hetu’s answer got lost, and nothing has changed there. Try again in a moment.';
  /** A step from its press to its end. doing: what's under way; failed: what to call it when Hetu says no; unsure: when nobody knows.
   *  fn answers { bad } or what to say, or null when it isn't known. */
  const during = async (button, { where, doing, failed, unsure }, fn) => {
    if (busy) return;
    busy = true;
    go.disabled = off.disabled = true;
    button.setAttribute('aria-busy', 'true');
    tell({ kind: 'busy', text: doing });
    let end = null;
    try {
      end = await fn();
    } finally {
      busy = false;
      button.removeAttribute('aria-busy');
      if (now) state();
      if (!end) {
        const more = 'Hetu didn’t answer. Open the page to see, or try again in a moment.';
        wrong(more);
        tell({ kind: 'bad', text: unsure, more, link: `https://${where.split(' ')[0]}/` });
      } else if (end.bad) {
        wrong(end.bad);
        tell({ kind: 'bad', text: failed, more: end.bad });
      } else tell({ kind: 'good', ...end });
    }
  };
  const leave = (name, button) => {
    const second = now?.sites.find((s) => s.name === name)?.also || '',
      where = bothOf(`${name}.${host}`, second),
      words = {
        where,
        doing: `Taking ${where} offline…`,
        failed: `${where} ${second ? 'are' : 'is'} still online`,
        unsure: `${where} may still be online`,
      };
    return during(button, words, async () => {
      let r = await call(`/desk/api/site/online?name=${encodeURIComponent(name)}`, { method: 'DELETE' });
      if (r.lost) {
        r = await lookAgain(name);
        if (!r) return null;
        settle(name, r);
        if (r.live) return { bad: LOST };
      }
      if (!r.ok) return { bad: r.error || FAILED };
      settle(name, { live: null, sites: r.sites });
      return {
        text: `${where} ${second ? 'are' : 'is'} offline`,
        more: 'Nobody can open it any more, 10 seconds from now.',
      };
    });
  };
  go.addEventListener('click', () => {
    clearTimeout(timer);
    const seen = now,
      { name, hash, live, also: second = '' } = seen,
      where = `${name}.${host}`,
      words = live
        ? {
            where,
            doing: `Updating ${where}…`,
            failed: `${where} wasn’t updated`,
            unsure: `${where} may not be updated`,
          }
        : {
            where,
            doing: `Putting ${where} online…`,
            failed: `${where} isn’t online`,
            unsure: `${where} may not be online`,
          };
    return during(go, words, async () => {
      let r = await send('online', seen, shot ? { picture: shot } : {});
      if (r.big && shot) r = await send('online', seen); // the page matters more than its picture
      if (r.lost) {
        r = await lookAgain(name);
        if (!r) return null;
        settle(name, r);
        if (r.live?.hash !== hash) return { bad: LOST };
      }
      if (r.ok) {
        settle(name, r);
        return {
          text: live ? `${where} is updated` : `${where} is online`,
          more: second ? `${second} shows it too. ${SOON}` : SOON,
          link: `https://${where}/`,
        };
      }
      if (r.changed && dialog.open) await look(field.value);
      return { bad: r.error || FAILED };
    });
  });
  off.addEventListener('click', () => leave(now.live.name, off));
  // Another address is looked up a moment after the last key. Until then nothing can go out, so what's pressed is always for the address that shows.
  const soon = () => {
    clearTimeout(timer);
    wait();
    timer = setTimeout(() => look(field.value), 300);
  };
  const asAddress = (t) => t.toLowerCase().replace(/[\s_]+/g, '-');
  field.addEventListener('input', () => {
    also.forget();
    own = !!field.value;
    const v = asAddress(field.value);
    if (v !== field.value) field.value = v;
    soon();
  });
  called.input.addEventListener('input', () => {
    asks.title = called.input.value;
    if (!own) also.forget();
    if (!own)
      field.value = asAddress(called.input.value.trim())
        .replace(/[^a-z0-9-]+/g, '')
        .slice(0, 32)
        .replace(/^-+|-+$/g, '');
    soon();
  });
  whose.input.addEventListener('input', () => {
    asks.by = whose.input.value;
    soon();
  });
  dialog.addEventListener('keydown', (e) => e.stopPropagation()); // the board's own keys stay out of it
  dialog.addEventListener('close', () => {
    preview.end();
    clearTimeout(timer);
    turn++;
    keepToast(dialog);
    fadeAway(dialog);
    if (restore?.isConnected) restore.focus({ preventScroll: true });
  });
  others.hidden = at.hidden = true;
  document.body.append(dialog);
  showWindow(dialog);
  over?.close();
  await look();
}
