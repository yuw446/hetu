// "Apply and make" in a Work chat (board-offer.js): once a new prompt is applied, the card's own Make or Run is pressed, so it's the card that says what it costs and how it goes.
import { wordsFirst } from '../boards/rest.js';

const pause = (ms) =>
  new Promise((r) => {
    setTimeout(r, ms);
  });

/** For ai.js: what's typed on a card, before a new prompt is put in and after. views: the cards as they're drawn. cards: what the server last said of them. */
export function makeWordsIn({ views, cards, refresh }) {
  const of = (id) => [...views].filter((v) => v.id === id && v.save && v.root.isConnected);
  return {
    idle: (id) => cards.get(id)?.state === 'idle' && of(id).length > 0,
    /** What was typed last is in, or why not. */
    settled: async (id) =>
      (await wordsFirst(of(id))) ? 'What you wrote on the card isn’t saved yet. Try again in a moment.' : '',
    /** The prompt that was put in shows on the card, also where the cursor is in it: the words from before would be saved over it. */
    async taken(id) {
      for (let n = 0; n < 3 && !(await refresh()); n++);
      const { ask } = cards.get(id) ?? {};
      if (ask !== undefined) for (const v of of(id)) v.put(ask);
    },
  };
}

/** For the chats. ai(): ai.js, or null while it isn't there. pane(id), node(id): a card and its element. news(): look for what changed on the server. */
export function makePress({ ai, pane, node, news }) {
  const button = (id) => node(id)?.querySelector('.card-go');
  return {
    settled: async (id) => (await ai()?.wordsIn.settled(id)) || '',
    taken: async (id) => {
      await ai()?.wordsIn.taken(id);
    },
    /** What a press would cost, in words, or '' when it's free or not known. Null when the card can't be made to run from here. */
    cost(id) {
      const b = button(id);
      if (!b || b.disabled || !ai()?.wordsIn.idle(id)) return null;
      return / · (.+)$/.exec(b.textContent)?.[1] ?? '';
    },
    /** Press it, once this page has the board as it was applied. Answers what's wrong, or ''. */
    async go(id) {
      for (let n = 0; n < 20 && pane(id)?.wait; n++) {
        if (n) await pause(250);
        await news();
      }
      const b = button(id);
      if (!b || b.disabled || pane(id)?.wait)
        return 'The prompt is on the card. It couldn’t be started from here, so press its button.';
      b.click();
      return '';
    },
  };
}
