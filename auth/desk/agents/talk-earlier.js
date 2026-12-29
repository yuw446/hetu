// The page gets the last messages of each chat (LAST in src/agents/talks.js). A line on top of an open chat brings the ones before them, some at a time.

const MORE = 200;

/** One for all chats: { ask(): what the address of the chats needs, line(card, t, log, get) }. get(): fetch the chats, and answer what's wrong, or ''. */
export function makeEarlier({ el }) {
  let of = '',
    last = 0;
  return {
    ask: () => (of ? `?${new URLSearchParams({ card: of, last })}` : ''),
    line(card, t, log, get) {
      if (!t.earlier) return null;
      const button = el(
        'button',
        {
          type: 'button',
          class: 'talk-older talk-earlier',
          onclick: async () => {
            const end = log.scrollHeight - log.scrollTop,
              before = [of, last];
            button.disabled = true;
            of = card;
            last = t.said.length + MORE;
            if (await get()) {
              [of, last] = before;
              button.disabled = false;
            } else log.scrollTop = log.scrollHeight - end; // what was read stays where it was
          },
        },
        `Show earlier messages (${t.earlier.toLocaleString('en-US')})`,
      );
      return button;
    },
  };
}
