// What Fran wishes for on a board: a small tag on a cord, on a card's bar or in an empty place, and the panel to write it in. With Claude Code on a
// computer it's planted: that looks for what would do it, and answers at the tag (planted.js). Otherwise it waits for an agent on Hetu's MCP. The tag
// says how it stands. They're kept on the server, apart from the board (src/agents/wishes.js, spots.js).
// A wish on a card is in that card's chat (talks.js). It has a tag here only on a new card that an agent made for it, or once its card is gone.
import { ago } from './ais.js';
import { SAYS } from './order-words.js';
import { isSpot, justEnded, spots, standOf, tagsNow } from './planted.js';
import { makePlantedPanel } from './planted-panel.js';
import { makeOpenOrder } from './open-order.js';
import { saidList } from './order-said.js';
import { popUp } from './wish-panel.js';
import { get } from '../shared/parts.js';

const ICONS = { waiting: SAYS.icon, ready: 'check' },
  MAX = 2000,
  WIDE = 200,
  FAR = 2.5; // a tag is as large as it is at 100%, however far the board is zoomed out, up to this
const keyOf = ({ card, cord, x, y, line }) =>
  line ? 'line' : card ? `card ${card}` : cord ? `cord ${cord.from} ${cord.out} ${cord.to} ${cord.in}` : `at ${x} ${y}`;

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
 *  chat(card): open the chat of a planted wish, or of a card that was just put on the board, parts(id): what's in a planted wish's chat, refresh(): the chats as they are now, deck(): where the cards are on a phone, has(id), scale(), face(conn), stops(): why nothing new can be made on this board now, or '', safe(): whether the page is in Safe mode, saved(): once the board is, menu(at, items, restore), takeOut(card, cord): whether it's off, flash(text) }. */
