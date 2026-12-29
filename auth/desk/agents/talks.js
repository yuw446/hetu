// The chat of a card, beside it: what Fran wrote there, which is a wish on the card (wishes.js has those on cords and in empty places), and
// what an AI answered or left from a talk elsewhere. The button on the card's bar says how it stands. It's kept on
// the server, apart from the board (src/agents/talks.js).
import { makeLeaf } from '../shared/leaf.js';
import { late } from '../shared/late.js';
import { makeBeginnings } from './beginning.js';
import { renderWithCopy } from '../notes/code-copy.js';
import { chatField } from './chat-field.js';
import { makeTalkAdd } from './talk-add.js';
import { THINGS } from '../shared/icons.js';
import { linkedWords, makeTalkLinks, withWords, yourWords } from './talk-links.js';
import { makeLong } from './talk-long.js';
import { makeEarlier } from './talk-earlier.js';
import { makeTalkFold } from './talk-fold.js';
import { makeTalkPlace } from './talk-place.js';
import { makeTalkReaders, makeTalkReads } from './talk-reads.js';
import { NEEDS, makeNeeds, nobody } from './talk-needs.js';
import { makeBoardOffer } from './board-offer.js';
import { goesSay, pressAt, pressOf, seeAll, useKind, useSays } from '../custom/goes-with.js';
import { cardChip } from './card-chip.js';
import { makeCopies } from './talk-copy.js';
import { makeWho, troubleOf } from './talk-who.js';
import { comesIn, cueOf, joined, makeOutbox, makeOutView, shownThere, worksOn } from './talk-out.js';
import { makeTalkSteps } from './talk-steps.js';
import { makeUnder } from './talk-passed.js';
import { HISTORY, makeTalkStory } from './talk-story.js';
import { makeSaveBox } from './tries.js';
import { among, makeTalkUsed, newest, told as usedTold } from './talk-used.js';
import { makeBrings } from './talk-tray.js';
import { makeToldIn } from './told.js';
import { inPanel, makeWentAlong } from './board-marks.js';
import { givenOf } from './xray-give.js';
import { farLine, readLine } from './read-for.js';
import { codeAsks } from './why-asks.js';
import { heardOf, makeHandedView } from './handed.js';
import { makeNextStep } from './next-step.js';
import { makePlansView } from './plans-view.js';
import { makeNoteOffer } from './note-offer.js';
import { makeSharesView } from './shares-view.js';
import { makeMarker } from './marking.js';
import { noteFiles } from '../notes/note-files.js';
import { askTwice, when } from './chat-bits.js';
import { calmTabs, startIn } from '../shared/typing.js';

const MAX = 2000,
  FILES = 4,
  EXPLAIN = 'Explain this card to me: how it works, and how to use it.',
  LOOK = 'Look this board over: what is it for, and does anything on it need fixing?';

/** A chat is a card's, or a whole board's, which goes by an id of its own (board-talk.js).
 *  desk: { api, whole(id): whether it's a board's, has(id), name(id), node(id): the pane that stands for a card, signs(): each [card, pane, button],
 *  face(conn), saved(): once the board is, news(): take in what changed on the board, menu(at, items, more), theme(),
 *  takes(): whether files can be added, shoot(id): a picture of a card as it looks now, as a Blob, or null where there can't be one,
 *  connect(): how to connect an AI, card(id): a card on any board, { name, icon, accent, go() }, or null. go leads to it and lights it up,
 *  version(id): of a custom card here, broken(all): how the calls for cards that broke stand, { card: how },
 *  past(id, n): open version n of a custom card's code beside it, or null where its code can't be opened,
 *  thing(id): what a card's Story goes by, story(id, from): opens it version by version (card-story.js), or null for a card without code of its own, offer(id): the change to its code that waits, answer(it, method): use it (POST) or leave it (DELETE), changes(id): see it in the editor,
 *  orders(id): for “What it’s told” in a board's chat (told.js),
 *  outbox: where messages that aren't sent yet wait in this tab (talk-out.js),
 *  leaf(id, from, make): put the chat beside a card, where it goes with the card. } */
