// Changes to the board that Claude Code suggests in a card's Work chat, at the end of it: what each one does, and Cancel or Apply for all of
// them. The server works out the lines, tries them anew on Apply, and does all or nothing (src/agents/board-offers.js).
import { late } from '../shared/late.js';
import { cardChip } from './card-chip.js';
import { farLine } from './read-for.js';
import { changedText } from './words-changed.js';
import { boardAsks } from './why-asks.js';
import { onHold } from '../cards/hold.js';
import { IN_CHAT, WHERE } from './user-levels.js';
import { isSpot } from './planted.js';
import { SAYS } from './order-words.js';

/** What each kind of line is called: its icon, and its words. */
const DOES = {
  add: ['plus', 'Add'],
  remove: ['trash', 'Take off'],
  cut: ['close', 'Cut'],
  plug: ['cord', 'Plug'],
  set: ['pencil', 'Change'],
  swap: ['copy', 'Swap'],
  look: ['tune', 'New look for'],
  stack: ['folder', 'Stack'],
  restack: ['folder', 'Change the stack'],
  unstack: ['folder', 'Take apart'],
  board: ['tune', 'New look for the board'],
  place: ['enter', 'Move'],
  wait: ['clock', 'Waits for Start'],
  give: ['tune', 'Settings'],
  code: ['code', 'New code for'],
};

