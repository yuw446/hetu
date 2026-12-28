// The settings icon in a chat's field: one button, and all that can be chosen about who answers in its menu. A card's chat and a board's fill it in
// talk-who.js, and X-ray in xray.js.

/** area: the field. menu(at, items, more): opens a menu at a button. items(): what's in it now. title: its name. Answers { root, says(words): who answers, for whoever rests on it }. */
export function makeSet({ iconButton }, { area, menu, items, title }) {
  let shut = 0, // when the menu last closed
    again = false; // this press is what closed it, so it doesn't open it anew
  const root = iconButton(
    'tune',
    title,
    (e) => {
      if (again && e.detail) return;
      const typing = document.activeElement === area;
      root.setAttribute('aria-expanded', 'true');
      menu(root, items(), {
        title,
        over: area, // above the field, so what's written stays in sight
        quiet: typing, // a phone or tablet keeps its keyboard if it was there, and never gets it by this
        restore: typing ? area : root,
        closed: () => {
          shut = performance.now();
          root.setAttribute('aria-expanded', 'false');
        },
      });
    },
    { class: 'icon talk-set', 'aria-haspopup': 'menu', 'aria-expanded': 'false' },
  );
  root.addEventListener('pointerdown', (e) => {
    again = shut >= e.timeStamp;
  });
  root.addEventListener('mousedown', (e) => e.preventDefault());
  return {
    root,
    says(words) {
      root.title = words;
      root.setAttribute('aria-label', `${title}: ${words}`);
    },
  };
}
