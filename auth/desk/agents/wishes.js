// What Fran wishes for on a board: a small tag on a cord, on a card's bar or in an empty place, and the panel to write it in. An agent picks
// it up through Hetu's MCP, and the tag says how it stands. They're kept on the server, apart from the board (src/agents/wishes.js).
// A wish on a card is in that card's chat (talks.js). It has a tag here only on a new card that an agent made for it, or once its card is gone.
import { ago } from './ais.js';
import { goWith } from '../cards/dress.js';
import { startIn } from '../shared/typing.js';

const ICONS = { waiting: 'star', ready: 'check' },
  MAX = 2000,
  WIDE = 200;
const keyOf = ({ card, cord, x, y }) =>
  card ? `card ${card}` : cord ? `cord ${cord.from} ${cord.out} ${cord.to} ${cord.in}` : `at ${x} ${y}`;

/** Where a tag goes on a cord, from the corners the cord runs through: with its star on an upright run and its words beside it, or in the
 *  middle of a level run that's long enough to see on both sides of it. On a short cord it's the star alone, so that the cord still shows. */
export function spotOn(points, wide = WIDE) {
  const runs = points.slice(1).map((q, i) => {
    const p = points[i],
      up = Math.abs(q.x - p.x) < Math.abs(q.y - p.y);
    return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, up, len: Math.hypot(q.x - p.x, q.y - p.y) };
  });
  const best = (list) => list.reduce((a, b) => (!a || b.len > a.len + 1 ? b : a), null),
    level = best(runs.filter((r) => !r.up && r.len >= wide + 48)),
    up = best(runs.filter((r) => r.up && r.len >= 48)),
    any = best(runs);
  return level
    ? { x: level.x, y: level.y, how: 'middle' }
    : up
      ? { x: up.x, y: up.y, how: 'beside' }
      : any
        ? { x: any.x, y: any.y, how: 'star' }
        : null;
}

/** desk: { api, board(): its id, phone(): whether it's shown as on a phone, world, name(id), node(id): the pane that stands for a card, run(cord): the corners of a cord as it's drawn, or null,
 *  chat(card): open the chat of a card that was just put on the board, has(id), scale(), face(conn), stops(): why nothing new can be made on this board now, or '', safe(): whether the page is in Safe mode, saved(): once the board is, menu(at, items, restore), takeOut(card, cord): whether it's off, flash(text) }. */