export function makeTalks({ el, fill, iconButton, icon }, desk) {
  let all = [],
    closed = new Set(),
    connected = true,
    calls = null,
    agent = null,
    notes = {},
    marks = {}, // what went to Hetu's feedback, and what changed in the prompt, both by message
    story = {},
    tries = {}, // the versions that aren't saved yet, by the card's code (tries.js)
    oldest = {},
    keys = {}, // which of the page's own messages the server has: its id → the key it was sent with (talk-out.js)
    alongs = {}, // what's linked that went along with a message: its id → [{ card, lines }]
    rev = null,
    asking = false,
    open = null; // open: { card, root, draw, close, begin }
  const begins = makeBeginnings({ el, api: desk.api }),
    wentAlong = makeWentAlong({ el, icon }),
    plans = makePlansView({ el, icon }),
    nexts = makeNextStep(
      { el, icon },
      { free: (card) => !!agent && agent.there !== 'off' && !desk.offer(card) && !out.of(card).length, own: desk.own },
    ),
    shares = makeSharesView({ el, icon }, { ...desk, numberOf: (id) => open?.numberOf?.(id) }),
    boards = makeBoardOffer({ el, icon, iconButton }, { ...desk, numberOf: (id) => open?.numberOf?.(id) }),
    edits = makeNoteOffer({ el, icon, iconButton }, { ...desk, numberOf: (id) => open?.numberOf?.(id) }),
    long = makeLong({ el }),
    earlier = makeEarlier({ el }),
    watching = new Set(), // who hears that the chats have changed: watch()
    shown = new WeakMap(),
    drafts = new Map(),
    brought = new Map(),
    linking = new Map(), // the links in what isn't sent yet, by card
    out = makeOutbox({
      send: (body, on) => call('POST', body, on),
      look: () => call('GET', null, { signal: AbortSignal.timeout(8000) }),
      saved: desk.saved,
      keep: desk.outbox,
      changed(card) {
        show();
        if (open?.card === card) open.draw();
      },
    }),
    pics = noteFiles({ el, fill, iconButton }); // a card's button → what it shows; what was written for a card and not sent yet; its files that aren't sent yet, [{ node, id, one }], id once it's in
  /** An AI goes by the name its program gave, without quotes: beside it always stands an AI's mark and the word AI, since it could call itself anything. */
  const nameOf = (m) =>
      (m.conn === 'agent' ? 'Claude Code' : desk.face(m.conn)?.name || '').replace(/["“”]/g, '').trim() || 'Your AI',
    mark = (m) =>
      el('span', { class: 'who-face agent small', 'aria-hidden': 'true' }, icon(desk.face(m.conn)?.icon || 'spark'));
  const readers = makeTalkReaders({ el, fill, icon }, desk);
  const of = (card) => all.find((t) => t.card === card);
  async function call(method, body, { signal, told } = {}) {
    const r = await desk
        .api(
          `/desk/api/talks${earlier.ask()}`,
          method === 'GET'
            ? { signal }
            : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal },
        )
        .catch(() => null),
      j = await r?.json().catch(() => null);
    told?.(r?.status);
    if (!r?.ok || !j) return j?.error || 'That didn’t work. Try again in a moment.';
    all = heardOf(j);
    keys = j.keys || {};
    out.got(keys);
    closed = new Set(j.closed);
    readers.got(j.readers);
    connected = j.connected !== false;
    calls = j.calls || null;
    agent = j.agent || null;
    ({ notes = {}, story = {}, oldest = {}, tries = {} } = j);
    marks = { passed: j.passed || {}, prompts: j.prompts || {} };
    boards.got(j.boards, j.auto, agent?.at, j.levels);
    shares.got(j.shares);
    plans.got(j.plans);
    nexts.got(j.nexts, j.saves);
    edits.got(j.edits);
    alongs = j.along || {};
    rev = j.rev;
    desk.broken(broken());
    show();
    open?.draw();
    for (const f of watching) f();
    return '';
  }
  /** How it stands with each card that broke: called for, or answered here since it last changed. */
  function broken() {
    const how = { ...calls?.broken };
    for (const t of all) {
      const last = t.said.findLast((m) => m.fault);
      if (last && !how[t.card] && last.version === desk.version(t.card)) how[t.card] = 'said';
    }
    return how;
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

  /** How the call to a Claude for a message stands (src/agents/caller.js): { how, chat }, or nothing where none is set up. */
  const callFor = (m) => calls?.all[m.wish];
  const callAgain = (id) => told('caller/again', { id });
  /** How the Claude Code on a computer of the owner's stands with a message (src/agents/agent.js), or nothing where it was never switched on. */
  const workFor = (m) => (agent && agent.there !== 'off' ? agent.all[m.wish] : undefined);
  /** Something the owner presses for it, or for the Story. Answers what's wrong, or ''. */
  async function told(path, body, method = 'POST') {
    const r = await desk
      .api(`/desk/api/${path}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      .catch(() => null);
    return r?.ok
      ? call('GET')
      : (await r?.json().catch(() => null))?.error || 'That didn’t work. Try again in a moment.';
  }

  // ---------- the button on a card's bar ----------
  /** Which chats a card's button stands for: its own, and on a closed stack those of the cards in it. */
  const under = (node) => all.filter((t) => desk.has(t.card) && desk.node(t.card) === node);
  /** Show on each button how its chats stand. It's called as cards move, so only what changed is touched. */
  function show() {
    const groups = new Map(),
      going = out.all().map((m) => ({ card: m.card, stands: m.state === 'failed' ? 'not-sent' : 'waiting' }));
    for (const t of [...all, ...going]) {
      const node = desk.has(t.card) && desk.node(t.card);
      if (node) {
        if (!groups.has(node)) groups.set(node, []);
        groups.get(node).push(t);
      }
    }
    for (const [id, node, sign] of desk.signs()) {
      if (!sign) continue;
      const list = groups.get(node) || [],
        on = !!open && (open.card === id || list.some((t) => t.card === open.card)),
        how = ['not-sent', 'unseen', 'taken', 'waiting'].find((s) => list.some((t) => t.stands === s)) || '',
        now = [list.length > 0, on, how].join();
      if (shown.get(sign) === now) continue;
      shown.set(sign, now);
      const what = sign.dataset.name || 'Chat',
        news = {
          'not-sent': 'a message wasn’t sent',
          unseen: 'something new',
          taken: 'an AI is on it',
          waiting: 'waiting for your AI',
        }[how],
        name = news ? `${what}: ${news}` : what;
      sign.className = ['icon talk-sign', sign.dataset.look, list.length && 'some', how].filter(Boolean).join(' ');
      sign.setAttribute('aria-expanded', String(on));
      sign.title = name;
      sign.setAttribute('aria-label', name);
      if (list.length) sign.hidden = false;
    }
  }
  /** The button opens the card's chat, or closes it. On a closed stack with chats inside, it asks which one. */
  async function press(card, sign) {
    if (rev === null) {
      const no = await call('GET');
      if (no) return no;
    }
    const node = desk.node(card),
      inside = under(node).filter((t) => t.card !== card);
    if (open?.root.offsetParent && desk.node(open.card) === node) {
      open.close();
      return '';
    }
    if (!inside.length) return start(card, sign);
    desk.menu(
      sign,
      [card, ...inside.map((t) => t.card)].map((id) => ({
        label: desk.name(id),
        icon: 'chat',
        onSelect: () => start(id, sign),
      })),
    );
    return '';
  }

  // ---------- the chat ----------
  /** Show a card's chat beside it. say: words for its field, not sent, with cards as [[card:ID]]. explain: ask for the card to be explained, unless that waits already. */
  async function start(card, from = null, { explain = false, say = '' } = {}) {
    if (!desk.node(card)) return '';
    if (rev === null) {
      const no = await call('GET');
      if (no) return no;
    }
    if (
      explain &&
      !of(card)?.said.some((m) => m.wish && m.words === EXPLAIN && ['waiting', 'taken'].includes(m.state)) &&
      !out.of(card).some((m) => m.words === EXPLAIN)
    )
      out.add({ card, words: EXPLAIN });
    // What was being written there stays, above it.
    if (say) {
      if (!linking.has(card)) linking.set(card, { links: [], text: '' });
      drafts.set(card, withWords(linking.get(card), drafts.get(card), say, desk.places(), MAX));
    }
    if (open?.card === card && open.root.offsetParent) {
      open.begin(say ? drafts.get(card) : '');
      return '';
    }
    // A board's chat is beside the board and a card's beside the card, so one of the two goes.
    if (open && desk.whole(open.card) !== desk.whole(card)) open.close(false);
    await desk.leaf(card, from, (put) => makeChat(card, put));
    return '';
  }
  /** The same for a card that may be on another board, which takes a moment to open. */
  async function startSoon(card) {
    for (let n = 0; n < 20 && !desk.node(card); n++) await new Promise((r) => setTimeout(r, 150));
    await start(card);
  }
  /** The chat itself, before it's on the page. put(refocus): it was closed. */
  function makeChat(card, put) {
    const whole = desk.whole(card); // it's about the whole board, which has no Story and no picture of its own
    const needs = makeNeeds({ el, icon, iconButton }),
      chatLink = (id) => chip(`card:${id}`, true),
      handed = makeHandedView(
        { el, icon, link: chatLink, words: prose, long },
        {
          there: (id) => !!desk.card(id),
          stands: (wish, state) =>
            worksOn(workFor({ wish }) || {}, agent?.on) || (state === 'taken' ? 'Being worked on' : 'Waiting'),
          again: (say) => start(card, null, { say }),
        },
      );
    const said = el('p', { class: 'said', role: 'status' }),
      tell = (words, bad = false) => {
        said.textContent = words;
        said.classList.toggle('bad', bad && !!words);
      };
    const usedLine = makeTalkUsed({ el, icon }, desk, { tell, again: () => call('GET'), word: versionWord });
    /** Open a chat where work went on, which can be on another board. */
    function goOn(id) {
      desk.card(id)?.go();
      startSoon(id);
    }
    /** A card's name in a line of words, with its board when that's another one. */
    function nameWith(id) {
      const c = desk.card(id);
      return c ? `${c.name}${c.on ? `, on ${c.on}` : ''}` : 'a card';
    }
    const log = el('div', { class: 'talk-log', role: 'log', tabindex: '0', 'aria-label': 'Messages' }),
      hint = el('div', { class: 'talk-hint' });
    const area = chatField(
      { el, icon },
      {
        chip: place,
        label: `Write in this ${whole ? 'board' : 'card'}’s chat`,
        most: MAX,
        placeholder: 'Ask, or wish for a change',
        oninput() {
          drafts.set(card, area.value);
          lit();
          queueMicrotask(() => mine.changed?.()); // once the links have moved along
        },
      },
    );
    area.value = drafts.get(card) || '';
    /** Send has its colour once there are words. */
    const lit = () => send.classList.toggle('ready', !!area.value.trim() || (mineNow().length > 0 && !coming()));
    const send = iconButton('up', 'Leave it here', async () => {
      if (send.disabled) return;
      if (coming()) return tell('Still adding a file. Try again when it’s in.');
      if (!area.value.trim() && !mineNow().length) {
        area.focus();
        return;
      }
      tell('');
      send.disabled = true;
      const holds = await reads.holds(); // it's said over the field now, and the next press sends
      send.disabled = false;
      if (holds) return;
      drawn = ''; // it's seen, wherever the chat was scrolled to
      const also = { elsewhere: links.named(), ...mine.also?.() };
      out.add({
        card,
        words: links.text(),
        text: area.value,
        links: linking.get(card).links,
        files: mineNow().map(({ id, got }) => ({ id, ...got })),
        also,
      });
      drafts.delete(card);
      brought.delete(card);
      area.value = '';
      links.clear();
      lay();
      mine.went?.();
      area.focus({ preventScroll: true });
    });
    area.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        send.click();
      }
    });
    if (!linking.has(card)) linking.set(card, { links: [], text: '' });
    const links = makeTalkLinks(
        { el, fill, iconButton, icon },
        { area, places: desk.places, kept: linking.get(card), changed: () => queueMicrotask(() => reads.look()) },
      ),
      reads = makeTalkReads({ el, fill, icon }, desk, { card, links });
    // ---------- pictures and files, before they're sent ----------
    const mineNow = () => {
        if (!brought.has(card)) brought.set(card, []);
        return brought.get(card);
      },
      coming = () => mineNow().some((f) => !f.id);
    const tray = el('div', { class: 'talk-tray', hidden: true }),
      chooser = el('input', {
        type: 'file',
        multiple: true,
        hidden: true,
        'aria-label': 'Pictures and files to add',
        onchange: () => {
          const list = [...chooser.files];
          chooser.value = '';
          bring(list);
        },
      });
    const brings = makeBrings(
        { el, icon, iconButton },
        {
          list: mineNow,
          most: FILES,
          takes: desk.takes,
          mark: (...x) => marker.mark(...x),
          pics,
          ...{ tell, tray, area },
          root: () => pop.root,
          changed: () => open?.card === card && open.lay(),
        },
      ),
      { bring } = brings;
    /** A picture of the card, or one that's in already, to mark up. */
    const marker = makeMarker(
      { el, iconButton },
      {
        room: () =>
          !desk.takes()
            ? 'Files can’t be added just now.'
            : mineNow().length >= FILES
              ? `A message takes ${FILES} files at most.`
              : '',
        name: () => desk.name(card),
        shoot: () => desk.shoot(card),
        tell,
        bring,
      },
    );
    const add = makeTalkAdd(
      { iconButton },
      {
        area,
        menu: desk.menu,
        file: desk.work ? null : () => (desk.takes() ? chooser.click() : tell('Files can’t be added just now.', true)),
        link: links.ask,
        picture: whole || desk.work ? null : marker.take,
      },
    );
    function lay() {
      brings.lay();
      lit();
    }
    /** A message that wasn't sent goes back in the field, over what's being written there. */
    function putBack(key) {
      const m = out.of(card).find((x) => x.key === key),
        had = area.value.trim() ? area.value : '';
      if (!m) return;
      const kept = linking.get(card),
        both = joined(m, had, kept.links);
      if (both.text.length > MAX || mineNow().length + m.files.length > FILES)
        return tell(
          'There’s no room for it beside what you’re writing. Send that first, or take some of it out.',
          true,
        );
      out.take(key);
      Object.assign(kept, both);
      area.value = both.text;
      drafts.set(card, both.text);
      links.took();
      brings.back(m.files);
      tell('');
      lay();
      area.focus({ preventScroll: true });
      mine.back?.(m.also);
    }
    area.addEventListener('paste', (e) => {
      const list = [...(e.clipboardData?.files || [])];
      if (list.length && !e.clipboardData.getData('text/plain')) {
        e.preventDefault();
        bring(list);
      }
    });
    async function clear() {
      const no = await call('DELETE', { card, all: true });
      if (!no) out.clear(card);
      return no;
    }
    const wipe = askTwice(
      iconButton,
      'Clear this chat',
      'Press again to clear the whole chat. It can’t be brought back.',
      tell,
      async () => {
        const no = await clear();
        if (!no) pop.close();
        return no;
      },
    );
    // Its two sides: what the owner and the AI say while they work on it, and what changed.
    let side = 'work';
    const past = el('div', { class: 'talk-log talk-story', tabindex: '0', hidden: true, 'aria-label': HISTORY }),
      sides = [
        ['story', 'Versions', past],
        ['work', 'Work chat', log],
      ].map(([key, name, at]) => ({
        key,
        at,
        tab: el(
          'button',
          { type: 'button', role: 'tab', 'aria-selected': String(key === side), onclick: () => turnTo(key) },
          name,
        ),
      }));
    const tabs = el(
      'div',
      { class: 'talk-tabs', role: 'tablist', 'aria-label': `${HISTORY} or Work chat` },
      sides.map((s) => s.tab),
    );
    calmTabs(tabs).addEventListener('keydown', (e) => {
      if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault();
        turnTo(side === 'work' ? 'story' : 'work');
        sides.find((s) => s.key === side).tab.focus();
      }
    });
    function turnTo(key) {
      side = key;
      theStory.leave();
      tell('');
      drawn = '';
      for (const s of sides) {
        s.tab.setAttribute('aria-selected', String(s.key === key));
        s.tab.tabIndex = s.key === key ? 0 : -1;
        s.at.hidden = s.key !== key;
      }
      pop.root.classList.toggle('story', key === 'story');
      draw();
    }
    const beside = el('div', { class: 'talk-beside' });
    const who = makeWho({ iconButton }, desk, {
      ...{ card, area, told, tell, whole },
      others: () => mine.others?.() || [], // board-panel.js
    });
    const order = whole ? makeToldIn({ el, fill, iconButton }, desk.orders(card)) : null;
    const self = desk.card(card),
      pop = makeLeaf(
        { el, iconButton },
        {
          kind: 'talk',
          title: [
            el('span', { class: 'badge' }, icon(self?.icon || 'chat')),
            el('h2', {}, self?.name || 'This card'),
            whole ? el('span', { class: 'talk-of' }, 'Chat') : tabs,
          ],
          label: `Chat about ${desk.name(card)}`,
          head: [order?.sign, wipe],
          closed: (refocus) => {
            sight.disconnect();
            fold?.end();
            area.close();
            steps.stop();
            if (open === mine) open = null;
            put(refocus);
            show();
          },
        },
        order?.root,
        past,
        log,
        el('div', { class: 'talk-foot' }, said, hint),
        tray,
        whole ? el('div', { class: 'talk-top' }, links.row, beside) : links.row,
        [readers.row(card), reads.row],
        el(
          'div',
          { class: 'card-root talk-write' },
          links.pick,
          add,
          who.root,
          chooser,
          area,
          send,
          boards.auto(told, tell, card),
        ),
      );
    pop.root.style.setProperty('--theme', desk.theme());
    if (self) pop.root.style.setProperty('--accent', self.accent);
    // Files let go anywhere on the chat are for it, and not for the board under it.
    const some = (e) => !!e.dataTransfer?.types.includes('Files');
    pop.root.addEventListener('dragover', (e) => {
      if (some(e)) {
        e.preventDefault();
        e.dataTransfer.dropEffect = desk.takes() ? 'copy' : 'none';
        pop.root.classList.add('drop');
      }
    });
    pop.root.addEventListener('dragleave', (e) => {
      if (!pop.root.contains(e.relatedTarget)) pop.root.classList.remove('drop');
    });
    pop.root.addEventListener('drop', (e) => {
      pop.root.classList.remove('drop');
      if (some(e)) {
        e.preventDefault();
        bring([...e.dataTransfer.files]);
      }
    });
    const laidOut = (text, onWiki) => renderWithCopy(iconButton, text, { onWiki });
    const steps = makeTalkSteps({ el, icon, words: (text) => laidOut(text, chip), name: nameWith }, desk, {
      card,
      head: () => [mark({ conn: 'agent' }), el('b', {}, 'Claude Code'), el('span', {}, 'AI')],
      // Who reads the end goes on seeing it as it grows. Who scrolled up stays there.
      moved: () => {
        scroll.grew();
      },
      ended: () => call('GET'),
    });
    const its = () => ({ note: notes[card], ...marks }),
      noted = makeUnder({ el, icon, iconButton }, { card, chip, when, told, tell, its });
    const saveBox = makeSaveBox(
        { el, fill, icon, iconButton },
        { made: () => desk.thing(card), tell, again: () => call('GET'), when, back: desk.back },
      ),
      /** What isn't saved yet, or null. Only for a card with code of its own. */
      toSave = () => saveBox(tries[desk.thing(card)]?.open, mineOf().kept);
    const theStory = makeTalkStory({ el, fill, icon, iconButton }, desk, {
      card,
      past,
      hint,
      area,
      mineOf,
      triesOf: () => tries[desk.thing(card)],
      toSave,
      oldest: () => oldest[desk.thing(card)],
      told,
      tell,
      twice: (...a) => askTwice(iconButton, ...a),
      chip,
      versionWord,
      when,
      begins,
    });
    const copy = makeCopies({ el }, { card, tell, said });
    let drawn = '',
      cued = '', // the message whose state is said where its answer will come (cueOf), and not under it too
      cameAt = 0, // since when something stands there
      offered = {}; // the change that waits, and since when it shows: the chat is drawn again meanwhile
    const scroll = makeTalkPlace(log, area),
      fold = whole ? makeTalkFold({ el, icon }, { log, draw, comesIn }) : null;
    // It stays open while the board moves, so what's new counts as seen only while it's in view.
    let inView = false;
    const sight = new IntersectionObserver((all) => {
      inView = all.at(-1).isIntersecting;
      look();
    });
    sight.observe(log);
    // How one that isn't sent yet stands in the chat.
    const outView = makeOutView(
      { el, icon },
      {
        out,
        long,
        words: (text) => linkedWords(text, place),
        files: (all) =>
          el(
            'div',
            { class: 'talk-files' },
            all.map((f) => pics.draw(f)),
          ),
        when,
        wrong,
        twice: (name, warn, does) => askTwice(iconButton, name, warn, tell, does),
        back: putBack,
      },
    );
    const mine = {
      card,
      root: pop.root,
      draw,
      lay,
      close: pop.close,
      ...(whole
        ? inPanel({
            area,
            links,
            beside,
            of: () => of(card),
            here: desk.has,
            name: desk.name,
            inside: (id) => mine.names?.inside(id) || [],
            menu: desk.menu,
            order: order?.sign,
            clear,
            tell,
          })
        : {}),
      begin(say, calm = false) {
        open = mine;
        if (say) {
          area.value = say;
          links.took();
          turnTo('work');
        }
        lay();
        draw();
        show();
        if (!calm) startIn(area, pop.root);
      },
    };
    return mine;

    /** A card or a board that the owner linked to, or nothing where there's none by that id. */
    function place({ card: id, board }, words = '') {
      if (id) return chip(`card:${id}`);
      const b = board && desk.board(board);
      return b
        ? named(`board:${board}`, `Go to ${b.name}`, 'board', words && !words.includes('://') ? words : b.name, b.go)
        : null;
    }
    /** quick: what its quick view shows (notes/quick-look.js). */
    function named(quick, label, glyph, name, onclick, more = {}, on = {}) {
      return cardChip({ el, icon }, { name, icon: glyph, ...more }, label, onclick, {
        'data-quick': quick,
        title: null,
        ...on,
      });
    }
    /** [[card:ID]] in an answer: that card's own name and icon, as Hetu has them, and a press leads to it. chat: it opens its chat there as well. Other [[…]] stays as it's written. */
    function chip(title, chat = false, m = null) {
      const id = /^card:([\w-]{1,64})$/.exec(title)?.[1],
        its = m && mine.names && mine.told(m.id).find((x) => x.k === title),
        at = { t: m?.id, k: title };
      if (its) {
        const c = desk.card(id || its.within.card);
        return named(
          id ? title : null,
          `Show ${its.name}${its.of ? ` in ${its.of}` : ''}, ${its.n}`,
          id ? c.icon : THINGS[its.thing].sign,
          its.name,
          () => mine.names.press(at, its),
          { accent: c.accent, n: its.n },
          mine.names.on(at),
        );
      }
      if (/^(control|display):/.test(title)) return el('b', {}, title.split('/')[1]?.replace(/^at-/, '') || title);
      if (!id) return document.createTextNode(`[[${title}]]`);
      const c = desk.card(id);
      return c
        ? named(
            `card:${id}`,
            chat ? `Open the chat of ${c.name}` : `Go to ${c.name}`,
            c.icon,
            c.name,
            () => {
              // It can have gone since this was drawn.
              const now = desk.card(id);
              if (!now) return ((drawn = ''), draw(), tell('That card isn’t on your boards any more.', true));
              now.go();
              if (chat) startSoon(id);
            },
            { accent: c.accent, on: c.on },
          )
        : el('span', { class: 'talk-gone' }, 'a card that’s gone');
    }
    /** "version 2", which opens the code as it was then. Only the words, where that version isn't kept any more or the card has no code to open. */
    function versionWord(n, words) {
      const id = desk.thing(card),
        there = tries[id]?.kept ? tries[id].kept.includes(n) : n >= (oldest[id] || 1),
        go = there && desk.past(card, n);
      return go
        ? el(
            'button',
            { type: 'button', class: 'talk-word talk-version', title: `See the code of version ${n}`, onclick: go },
            words,
          )
        : words;
    }
    /** What Fran wrote, at the right, with when and how it stands under it. */
    function mineSaid(m) {
      const w = workFor(m),
        back =
          m.state === 'taken' && w?.how !== 'on'
            ? el(
                'button',
                {
                  type: 'button',
                  class: 'talk-word',
                  onclick: async () => {
                    tell((await desk.wish('PUT', { id: m.wish, state: 'waiting' })) || (await call('GET')), true);
                  },
                },
                'Take it back',
              )
            : null;
      const does = (name, what, look = 'talk-word') =>
        el(
          'button',
          {
            type: 'button',
            class: look,
            onclick: async (e) => {
              const b = e.currentTarget;
              b.disabled = true;
              tell(await told('agent', { do: what, id: m.wish }), true);
              b.disabled = false;
            },
          },
          name,
        );
      const why =
        !w || m.state !== 'waiting'
          ? ''
          : w.how === 'failed'
            ? w.why || 'It ended without an answer.'
            : (w.how === 'soon' && !w.goes && w.why) || '';
      const work = w && worksOn(w, (agent.at?.[card] || agent).on);
      const go =
        !w || !['waiting', 'taken'].includes(m.state)
          ? null
          : w.how === 'on'
            ? does('Stop', 'stop')
            : {
                stopped: does('Ask again', 'again'),
                left: does('Ask Claude Code', 'again'),
                turn: does('Start now', 'again'),
              }[w.how] || null;
      const c = w ? null : callFor(m),
        wait =
          m.state === 'waiting' && c
            ? {
                soon: 'Sent',
                calling: 'Calling Claude',
                plan: 'Waits for your go-ahead',
                nobody: 'No Claude came',
                full: 'No more calls today',
              }[c.how]
            : '';
      // An AI has it, and hasn't taken it on. What a computer or a called Claude is doing about it says more, while there's something.
      const read =
        m.read && m.state === 'waiting' && (w ? w.how === 'left' : !['soon', 'calling', 'plan'].includes(c?.how))
          ? `Read by ${nameOf(m.read)}, ${when(m.read.at)}`
          : '';
      const stands = {
        waiting: m.wish === cued ? '' : read || work || wait || 'Waiting',
        taken: work || `${nameOf(m)} is on it`,
        ready: 'Done',
        kept: '',
      }[m.state];
      const sent = el('time', {}, when(m.at)); // before the time it was read, so the two go in order
      const ring =
        m.state === 'waiting' && calls?.on && ['nobody', 'left'].includes(c?.how)
          ? el(
              'button',
              {
                type: 'button',
                class: 'talk-word',
                onclick: async (e) => {
                  const b = e.currentTarget;
                  b.disabled = true;
                  tell(await callAgain(m.wish), true);
                  b.disabled = false;
                },
              },
              c.how === 'nobody' ? 'Call again' : 'Call Claude',
            )
          : null;
      const see =
        c?.chat && (m.state === 'taken' || ['calling', 'nobody'].includes(c.how))
          ? el('a', { class: 'talk-word', href: c.chat, target: '_blank', rel: 'noopener noreferrer' }, 'Its chat')
          : null;
      return el(
        'div',
        { class: `talk-you ${m.state}` },
        m.files
          ? el(
              'div',
              { class: 'talk-files' },
              m.files.map((f) => pics.draw({ name: f.name, href: f.url, shown: f.kind === 'image' })),
            )
          : null,
        m.words
          ? long(
              keys[m.wish] || m.wish,
              yourWords(el, m.words, (t) => linkedWords(t, place)),
              m.words,
            )
          : null,
        alongs[m.wish] ? wentAlong(alongs[m.wish], (id) => desk.name(id)) : null,
        el(
          'div',
          { class: 'talk-by' },
          askTwice(
            iconButton,
            'Take this message off',
            'Press again to take it off.',
            tell,
            async () => (await desk.wish('DELETE', { id: m.wish })) || call('GET'),
          ),
          m.words ? keeps(m.wish, m.words) : null,
          back,
          go,
          ring,
          see,
          read ? sent : null,
          stands
            ? el(
                'span',
                { class: 'talk-stands' },
                icon(
                  read
                    ? 'eye'
                    : wait && c.how === 'calling'
                      ? 'spark'
                      : { waiting: 'clock', taken: 'spark' }[m.state] || 'check',
                ),
                stands,
              )
            : null,
          read ? null : sent,
        ),
        w?.steps ? el('div', { class: 'talk-ai' }, steps.kept(m.wish, w.steps)) : null,
        noted(m),
        why ? wrong(why, w.how === 'failed' ? does('Ask again', 'again', 'plain') : null) : null,
        m.made ? el('div', { class: 'talk-by' }, el('span', {}, `${nameOf(m)} made `), chip(`card:${m.made}`)) : null,
      );
    }
    /** An AI's words with their marks, and cards by their names. m: the answer they are, if they're one. */
    function prose(text, m = null) {
      const onWiki = (k) => chip(k, false, m);
      return el('div', { class: 'notes-view' }, laidOut(text, onWiki));
    }
    /** What an AI wrote, at the left under its name. What it says Fran asked is shown as its account, never as Fran's own message. */
    function theirs(m, t, before) {
      const words = prose(m.words, m);
      return el(
        'div',
        { class: 'talk-ai' },
        el(
          'div',
          { class: 'talk-by' },
          mark(m),
          el('b', {}, nameOf(m)),
          el(
            'span',
            {},
            [nameOf(m) !== 'Your AI' && 'AI', when(m.at)].filter(Boolean).join(' · '),
            m.version && m.version !== before ? [' · ', versionWord(m.version, `version ${m.version}`)] : null,
          ),
          keeps(m.id, m.words),
          askTwice(iconButton, 'Take this off', 'Press again to take it off.', tell, () =>
            call('DELETE', { card, id: m.id }),
          ),
        ),
        m.asked ? el('p', { class: 'talk-asked' }, el('span', {}, 'You asked, in its words'), m.asked) : null,
        m.fault
          ? el('p', { class: 'talk-asked' }, el('span', {}, 'Hetu called it, because the card had a problem'), m.fault)
          : null,
        m.steps ? steps.kept(m.to, m.steps, m.at - m.steps[0].at) : null,
        words,
        nexts.view(card, m, told, tell, (words) => {
          drawn = ''; // the end is shown, wherever the chat was scrolled to
          out.add({ card, words });
          startIn(area);
        }),
        handed.went(m, t),
        noted(m),
        t.changed === m.id && !usedTold(m, mineOf().kept, newest(mineOf().kept, desk.version(card)))
          ? el('p', { class: 'talk-changed' }, icon('history'), 'The card has changed since.')
          : null,
      );
    }
    // ---------- the Story ----------
    function mineOf() {
      return story[desk.thing(card)] || { kept: [] };
    }
    /** Put a message in the Story, unless it's there. */
    function keeps(id, words) {
      return whole || mineOf().kept.some((x) => x.what === words.trim())
        ? null
        : iconButton('keep', 'Keep it in the card version history', async () => {
            const no = await told('story', { card, keep: id });
            tell(no || 'It’s in the card version history.', !!no);
          });
    }
    /** Why there's no answer, as every problem on a card is shown. */
    function wrong(why, ...more) {
      return el(
        'div',
        { class: 'card-root talk-wrong' },
        el('p', { class: 'card-said bad', role: 'status' }, el('span', {}, why), ...more),
      );
    }
    /** A change that waits, at the end of the chat: what it does, what it could newly reach, and the owner's yes or no. */
    function waits() {
      const x = desk.offer(card),
        key = JSON.stringify(x);
      if (offered.key !== key || !log.isConnected) offered = { key, at: performance.now() };
      if (!x || x.goes?.all?.card === card) return null; // it stands in the list there, with the others
      const next = mineOf().next,
        it = next?.offer === x.offer ? next : null,
        goes = x.whole ? goesSay(x.goes) : null,
        small = (name, does, kind = 'plain') => el('button', { type: 'button', class: kind, onclick: does }, name);
      const answer = (method) => async (e) => {
        const all = [...e.currentTarget.parentNode.children];
        for (const b of all) b.disabled = true;
        const no = goes?.use
          ? (await desk.saved()) || (await told(pressAt(x.goes), pressOf(x.goes, method)))
          : (await desk.answer(x, method)) || (await call('GET'));
        if (goes?.use) desk.news();
        tell(no, true);
        if (no) for (const b of all) b.disabled = false;
      };
      return el(
        'section',
        { class: 'card-root talk-next', 'data-asks': '', 'aria-label': 'A suggested change' },
        el('b', {}, x.whole ? 'A new version waits for you' : 'A suggested change'),
        it ? [el('p', {}, it.what), it.why ? el('p', { class: 'talk-why' }, it.why) : null] : null,
        x.says.concat(goes?.says || []).map((s) => el('p', { class: 'talk-reach' }, icon('info'), el('span', {}, s))),
        readLine(el, icon, x.read, desk),
        farLine(el, icon, x.from),
        codeAsks({ el, icon }, x.whole && x.asks, async () => {
          const no = await told('made/at-once', { on: true });
          tell(no || 'New versions go in by themselves now. This one still waits.', !!no);
          desk.news();
        }),
        el(
          'div',
          { class: 'talk-yes' },
          small('Leave it', late(answer('DELETE'), offered.at)),
          small(x.joins ? 'Look at it' : 'See the code', () => desk.changes(card)),
          goes?.more && !goes.first
            ? small('See all of it', () => seeAll(x.goes), 'card-go')
            : x.whole
              ? small(useSays(goes), late(answer('POST'), offered.at), useKind(goes))
              : null,
        ),
      );
    }
    /** Nothing yet: what it's for, and the first thing most people ask. */
    function empty() {
      return el(
        'div',
        { class: 'talk-none' },
        icon('chat'),
        el(
          'p',
          {},
          whole
            ? 'Ask about this board, or wish for a change. Claude Code suggests it, and you apply it.'
            : 'Ask about this card, or wish for a change. What you and your AI say about it stays here.',
        ),
        el(
          'button',
          {
            type: 'button',
            class: 'tour-word',
            onclick: () => {
              if (!whole && desk.explain?.(card)) return;
              out.add({ card, words: whole ? LOOK : EXPLAIN });
              startIn(area);
            },
          },
          whole ? 'Look this board over' : 'Explain this card',
        ),
      );
    }
    function draw() {
      if (side === 'story') {
        wipe.hidden = who.root.hidden = true;
        return theStory.draw();
      }
      const t = of(card) || { said: [] },
        { stands: _, ...what } = t,
        offer = desk.offer(card),
        going = out.of(card),
        inUse = newest(mineOf().kept, desk.version(card));
      const now = JSON.stringify([
        what,
        closed.has(card),
        connected,
        calls?.on,
        t.said.map(callFor),
        agent,
        its(),
        inUse,
        offer,
        boards.of(card),
        boards.past(card),
        shares.of(card),
        plans.of(card),
        edits.of(card),
        nexts.of(card),
        t.said.map((m) => m.went && !!desk.card(m.then?.card || m.went)),
        mineOf(),
        oldest[desk.thing(card)],
        going,
        tries[desk.thing(card)],
        fold?.key(),
      ]);
      if (now !== drawn) {
        const end = !drawn || scroll.follows();
        drawn = now;
        wipe.hidden = !t.said.length;
        const waits_ = t.said.some((m) => m.state === 'waiting'),
          mine_ = agent && agent.there !== 'off' && !closed.has(card) ? { ...agent, ...agent.at?.[card] } : null;
        const taken = mine_ && t.said.find((m) => workFor(m)?.how === 'on'),
          work = taken ? { wish: taken.wish, ...workFor(taken) } : null,
          cue = mine_ && !work ? cueOf(t.said, workFor, mine_, going) : null;
        cued = cue?.id;
        if (work || cue) cameAt ||= Date.now();
        else cameAt = 0;
        const live = steps.live(
          work,
          shownThere(el, cue, () => told('agent', { do: 'day', card }), tell),
        );
        let version = 0;
        const all = among(t.said, mineOf().kept, boards.past(card)),
          one = ({ said: m, used: x, did }) => {
            if (did) return boards.pastLine(did, told, tell);
            if (x) return usedLine(x, desk.thing(card), inUse);
            if (m.wish)
              return [handed.came(m), m.came?.part === 'back' ? null : comesIn(mineSaid(m), out.came(keys[m.wish]))];
            const n = theirs(m, t, version);
            version = m.version || version;
            return n;
          };
        fill(
          log,
          earlier.line(card, t, log, () => call('GET')),
          t.said.length ? (fold ? fold.lay(all, one) : all.flatMap(one)) : going.length ? null : empty(),
          going.map((m) => comesIn(outView(m, m.key === cued), m.at)),
          live && comesIn(live, cameAt),
          waits(),
          plans.view(card, told, tell, {
            words: prose,
            link: chatLink,
            open: goOn,
            board: (id) => desk.board(id)?.name,
          }),
          shares.view(card, told, tell),
          handed.grants(t.said, told, tell),
          offer || work ? null : toSave(), // while it's at work, or has a change that waits, there's more to come
          ...[boards, edits].map((x) => x.view(card, told, tell)),
          mine_ && NEEDS[mine_.there] ? needs(wrong, mine_, waits_) : null,
        );
        const hows = t.said.filter((m) => m.state === 'waiting').map((m) => callFor(m)?.how),
          comes = calls?.on && !closed.has(card),
          final = t.said.at(-1),
          fixes = !!final?.fault && t.changed !== final.id;
        const works = mine_ && t.said.map(workFor).filter(Boolean);
        const answered = t.said.some((m) => m.id && m.conn === 'agent'),
          goesOn = answered && !!mine_?.saved.includes(card);
        who.show(mine_, {
          ...{ whole, answered, goesOn, long: mine_?.held?.[card] },
          alone: boards.of(card).auto && !boards.of(card).x?.held,
          fresh: mine_?.there === 'on' && goesOn && !works.some((x) => x.how === 'on'),
        });
        const trouble = mine_ && troubleOf(mine_, { works, whole, lost: who.lost() });
        fill(
          hint,
          mine_
            ? trouble && el('span', {}, trouble)
            : whole || desk.work
              ? nobody({ el }, desk)
              : (waits_ || !t.said.length) && !connected
                ? [
                    el('span', {}, 'No AI is connected yet.'),
                    el(
                      'button',
                      {
                        type: 'button',
                        class: 'talk-word',
                        onclick: () => {
                          pop.close();
                          desk.connect();
                        },
                      },
                      'Connect an AI…',
                    ),
                  ]
                : hows.includes('soon') || hows.includes('calling')
                  ? el(
                      'span',
                      {},
                      hows.includes('calling')
                        ? 'Hetu called a Claude. It answers here.'
                        : 'Hetu calls a Claude in about a minute.',
                    )
                  : hows.includes('plan')
                    ? [el('span', {}, 'A called Claude can’t change cards. Ask your AI to do it.'), copy(true)]
                    : fixes
                      ? [el('span', {}, 'A called Claude can’t change cards. Ask your AI to do it.'), copy('fix')]
                      : waits_
                        ? [
                            el(
                              'span',
                              {},
                              hows.includes('full')
                                ? 'Hetu has made today’s calls. Any AI of yours can answer.'
                                : t.said.some((m) => m.state === 'waiting' && !m.read)
                                  ? 'Waits until your AI uses Hetu.'
                                  : 'Read, but nobody is on it yet.',
                            ),
                            copy(),
                          ]
                        : closed.has(card)
                          ? el(
                              'span',
                              {},
                              'What’s on this card stays on the desk. An AI gets what you write or add here, and answers in your chat with it.',
                            )
                          : t.said.some((m) => m.id)
                            ? el('span', {}, 'Only what an AI left here, not all you two said.')
                            : t.said.length
                              ? null
                              : el(
                                  'span',
                                  {},
                                  comes
                                    ? 'Hetu calls a Claude to answer you here.'
                                    : 'Your AI answers when it next uses Hetu.',
                                ),
        );
        // An AI's last message from its beginning, if it's longer than there's room for.
        if (end) {
          const last = log.lastElementChild;
          const long =
            last.matches('.talk-ai') &&
            !work &&
            !cue &&
            !steps.watched(t.said.at(-1)?.to) &&
            last.offsetHeight > log.clientHeight;
          scroll.put(long ? last.offsetTop - log.offsetTop : null);
        }
        scroll.edges();
        mine.changed?.();
      }
      look();
    }
    function look() {
      const t = of(card);
      if (inView && side === 'work' && open === mine && t?.stands === 'unseen')
        call('PUT', {
          card,
          seen: Math.max(0, ...t.said.map((m) => m.id || 0)),
          wishes: t.said.filter((m) => m.state === 'ready').map((m) => m.wish),
        });
    }
  }
  /** For X-ray (xray-give.js): how what it gave to cards stands, and who reads a message that's left on a card now. */
  const given = () => givenOf(all, { work: workFor, offer: (card) => !!desk.offer(card) }),
    reader = () =>
      agent && agent.there !== 'off'
        ? `Claude Code on ${agent.on} reads it, on your plan${agent.there === 'on' ? '.' : ', once it can answer again.'}`
        : calls?.on
          ? 'A Claude on claude.ai is called to read it, on your plan.'
          : 'The next AI of yours that looks at your messages reads it.';
  const watch = (f) => {
    watching.add(f);
    return () => watching.delete(f);
  };
  return {
    answers: () => !!agent && agent.there !== 'off',
    show,
    heard,
    start,
    press,
    redraw: () => open?.draw(),
    given,
    reader,
    watch,
    refresh: () => call('GET'),
    parts: (id) => ({ said: of(id)?.said, work: workFor, offers: [boards.of(id).x, plans.of(id), ...edits.of(id)] }),
    known: () => (rev === null ? call('GET') : ''),
    offers: { boards, edits, plans, shares, told, startSoon }, // for chat-waits.js
  };
}