/** desk: as talks.js has it. Answers { got(all, auto, at), of(card), view(card, told, tell), auto(told, tell, card) }, and for chat-waits.js waits(), says(x, told, tell, sees), answer(x, what, told) and undo(x, told): told sends a press, tell says what's wrong. */
export function makeBoardOffer({ el, icon, iconButton }, desk) {
  let all = [],
    auto = false,
    levels = {}, // where the board's shield says what agents may do (board-users.js), that counts and not the switch: { card: no, ask or yes }
    apart = {}; // the chats that another computer answers: { card: { auto } }
  const seen = new Map(); // the suggestion of a card's chat: { key, at: since when it shows as it does now, node, top }
  const autoOf = (card) => (levels[card] ? levels[card] === 'yes' : (apart[card]?.auto ?? auto)),
    of = (card) => ({ auto: autoOf(card), x: all.find((x) => x.card === card && !x.away) });
  /** A card by its name, which leads to it. The name is the server's, as the yes covers it. */
  function chip({ card, name }) {
    const c = desk.card(card);
    return cardChip(
      { el, icon },
      { ...c, name, n: desk.numberOf?.(card) },
      `Go to ${c?.which ? `the ${c.which} ` : ''}${name}`,
      () => c?.go(),
    );
  }
  /** What a line names, held together where it wraps: which of the cards of one name, the card, and its socket. The spaces are for who hears or copies it. */
  function end(x, before = null) {
    const which = desk.card(x.card)?.which;
    return el(
      'span',
      { class: 'talk-end' },
      before && [before, ' '],
      which && [el('span', { class: 'talk-which' }, which), ' '],
      chip(x),
      x.port && [' ', el('span', { class: 'talk-port' }, x.port)],
    );
  }
  let rest = 0,
    waits = 0;
  /** While a line is pointed at, or has the keyboard, its cards and cord are lit on the board. The line may be drawn anew meanwhile, and then never hears that it was left. */
  function lights(node, x) {
    const cards = [x.card, x.from?.card, x.to?.card, ...(x.cards || []).map((c) => c.card)].filter(Boolean);
    if (!cards.length || !desk.point) return node;
    const on = () => node.isConnected && node.matches(':hover, :focus-within'),
      off = () => {
        clearInterval(rest);
        desk.point(null);
      },
      light = () => {
        clearInterval(rest);
        desk.point({ cards, cord: x.cord });
        rest = setInterval(() => on() || off(), 400);
      },
      soon = () => {
        clearTimeout(waits);
        waits = setTimeout(() => on() && light(), 250); // not for a pointer that only passes over
      };
    node.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && soon());
    node.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && !on() && off());
    node.addEventListener('focusin', (e) => e.target.matches(':focus-visible') && light());
    node.addEventListener('focusout', () => setTimeout(() => on() || off()));
    return node;
  }
  const titles = new Map(); // of notes that a step puts on the board: id → what it's called, once it's known
  /** Which note it is: its title, or its id until that's here and when there's none. */
  function noteOf(id) {
    const at = el('span', { class: 'talk-note' }, titles.get(id) || id);
    if (!titles.has(id))
      desk
        .api(`/desk/api/notes/${encodeURIComponent(id)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (!j?.note?.title) return;
          titles.set(id, `“${j.note.title}”`);
          at.textContent = titles.get(id);
        })
        .catch(() => {});
    return at;
  }
  /** A few words stand beside what they're for, and a text under it. */
  const given = (name, text) =>
    el(
      'div',
      { class: `talk-given${text.length <= 32 && !text.includes('\n') ? ' short' : ''}` },
      el('span', {}, name),
      el('pre', {}, text),
    );
  /** What the agent wrote for a step, whole and as it is: a prompt, a setting. */
  const said = (x) =>
    (x.said || []).map((s) =>
      s.name === 'prompt' && x.before
        ? el('div', { class: 'talk-given' }, el('span', {}, 'prompt'), changedText(el, x.before, s.text))
        : given(s.name, s.text),
    );
  /** A card's new code, which goes in with the rest: what Hetu says of it, what its agent wrote, and the code itself. waits: it can still be looked at beside the code in use. */
  const codeOf = (x, waits) =>
    el(
      'div',
      { class: 'talk-code' },
      x.says.map((s) => el('p', {}, s)),
      x.what ? el('p', { class: 'talk-why' }, `Its words: “${x.what}”`) : null,
      waits && desk.changes
        ? el('button', { type: 'button', class: 'talk-word', onclick: () => desk.changes(x.card) }, 'See the code')
        : null,
    );
  function line(x, waits) {
    const [sign, word] = DOES[x.do],
      between = (all) => all.flatMap((c, i) => (i ? [' ', end(c)] : [end(c)]));
    const row = el(
      'li',
      { class: `does-${x.do}` },
      icon(sign),
      el(
        'div',
        {},
        el('b', {}, word),
        x.cord || x.do === 'give'
          ? [' ', end(x.from), ' ', end(x.to, el('span', { class: 'talk-port' }, '→')), x.as ? `, as “${x.as}”` : '']
          : x.card
            ? [' ', end(x), x.do === 'add' && x.kind.toLowerCase() !== x.name.toLowerCase() ? ` (${x.kind})` : '']
            : x.n
              ? ` ${x.n} ${x.n === 1 ? 'card' : 'cards'} to make room`
              : null,
        x.rows ? gives(x) : null,
        x.do === 'code' ? codeOf(x, waits === true) : null,
        x.had
          ? el(
              'p',
              { class: 'talk-reach' },
              icon('history'),
              el('span', {}, `From before the new code of ${x.from.name}.`),
            )
          : null,
        x.out ? outOf(x) : null,
        x.note ? [': ', noteOf(x.note)] : null,
        x.cards?.length ? [' with ', ...between(x.cards)] : null,
        said(x),
      ),
    );
    return lights(row, x);
  }
  const unfolded = new Set(); // what is open, by the ID of an applied one or by a value itself: the chat is drawn anew while it's read
  const keepsOpen = (key) => (e) =>
    e.currentTarget.isConnected && unfolded[e.currentTarget.open ? 'add' : 'delete'](key);
  /** A setting's value, which opens where the few words for it don't say all of it. */
  const valueOf = (r) =>
    r.whole === undefined
      ? r.text
      : el(
          'details',
          { class: 'talk-whole', open: unfolded.has(r.whole), ontoggle: keepsOpen(r.whole) },
          el('summary', {}, r.text),
          el('pre', {}, r.whole),
        );
  /** Where a card could send what it gets, by name. */
  function outOf({ to, out }) {
    const all = [...out.sites, ...out.cards.map(chip), ...(out.more ? [`${out.more} more`] : [])];
    return el(
      'p',
      { class: 'talk-reach' },
      icon('info'),
      el(
        'span',
        {},
        chip(to),
        ' could send these out, by way of ',
        all.flatMap((x, i) => [i ? (i < all.length - 1 ? ', ' : ' and ') : '', x]),
        '.',
      ),
    );
  }
  /** Settings that go from one card to another: each by its name there, with what it is there now beside what it gets. */
  const gives = (x) =>
    el(
      'dl',
      { class: 'talk-gives' },
      x.rows.flatMap((r) => [
        el('dt', {}, r.as),
        el(
          'dd',
          {},
          r.same
            ? [valueOf(r), el('small', {}, ', already there')]
            : r.was === undefined
              ? valueOf(r)
              : [el('small', {}, r.was, ' → '), valueOf(r)],
          r.at
            ? el(
                'small',
                {},
                `, from a save of ${new Date(r.at).toLocaleDateString([], { month: 'short', day: 'numeric' })}`,
              )
            : null,
        ),
      ]),
    );
  /** What a card's new code has no use for, and nothing takes over. */
  const leftOf = (x) =>
    (x.left || []).map((c) =>
      el(
        'p',
        { class: 'talk-reach' },
        icon('history'),
        el(
          'span',
          {},
          'Not used any more: ',
          c.rows.map((r) => `“${r.name}” (${r.text})`).join(', '),
          '. ',
          chip(c),
          ` keeps ${c.rows.length > 1 ? 'them' : 'it'} under Content version history…`,
        ),
      ),
    );
  async function undo(x, told) {
    const no = (await desk.saved()) || (await told('agent', { do: 'undo', id: x.id }));
    desk.news();
    return no;
  }
  /** Undo of one that was applied, while the board is still as it left it. */
  const undoOf = (x, told, tell, look) =>
    x.undo
      ? el(
          'button',
          {
            type: 'button',
            class: look,
            onclick: async (e) => {
              const b = e.currentTarget;
              b.disabled = true;
              const no = await undo(x, told);
              tell(no || 'It’s as it was before.', !!no);
              b.disabled = false;
            },
          },
          'Undo',
        )
      : null;
  const madeSays = (x) =>
    `Made ${x.lines.length} ${x.lines.length === 1 ? 'change' : 'changes'}${x.undone ? ', undone since' : ''}`;
  /** One that was put away, or that others came after: a line at its place in the conversation (among in talk-used.js), which opens to what it did. */
  const past = (x, told, tell) =>
    el(
      'div',
      { class: 'talk-board talk-past' },
      el(
        'details',
        {
          open: unfolded.has(x.id),
          ontoggle: (e) => {
            const its = e.currentTarget;
            if (its.open && its.isConnected && !unfolded.has(x.id)) its.parentNode.scrollIntoView({ block: 'nearest' });
            keepsOpen(x.id)(e);
          },
        },
        el(
          'summary',
          {},
          icon(x.undone ? 'undo' : 'check'),
          el('span', { class: 'past-says' }, madeSays(x)),
          icon('unfold'),
        ),
        el('ol', {}, x.lines.map(line)),
        leftOf(x),
      ),
      undoOf(x, told, tell, 'talk-word'),
    );
  /** The newest that was applied, at the end of the chat: what it did, folded, with Undo, until it's put away. */
  function did(x, told, tell) {
    return el(
      'div',
      { class: 'card-root talk-next talk-board talk-done' },
      el(
        'details',
        {
          open: unfolded.has(x.id),
          ontoggle: keepsOpen(x.id),
        },
        el('summary', {}, icon('unfold'), madeSays(x)),
        el('ol', {}, x.lines.map(line)),
        leftOf(x),
      ),
      el(
        'div',
        { class: 'talk-ends' },
        undoOf(x, told, tell, 'plain'),
        iconButton('close', 'Put this away. It stays in the conversation', async (e) => {
          const b = e.currentTarget;
          b.disabled = true;
          const no = await told('agent', { do: 'away', id: x.id });
          b.disabled = false;
          tell(no, true);
        }),
      ),
      x.undo ? null : el('small', {}, 'The board changed since. Its versions can take it back.'),
    );
  }
  /** The switch by the message box, a tab on its left edge: whether what it suggests for the board is applied at once. On needs a check that it's them, which the desk asks for. */
  const tabs = new Map(); // the switches of the chats that are open, and whose they are
  const NAME = 'Auto allow board changes',
    says = (card) =>
      levels[card]
        ? `${IN_CHAT[levels[card]]}, ${WHERE}`
        : `${NAME}: ${autoOf(card) ? 'on. It changes the board by itself, and you can undo that' : 'off. It asks first'}`;
  const showTab = (tab, card) => {
    tab.setAttribute('aria-checked', String(autoOf(card)));
    tab.title = says(card);
    if (levels[card]) tab.setAttribute('aria-disabled', 'true');
    else tab.removeAttribute('aria-disabled');
  };
  async function flip(on, card, told, tell) {
    const no = await told('agent', { do: 'auto', on, card });
    tell(no || (on ? 'It changes the board by itself now.' : 'It asks before it changes the board.'), !!no);
  }
  const letThrough = (told, tell, card) => {
    const tab = el(
      'button',
      {
        type: 'button',
        class: 'talk-auto',
        role: 'switch',
        'aria-label': NAME,
        onclick: async () => {
          if (levels[card]) return tell(`${says(card)}.`);
          tab.disabled = true;
          await flip(!autoOf(card), card, told, tell);
          tab.disabled = false;
          showTab(tab, card);
        },
      },
      icon('bolt'),
    );
    onHold(tab, () => ({ label: NAME, go: () => tell(`${says(card)}.`) })); // a finger can't point at it to read what it is
    showTab(tab, card);
    tabs.set(tab, card);
    return tab;
  };
  /** What one that waits says, over its buttons. sees(line): whether its card's code can be looked at from here. */
  const saysOf = (x, told, tell, sees = () => true) => {
    const n = x.lines.length;
    return [
      x.stamp || x.after
        ? el(
            'ol',
            {},
            x.lines.map((l) => line(l, sees(l))),
          )
        : el(
            'p',
            { class: 'talk-reach' },
            icon('info'),
            el(
              'span',
              {},
              x.slow
                ? 'Hetu is too busy to check these just now. They still wait.'
                : 'The board is different now, so these can’t be made any more.',
            ),
          ),
      leftOf(x),
      farLine(el, icon, x.from),
      x.after && x.asks?.why !== 'heard' ? null : boardAsks({ el, icon }, x.asks, () => flip(true, x.card, told, tell)),
      x.after
        ? el(
            'p',
            { class: 'talk-reach' },
            icon('info'),
            el(
              'span',
              {},
              x.its?.every((c) => c.open)
                ? [
                    ...x.its.flatMap((c, i) => [i ? ' and ' : '', chip(c)]),
                    ` ${x.its.length > 1 ? 'are' : 'is'} open in the editor. Close ${x.its.length > 1 ? 'them' : 'it'} there, and you can apply all of this.`,
                  ]
                : [
                    (n === 1 ? 'It goes' : 'They go') + (x.its ? ' with the new code of ' : ' with the new code above'),
                    x.its?.flatMap((c, i, all) => [i ? (i < all.length - 1 ? ', ' : ' and ') : '', chip(c)]),
                    `. Once you’ve used ${x.its?.length > 1 ? 'them' : 'it'}, ` +
                      (x.then ? `${n === 1 ? 'it’s' : 'they’re'} made.` : `you can apply ${n === 1 ? 'it' : 'them'}.`),
                  ],
            ),
          )
        : null,
      x.why ? el('p', { class: 'talk-why' }, `Its reason: “${x.why}”`) : null,
    ].flat();
  };
  /** The card that one gives a new prompt, when it's applied. */
  const promptOf = (x, what) => what === 'apply' && x.lines.find((l) => l.before)?.card;
  /** what: 'apply' or 'cancel'. go: with a new prompt, let its card run too. Answers what went wrong, or ''. What was moved and isn't saved yet goes first, since the steps are done on the saved board. */
  async function answer(x, what, told, go = false) {
    const card = promptOf(x, what),
      no =
        (card && (await desk.press?.settled(card))) ||
        (what === 'apply' && (await desk.saved())) ||
        (await told('agent', { do: what, id: x.id, stamp: x.stamp, ...(go ? { go } : {}) }));
    if (what === 'apply') desk.news();
    if (card && !no) await desk.press?.taken(card);
    return no;
  }
  function view(card, told, tell) {
    const { x } = of(card);
    if (!x) {
      seen.delete(card);
      return null;
    }
    if (x.done) return did(x, told, tell);
    const key = x.id + (x.stamp || '') + (x.after ? ' after' : '') + (x.asks ? ` ${x.asks.why}` : ''),
      had = seen.get(card),
      now = had?.key === key && had.node.isConnected ? had : { key, at: performance.now() };
    seen.set(card, now);
    // The card whose prompt this changes and nothing else, and what making it with that costs.
    const its = x.go && x.lines.find((l) => l.do === 'set').card,
      cost = its ? (desk.press?.cost(its) ?? null) : null,
      makes = cost !== null,
      lines = makes ? x.lines.filter((l) => l.do !== 'wait') : x.lines;
    const press = (what, go) => async (e) => {
      const both = [...e.currentTarget.parentNode.children];
      for (const b of both) b.disabled = true;
      const no = await answer(x, what, told, go);
      tell(no, true);
      if (go && !no) tell(await desk.press.go(its), true);
      if (no) for (const b of both) b.disabled = false;
    };
    const button = (name, what, kind, go) =>
      el('button', { type: 'button', class: kind, onclick: (e) => late(press(what, go), now.at)(e) }, name);
    const n = lines.length;
    now.node = el(
      'section',
      { class: 'card-root talk-next talk-board', 'data-asks': '', 'aria-label': 'Suggested changes to the board' },
      el(
        'b',
        {},
        x.stamp || x.after ? `Claude Code suggested ${n} ${n === 1 ? 'change' : 'changes'}` : 'Suggested changes',
      ),
      saysOf({ ...x, lines }, told, tell),
      el(
        'div',
        { class: 'talk-yes' },
        button(isSpot(card) ? SAYS.decline : 'Cancel', 'cancel', 'plain'),
        x.stamp ? button('Apply', 'apply', makes ? 'plain' : 'card-go') : null,
        makes ? button(`Apply and ${x.go}${cost ? ` · ${cost}` : ''}`, 'apply', 'card-go', true) : null,
      ),
    );
    // Drawn again in another place, the buttons take no press for a moment either.
    requestAnimationFrame(() => {
      const { top } = now.node.getBoundingClientRect();
      if (now.top !== undefined && Math.abs(top - now.top) > 4) now.at = performance.now();
      now.top = top;
    });
    return now.node;
  }
  return {
    got: (list, on, at, set) => {
      levels = set || {};
      all = list || [];
      apart = at || {};
      auto = !!on;
      for (const [tab, card] of tabs)
        if (!tab.isConnected) tabs.delete(tab);
        else if (!tab.disabled) showTab(tab, card);
    },
    of,
    waits: () => all.filter((x) => !x.done && !x.away),
    says: saysOf,
    answer,
    undo,
    /** Those that stand in this chat's conversation, the oldest first. */
    past: (card) => all.filter((x) => x.card === card && x.away).reverse(),
    pastLine: past,
    view,
    auto: letThrough,
    line,
  };
}
