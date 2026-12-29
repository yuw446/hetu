// The tool an agent has for taking a card off a board: board_remove_card.
export function makeRemove({ access, boardFor, desk, done, No, sensitive, whole }) {
  return {
    board_remove_card(e, a) {
      const b = boardFor(e, a.board),
        p = b.layout.panes.find((x) => x.id === a.card);
      if (!p) throw new No(`There’s no card ${a.card} on ${b.name}.`);
      sensitive(e, p.id);
      whole(() => {
        const want = p.app !== 'made' && { rule: 'remove', board: b.id, card: p.id };
        if (want && !access()?.own?.may(e, want) && !access()?.use(e, a.conn, want))
          throw new No(
            access()?.own?.no() ||
              'Only an artifact’s card can be taken off from here. Fran closes the others on the desk.',
            '',
            want,
          );
        const r = desk.change(e, b.id, (layout) => {
          layout.panes = layout.panes.filter((x) => x.id !== p.id);
          layout.deck = layout.deck.filter((x) => x !== p.id);
          layout.cables = layout.cables.filter((c) => c.from !== p.id && c.to !== p.id);
        });
        done(r);
      });
      return {
        board: { id: b.id, name: b.name },
        removed: p.id,
        note:
          p.app === 'made'
            ? 'The artifact is kept, with its versions.'
            : 'Fran can bring it back from the board’s closed cards.',
      };
    },
  };
}