export function makeWishes({ el, fill, iconButton, icon }, desk) {
  let all = [],
    rev = null,
    maker = null, // the computer whose Claude Code can make one now: { on, there }
    asking = false,
    panel = null,
    shut = () => {};
  const tags = new Map(),
    drafts = new Map(); // what a tag is on → its button; and what was written there and not left yet
  const nameOf = (w) => desk.face(w.conn)?.name || 'Claude';
  const lead = (text) => text.split(/[:.!?\n]/)[0].trim() || text;
  const says = (w) =>
    w.state === 'taken'
      ? `${nameOf(w)} is on it`
      : w.state === 'ready'
        ? 'Ready to look at'
        : lead(w.text || 'A picture or file');

  /** What a computer that can't begin at once needs, before it does. */
  const LATER = {
    away: 'is away. It begins once that’s back.',
    limit: 'has used up today’s runs. It begins tomorrow.',
    missing: 'doesn’t have Claude Code. It begins once that’s installed.',
    signin: 'isn’t signed in to Claude Code. It begins once it is.',
    old: 'needs a newer Claude Code. It begins after that.',
  };
  async function call(method, body, path = '/desk/api/wishes') {
    const r = await desk
        .api(
          path,
          method === 'GET'
            ? {}
            : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
        )
        .catch(() => null),
      j = await r?.json().catch(() => null);
    if (!r?.ok || !j) return j?.error || 'That didn’t work. Try again in a moment.';
    all = j.wishes;
    rev = j.rev;
    maker = j.maker || null;
    show();
    if (j.card) desk.chat(j.card);
    return '';
  }
  /** The server's count of changes, with each look for news. */
  async function heard(now) {
    if (now === undefined || now === rev || asking) return;
    asking = true;
    try {
      await call('GET');
    } finally {
      asking = false;
    }
  }

  // ---------- the tags ----------
  /** What a wish is on now: its cord or card, or the bare place once that's gone. A card made for it carries it itself. */
  function onNow(w) {
    const { x, y, card, cord } = w.place;
    if (w.state === 'ready' && w.made && desk.has(w.made)) return { x, y, card: w.made };
    if (card && desk.has(card)) return { x, y, card };
    if (cord && desk.phone()) return desk.has(cord.to) ? { x, y, card: cord.to } : { x, y }; // no cords are drawn there: it's on the card the cord goes into
    if (cord && desk.run(cord)) return { x, y, cord };
    return { x, y };
  }
  const inChat = (w) =>
    !!w.place.card && desk.has(w.place.card) && !(w.state === 'ready' && w.made && desk.has(w.made));
  function show() {
    const groups = new Map();
    for (const w of all)
      if (w.board === desk.board() && !inChat(w)) {
        const on = onNow(w),
          k = keyOf(on);
        if (!groups.has(k)) groups.set(k, { on, list: [] });
        groups.get(k).list.push(w);
      }
    for (const [k, tag] of tags)
      if (!groups.has(k)) {
        tag.remove();
        tags.delete(k);
      }
    for (const [k, { on, list }] of groups) {
      let tag = tags.get(k);
      if (!tag) {
        tag = el('button', {
          type: 'button',
          'aria-haspopup': 'dialog',
          onclick: (e) => {
            e.stopPropagation();
            press(tag);
          },
        });
        for (const type of ['pointerdown', 'dblclick']) tag.addEventListener(type, (e) => e.stopPropagation()); // on a card's bar a press picks the card up
        tags.set(k, tag);
      }
      const spot = on.cord ? spotOn(desk.run(on.cord)) : null,
        first = list.find((w) => w.state === 'ready') || list.find((w) => w.state === 'taken') || list[0],
        bar = on.card && desk.node(on.card)?.querySelector(':scope > .pane-bar');
      tag.wishes = list;
      if (on.card && !bar) {
        tag.remove();
        continue;
      }
      const home = bar || desk.world,
        words = list.length > 1 ? `${list.length} wishes` : bar && first.state === 'ready' ? 'Ready' : says(first),
        look = first.state === 'taken' ? desk.face(first.conn)?.icon || 'spark' : ICONS[first.state];
      if (tag.parentNode !== home) {
        if (bar) {
          const tools = bar.querySelector(':scope > .tools');
          if (tools) tools.before(tag);
          else bar.append(tag);
        } else home.append(tag);
      }
      tag.className = `wish ${first.state} ${bar ? 'barred' : spot?.how || 'place'}`;
      const drawn = `${look} ${words}`;
      if (tag.drawn !== drawn) {
        tag.drawn = drawn;
        fill(tag, icon(look), el('span', {}, words));
      }
      const name =
        list.length > 1
          ? words
          : `${first.state === 'waiting' ? 'A wish' : says(first)}: ${first.text || 'a picture or file'}`;
      if (tag.title !== name) {
        tag.title = name;
        tag.setAttribute('aria-label', name);
      }
      const at = bar ? null : spot || on;
      tag.style.left = at ? `${at.x}px` : '';
      tag.style.top = at ? `${at.y}px` : '';
    }
  }
  const press = (tag) =>
    tag.wishes.length === 1
      ? latest(tag.wishes[0], tag)
      : desk.menu(
          tag,
          tag.wishes.map((w) => ({
            label: w.state === 'waiting' ? lead(w.text) : `${says(w)}: ${lead(w.text)}`,
            icon: ICONS[w.state] || 'spark',
            onSelect: () => latest(w, tag),
          })),
        );

  // ---------- the panel ----------
  const near = ({ cord, card }) =>
    cord
      ? desk.has(cord.from) && desk.has(cord.to)
        ? `Between ${desk.name(cord.from)} and ${desk.name(cord.to)}`
        : 'On a cord that’s gone'
      : card
        ? desk.has(card)
          ? `For ${desk.name(card)}`
          : 'For a card that’s gone'
        : 'In this place';
  function close({ refocus = true } = {}) {
    const was = panel;
    panel = null;
    was?.remove();
    shut(refocus);
    shut = () => {};
  }
  /** The same once it's known how things stand now, the computer that could make it too. */
  const latest = (w, at) => call('GET').then(() => open(all.find((x) => x.id === w.id) || w, at));
  /** Shows a wish, or an empty one to write. at: a tag, or a point on the screen. */
  function open(w, at) {
    close({ refocus: false });
    const fresh = !w.id,
      key = fresh ? `${desk.board()} ${keyOf(w.place)}` : w.id,
      back = document.activeElement;
    const said = el('p', { class: 'said', role: 'status' }),
      title = el('span', { id: 'wish-title' }, near(w.place));
    const run = async (button, does) => {
      button.disabled = true;
      said.textContent = '';
      said.classList.remove('bad');
      const no = await does();
      if (no) {
        button.disabled = false;
        said.textContent = no;
        said.classList.add('bad');
      } else close();
    };
    const plain = (label, does) => {
      const b = el('button', { type: 'button', onclick: () => run(b, does) }, label);
      return b;
    };
    const drawn = performance.now();
    /** rests: not in the first moment, when a press can be meant for what was there before. */
    const main = (label, does, rests = false) => {
      const go = () => (rests && performance.now() - drawn < 600 ? null : run(b, does)),
        b = el('button', { type: 'button', class: 'card-go', onclick: go }, label);
      return b;
    };
    const put = (body) => call('PUT', { id: w.id, ...body }),
      drop = () => call('DELETE', { id: w.id });
    let body;
    if (fresh || w.state === 'waiting') {
      const text = el('textarea', {
        rows: '4',
        maxlength: String(MAX),
        'aria-label': 'Your wish',
        placeholder: w.place.card
          ? 'What should change, or come out of it?'
          : 'What should be here, and what would you do with it?',
        oninput: () => {
          drafts.set(key, text.value);
          said.textContent = '';
        },
      });
      text.value = drafts.get(key) ?? w.text ?? '';
      // Made now only where no card is yet: one for a card goes in its chat.
      const stops = maker && !w.place.card ? desk.stops() : '',
        now = maker && !w.place.card && !stops,
        press = crypto.randomUUID(); // one panel makes one card, however often it's sent
      const save = (now ? plain : main)(fresh ? (now ? 'Leave it for later' : 'Leave it here') : 'Save', async () => {
        if (!text.value.trim()) {
          text.focus();
          return 'Write something first.';
        }
        const no = fresh
          ? (await desk.saved()) || (await call('POST', { board: w.board, place: w.place, text: text.value }))
          : await put({ text: text.value });
        if (!no) drafts.delete(key);
        return no;
      });
      const make = now
        ? main(
            'Make it now',
            async () => {
              const words = text.value.trim();
              if (!text.value.trim()) {
                text.focus();
                return 'Write something first.';
              }
              // One that waited is made by the words on the server, so new ones are saved first. stamp: the ones that were shown.
              let no = await desk.saved(),
                { stamp } = w;
              if (!no && !fresh && words !== w.text) {
                no = await put({ text: words });
                const kept = all.find((x) => x.id === w.id);
                if (!no && kept?.text !== words) no = 'This wish was changed meanwhile. Look at it again.';
                stamp = kept?.stamp;
              }
              const what = fresh ? { place: w.place, text: words } : { id: w.id, stamp };
              no ||= await call(
                'POST',
                { ...what, board: w.board, press, safe: desk.safe() },
                '/desk/api/wishes/start',
              );
              if (!no) drafts.delete(key);
              return no;
            },
            true,
          )
        : null;
      const who = now
        ? el(
            'p',
            { class: 'wish-by' },
            icon('spark'),
            el(
              'span',
              {},
              LATER[maker.there]
                ? `${maker.on} ${LATER[maker.there]}`
                : `Claude Code on ${maker.on} makes it in a new card ${w.place.cord ? 'in this cord' : 'here'}, on your plan.`,
            ),
          )
        : stops
          ? el('p', { class: 'wish-by' }, icon('info'), el('span', {}, stops))
          : null;
      text.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          (make || save).click();
        }
      });
      const copy = fresh
        ? null
        : iconButton('copy', 'Copy a message for your agent', async () => {
            // Only the id: what's pasted into a chat goes as Fran's own words, so no name from the board is in it.
            try {
              await navigator.clipboard.writeText(`Please take the wish ${w.id} on my Hetu board and make it.`);
              said.textContent = 'Copied. Paste it in your agent’s chat.';
            } catch {
              said.textContent = 'Couldn’t copy.';
            }
          });
      let sure = false;
      const off = fresh
        ? null
        : iconButton('trash', 'Take this wish off', () => {
            if (sure)
              return run(off, async () => {
                const no = await drop();
                if (!no) drafts.delete(key);
                return no;
              });
            sure = true;
            off.classList.add('held');
            said.textContent = 'Press again to take it off.';
          });
      const read = w.read
        ? el(
            'p',
            { class: 'wish-by' },
            icon('eye'),
            el('span', {}, `${nameOf(w.read)} read this ${ago(w.read.at, Date.now())}`),
          )
        : null;
      body = [
        text,
        read,
        who,
        said,
        el(
          'div',
          { class: 'wish-row' },
          copy,
          off,
          fresh && !now && !stops ? el('small', {}, 'It waits until you ask an agent to look.') : null,
          save,
          make,
        ),
      ];
    } else {
      const by = el(
        'p',
        { class: 'wish-by' },
        icon(desk.face(w.conn)?.icon || 'spark'),
        el(
          'span',
          {},
          w.state === 'taken'
            ? `${nameOf(w)} took this ${ago(w.at, Date.now())}`
            : w.made && desk.has(w.made)
              ? `${nameOf(w)} made ${desk.name(w.made)} for it`
              : `${nameOf(w)} says it’s done`,
        ),
      );
      const made = w.state === 'ready' && w.made && desk.has(w.made);
      if (made && w.place.cord)
        said.textContent = 'Taking it out also plugs the old cord in again, as your own change.';
      body = [
        el('p', { class: 'wish-text' }, w.text || 'A picture or file'),
        by,
        said,
        el(
          'div',
          { class: 'wish-row' },
          w.state === 'taken'
            ? plain('Take it back', () => put({ state: 'waiting' }))
            : [
                plain(made ? 'Take it out' : 'Not yet', async () =>
                  made && !(await desk.takeOut(w.made, w.place.cord))
                    ? 'That card can’t be taken off just now.'
                    : put({ state: 'waiting' }),
                ),
                main('Keep it', w.place.card ? () => put({ state: 'kept' }) : drop),
              ],
        ),
      ];
    }
    const mine = (panel = el(
      'div',
      { class: 'card-root wish-panel', role: 'dialog', 'aria-labelledby': 'wish-title' },
      el(
        'header',
        {},
        icon('star'),
        title,
        iconButton('close', 'Close', () => close()),
      ),
      ...body,
    ));
    document.body.append(mine);
    const place = (r) => {
      const { width, height } = mine.getBoundingClientRect(),
        below = r.bottom + 8;
      mine.style.left = `${Math.max(8, Math.min(innerWidth - width - 8, r.left))}px`;
      mine.style.top = `${Math.max(8, below + height <= innerHeight - 8 ? below : r.top - height - 8)}px`;
    };
    if (at.getBoundingClientRect) goWith(mine, at, place);
    else place({ left: at.x, top: at.y, bottom: at.y });
    // A press beside it closes it, and so does Escape. What was written there comes back when it's opened again.
    const press = (e) => {
        if (!mine.contains(e.target)) close({ refocus: false });
      },
      key2 = (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          close();
        }
      };
    addEventListener('pointerdown', press, true);
    mine.addEventListener('keydown', key2);
    shut = (refocus) => {
      removeEventListener('pointerdown', press, true);
      if (refocus && back?.isConnected) back.focus({ preventScroll: true });
    };
    startIn(mine.querySelector('textarea') || mine.querySelector('.wish-row > button'), mine);
  }
  return { show, heard, call, close, start: (place, at) => latest({ board: desk.board(), place }, at) };
}
