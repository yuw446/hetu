// What a card was asked in one of its past runs, with a way to take that prompt back.

/** ask: the prompt then. box: the card's field, or false when it can't be written in. done(): once it's in, so that it's seen. It's written as if typed, so it's saved, and undo takes it out. */
export function askedOf(el, ask, box, done) {
  if (!ask) return null;
  const use = () => {
    box.value = ask;
    box.dispatchEvent(new Event('input', { bubbles: true }));
    done();
  };
  return [
    el('h4', {}, 'Asked'),
    el('p', { class: 'ai-asked' }, ask),
    box && ask.trim() !== box.value.trim()
      ? el(
          'div',
          { class: 'ai-bar' },
          el(
            'button',
            { type: 'button', title: 'Puts it back on the card. Nothing runs yet', onclick: use },
            'Use this prompt',
          ),
        )
      : null,
  ];
}
/** Whether a past run of a Semantic card has a prompt to take back: not a message to it or a round, and not while its prompt comes by a cord (fed) or has placeholders, which were filled in then. */
export const takesBack = (run, fed, pane) => !fed && !['said', 'round'].includes(run.why) && !pane?.blanks?.length;