export function makeWishes({ el, fill, iconButton, icon }, desk) {
  let all = [],
    rev = null,
    maker = null, // the computer whose Claude Code can make one now: { on, there }
    asking = false,
    panel = null,
    guests = null, // the wishes that friends left
    shut = () => {};
  const tags = new Map(),
    drafts = new Map(); // what a tag is on → its button; and what was written there and not left yet
  let line = null,
    sized = 0;
  const nameIt = (conn) => desk.face(conn)?.name || 'Claude',
    nameOf = (w) => nameIt(w.conn);
  const lead = (text) => text.split(/[:.!?\n]/)[0].trim() || text;
  const says = (w) =>
    w.stand
      ? w.stand.says
      : w.state === 'taken'
        ? `${nameOf(w)} is on it`
        : w.state === 'ready'
          ? 'Ready to look at'
          : lead(w.text || 'A picture or file');

  /** What a computer that can't begin at once needs, before it does. */
  const LATER = {
    away: 'is away. It starts once that’s back.',
    limit: 'has used up today’s runs. It starts tomorrow.',
    missing: 'doesn’t have Claude Code. It starts once that’s installed.',
    signin: 'isn’t signed in to Claude Code. It starts once it is.',
    old: 'needs a newer Claude Code. It starts after that.',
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
    spots.got(j.spots);
    rev = j.rev;
    maker = j.maker || null;
    show();
    planted.show();
    orders.show();
    if (j.card || j.chat) desk.chat(j.card || j.chat);
    return '';
  }
  const start = (body) => call('POST', { ...body, board: desk.board(), safe: desk.safe() }, '/desk/api/wishes/start'),
    tagOf = (id) => [...tags.values()].find((t) => t.isConnected && t.wishes.some((w) => w.id === id)) || null;
  const planted = makePlantedPanel(
    { el, fill, icon, iconButton },
    { tag: tagOf, call: start, face: desk.face, phone: desk.phone, refresh: desk.refresh },
  );
  const orders = makeOpenOrder(
    { el, fill, icon, iconButton },
    {
      find: (id) =>
        all.find((w) => w.id === id && w.state === 'waiting') ||
        spots.all().find((s) => s.id === id && s.by && !s.went),
      call,
      start,
      starts,
      frame,
      near: (place) => near(place),
      close: () => close(),
      face: desk.face,
      saved: desk.saved,
      drafts,
    },
  );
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
    // No cords and no places are drawn there: one on a cord is on the card that goes into, and the others are in a line over the cards, those with a chat too.
    if (desk.phone())
      return cord && desk.has(cord.to) && !isSpot(w.id) ? { x, y, card: cord.to } : { x: 0, y: 0, line: true };
    if (cord && desk.run(cord)) return { x, y, cord };
    return { x, y };
  }
  const inChat = (w) =>
    !!w.place.card && desk.has(w.place.card) && !(w.state === 'ready' && w.made && desk.has(w.made));
  function show() {
    const groups = new Map(),
      its = spots.all().map((s) => ({
        ...s,
        stand: standOf(s, s.went || !s.by ? desk.parts(s.id) : null, (conn) => desk.face(conn)?.name || 'An AI'),
      }));
    if (justEnded(its)) call('GET');
    for (const w of [...all, ...its])
      if (w.board === desk.board() && !inChat(w)) {
        const on = onNow(w),
          k = on.line ? w.id : keyOf(on); // on a phone each has its own, in a line over the cards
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
      const spot = on.cord ? spotOn(desk.run(on.cord), WIDE / size()) : null,
        first =
          list.find((w) => w.state === 'ready' || w.stand?.how === 'asks') ||
          list.find((w) => w.state === 'taken' || w.stand?.how === 'looking') ||
          list[0],
        bar = on.card && desk.node(on.card)?.querySelector(':scope > .pane-bar');
      tag.wishes = list;
      if (on.card && !bar) {
        tag.remove();
        continue;
      }
      const home = bar || (on.line ? lineOf() : desk.world),
        how = first.stand?.how || first.state,
        words = list.length > 1 ? SAYS.count(list.length) : bar && first.state === 'ready' ? 'Ready' : says(first),
        look =
          first.stand?.icon || (first.state === 'taken' ? desk.face(first.conn)?.icon || 'spark' : ICONS[first.state]);
      if (tag.parentNode !== home) {
        if (bar) {
          const tools = bar.querySelector(':scope > .tools');
          if (tools) tools.before(tag);
          else bar.append(tag);
        } else home.append(tag);
      }
      tag.className = `wish ${how} ${bar ? 'barred' : on.line ? 'lined' : spot ? `cord-${spot.how}` : 'place'}`;
      const notes = list.length === 1 && isOpen(first) ? first.notes?.length || 0 : 0,
        drawn = `${look} ${words} ${notes}`;
      if (tag.drawn !== drawn) {
        tag.drawn = drawn;
        fill(tag, icon(look), el('span', {}, words), notes ? el('small', {}, icon('chat'), String(notes)) : null);
      }
      const name =
          list.length > 1
            ? words
            : first.stand
              ? `${SAYS.one}: ${says(first)}`
              : `${first.state === 'waiting' ? SAYS.one : says(first)}: ${first.text || 'a picture or file'}`,
        full = notes ? `${name}. ${SAYS.comments(notes)}` : name;
      if (tag.title !== full) {
        tag.title = full;
        tag.setAttribute('aria-label', full);
      }
      const at = bar || on.line ? null : spot || on;
      tag.style.left = at ? `${at.x}px` : '';
      tag.style.top = at ? `${at.y}px` : '';
      tag.style.scale = at ? String(1 / size()) : '';
    }
    if (line && !line.firstChild) line.remove();
    guests?.show();
  }
  /** What friends left and nobody answered yet. Their file comes with the first. */
  async function visitors(list) {
    if (!guests && !list.length) return;
    guests ||= (await get('friends/visitor-wishes.js')).makeVisitors({ el, icon, iconButton }, desk);
    guests.heard(list);
  }
  const size = () => Math.max(desk.scale(), 1 / FAR);
  /** The board was zoomed: a tag keeps its size, and has another place on its cord. */
  function zoomed() {
    if (tags.size && sized !== size()) show();
    sized = size();
  }
  /** On a phone the wishes in places of the board stand in a line over the cards. */
  function lineOf() {
    line ||= el('div', { class: 'wish-line' });
    const deck = desk.deck(),
      top = deck.querySelector(':scope > .pane');
    if (!line.isConnected || line.parentNode !== deck) top ? top.before(line) : deck.append(line);
    return line;
  }
  /** One that still waits shows its comments, one that was started its chat. */
  const isOpen = (w) => (w.stand ? w.stand.how === 'theirs' : w.state === 'waiting');
  const see = (w, tag) =>
    isOpen(w)
      ? call('GET').then(() => (close({ refocus: false }), orders.open(w.id, tag)))
      : w.stand
        ? planted.toggle(w.id) || desk.chat(w.id)
        : latest(w, tag);
  const press = (tag) =>
    tag.wishes.length === 1
      ? see(tag.wishes[0], tag)
      : desk.menu(
          tag,
          tag.wishes.map((w) => ({
            label: w.stand ? says(w) : w.state === 'waiting' ? lead(w.text) : `${says(w)}: ${lead(w.text)}`,
            icon: w.stand?.icon || ICONS[w.state] || 'spark',
            onSelect: () => see(w, tag),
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
        : SAYS.one;
  function close({ refocus = true } = {}) {
    const was = panel;
    panel = null;
    was?.remove();
    shut(refocus);
    shut = () => {};
  }
  /** Whether Claude Code can start on it now, and the line that says who would, or why not. A wish for a card goes in that card's chat. */
  function starts(w) {
    const stops = maker && !w.place.card ? desk.stops() : '',
      can = !!maker && !w.place.card && !stops;
    const says = can
      ? LATER[maker.there]
        ? `${maker.on} ${LATER[maker.there]}`
        : SAYS.starts(maker.on)
      : stops || SAYS.waits;
    return { can, line: el('p', { class: 'wish-by' }, icon(can ? 'spark' : 'info'), el('span', {}, says)) };
  }
  /** The panel itself: its title, the buttons of its header, and what's in it. first(panel): what has the focus as it opens. */
  function frame(at, title, tools, body, first = null) {
    const back = document.activeElement;
    const mine = (panel = el(
      'div',
      { class: 'card-root wish-panel', role: 'dialog', tabindex: '-1', 'aria-labelledby': 'wish-title' },
      el(
        'header',
        {},
        icon(SAYS.icon),
        el('span', { id: 'wish-title' }, title),
        ...tools,
        iconButton('close', 'Close', () => close()),
      ),
      ...body,
    ));
    shut = popUp(mine, at, close, back, first?.(mine));
    return mine;
  }
  /** The same once it's known how things stand now, the computer that could make it too. */
  const latest = (w, at) => call('GET').then(() => open(all.find((x) => x.id === w.id) || w, at));
  /** Shows a wish, or an empty one to write. at: a tag, or a point on the screen. */
  function open(w, at) {
    close({ refocus: false });
    const fresh = !w.id,
      key = `${desk.board()} ${keyOf(w.place)}`;
    const said = el('p', { class: 'said', role: 'status' });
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
    const drawn = performance.now();
    /** rests: not in the first moment, when a press can be meant for what was there before. */
    const plain = (label, does, rests = false, look = '') => {
      const go = () => (rests && performance.now() - drawn < 600 ? null : run(b, does)),
        b = el('button', { type: 'button', class: look, onclick: go }, label);
      return b;
    };
    const main = (label, does) => plain(label, does, false, 'card-go');
    const put = (body) => call('PUT', { id: w.id, ...body }),
      drop = () => call('DELETE', { id: w.id });
    let body;
    if (fresh) {
      const text = el('textarea', {
        rows: '4',
        maxlength: String(MAX),
        'aria-label': SAYS.field,
        placeholder: w.place.card
          ? 'What should change, or come out of it?'
          : 'What should be here, and what would you do with it?',
        oninput: () => {
          drafts.set(key, text.value);
          said.textContent = '';
        },
      });
      text.value = drafts.get(key) ?? '';
      const press = crypto.randomUUID(); // one panel starts one, however often it's sent
      /** Its words to the server, by does. They're a draft until that went. */
      const send = (does) => async () => {
        const words = text.value.trim();
        if (!words) {
          text.focus();
          return 'Write something first.';
        }
        const no = (await desk.saved()) || (await does({ place: w.place, text: words }));
        if (!no) drafts.delete(key);
        return no;
      };
      const save = main(
        SAYS.add,
        send((what) => call('POST', { board: w.board, ...what })),
      );
      const { can, line } = starts(w);
      text.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          save.click();
        }
      });
      body = [
        text,
        line,
        said,
        el(
          'div',
          { class: 'wish-row' },
          can
            ? plain(
                SAYS.now,
                send((what) => start({ ...what, press })),
                true,
              )
            : null,
          save,
        ),
      ];
    } else {
      const used = (w.used || []).filter(desk.has);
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
              : used.length
                ? `${nameOf(w)} did it with ${used.map(desk.name).join(', ')}`
                : `${nameOf(w)} says it’s done`,
        ),
      );
      const made = w.state === 'ready' && w.made && desk.has(w.made);
      if (made && w.place.cord)
        said.textContent = 'Taking it out also plugs the old cord in again, as your own change.';
      body = [
        el('p', { class: 'wish-text' }, w.text || 'A picture or file'),
        by,
        w.notes?.length
          ? el(
              'ul',
              { class: 'order-notes', 'aria-label': 'Comments' },
              ...saidList({ el, icon, iconButton }, w.notes, desk.face),
            )
          : null,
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
    frame(at, near(w.place), [], body);
  }
  Object.assign(tagsNow, { of: tagOf, show });
  return {
    show,
    zoomed,
    open: planted.open,
    heard,
    call,
    visitors,
    close: (o) => (close(o), planted.close()),
    start: (place, at) => latest({ board: desk.board(), place }, at),
  };
}
