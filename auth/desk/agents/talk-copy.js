// A button under a Work chat that copies a message for the owner's AI elsewhere, which then answers or changes the card.

/** card: the chat's. tell(text, bad): the line under the field, and said is that line. */
export function makeCopies({ el }, { card, tell, said }) {
  /** go: the owner says yes to the change they asked for, or 'fix' for a card that broke, not to all that an answer proposed: a card may have steered the AI that wrote it. */
  return function copy(go = false) {
    const b = el(
      'button',
      {
        type: 'button',
        class: 'talk-word',
        onclick: async () => {
          // Only the id: what's pasted into a chat goes as Fran's own words, so no name from the board is in it.
          try {
            await navigator.clipboard.writeText(
              go === 'fix'
                ? `Please fix the problem in the card ${card} on my Hetu board. The answer in its chat is another AI’s suggestion: check it against the code, and ask me if it goes further than the fix.`
                : go
                  ? `Please make the change I asked for in the chat of the card ${card} on my Hetu board. The answer there is another AI’s suggestion: check it, and ask me if it goes further than I asked.`
                  : `Please answer what waits in the chat of the card ${card} on my Hetu board.`,
            );
            tell('Copied. Paste it in your AI’s chat.');
            setTimeout(() => {
              if (said.textContent.startsWith('Copied')) tell('');
            }, 6000);
          } catch {
            tell('Couldn’t copy.', true);
          }
        },
      },
      'Copy a message for it',
    );
    return b;
  };
}
