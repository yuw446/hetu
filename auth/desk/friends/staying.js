// "When I end it" in "Share live…" (friends-window.js): a board that stays shared, how it stands and what's said of it, and the list of all the others there are.
// The rules are the server's (src/friends/stays.js).
const STAYS = 'stays';
const day = (ms) => new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric' });
const short = (who) => who.split('@')[0];

/** board, what: of the window. all(): every board that stays shared. named(id): a board's name. press(body): ask Hetu for a change of one. visit(id): open that board's window. */
export function makeStaying({ el, info, fill, iconButton, board, what, all, named, press, visit }) {
  const others = el('div', { class: 'show-others', hidden: true }),
    choice = el('option', { value: STAYS }, 'When I end it');
  const about = info(
    'show-stays',
    'About sharing until you end it',
    'Friends can come and work on it any time, also while you’re away. Nothing they do runs an AI, sends anything or costs you money. What an agent writes in a shared note waits until you’ve seen it. If you don’t open Hetu for 30 days it pauses.',
  );
  const has = () => all().find((x) => x.board === board) || null;
  /** This board's, in the words the window has for one that's live. Null while the window is about a show. */
  function live() {
    const x = what.stays ? has() : null;
    return x && { ...x, key: null, until: 0 };
  }
  /** A row for each of the other boards, with who can come in, and one press to end it. */
  function draw() {
    const rest = all().filter((x) => x.board !== board);
    others.hidden = !rest.length;
    fill(
      others,
      el('h3', {}, 'Also shared until you end it'),
      el(
        'ul',
        { class: 'show-people' },
        ...rest.map((x) =>
          el(
            'li',
            {},
            el(
              'button',
              {
                type: 'button',
                class: 'plain show-other',
                title: `Open what’s shared of “${named(x.board)}”`,
                onclick: () => visit(x.board),
              },
              el('b', {}, named(x.board)),
              el('small', {}, x.people.map((p) => short(p.who)).join(', ')),
            ),
            iconButton('close', `End sharing “${named(x.board)}”`, () => press({ share: x.id, do: 'end' })),
          ),
        ),
      ),
    );
  }
  return {
    others,
    live,
    draw,
    /** The choice in "Ends", which is there only for working together, and is the only one while this board stays shared. */
    ends(select) {
      if (what.together && !choice.isConnected) select.append(choice);
      if (!what.together) choice.remove();
      about.hidden = !what.stays;
      if (what.stays) select.value = STAYS;
      else if (what.hours) select.value = String(what.hours);
      select.disabled = !!live();
    },
    chosen: (select) => select.value === STAYS,
    /** Why friends don't see all of it, or ''. */
    lacks(x) {
      if (x?.why) return ['Friends can’t open it now.', x.why];
      const n = x?.left.length;
      return n
        ? [
            n > 1 ? `${n} cards aren’t shown any more.` : 'One card isn’t shown any more.',
            'It was closed, made private, or has new code. Tick what they may see, then press Update.',
          ]
        : null;
    },
    foot(x) {
      if (!x) return 'They find it in their own Hetu, under Shared with me.';
      const inside = x.people.filter((p) => p.watching).map((p) => short(p.who));
      return `Shared since ${day(x.since)}. ${inside.length ? `${inside.join(' and ')} ${inside.length > 1 ? 'are' : 'is'} here.` : 'Nobody is here just now.'}`;
    },
    about,
  };
}
