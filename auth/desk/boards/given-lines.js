// Signed out, the Hetu menu's lines for the boards that come with Hetu and were closed (given.js): bring one back as it was, or start it afresh.
export const givenLines = (S, { item, openOurs, flash }) =>
  (S.given || [])
    .filter((b) => !Object.values(S.ours).includes(b.key))
    .flatMap((b) =>
      [
        [`Bring back ${b.name}`, b.icon, false],
        [`Start ${b.name} afresh`, 'reload', true],
      ].map(([name, sign, fresh]) =>
        item(
          name,
          sign,
          async () => {
            const no = await openOurs(b.key, { fresh });
            if (no) flash(no);
          },
          { popup: false, off: false },
        ),
      ),
    );
