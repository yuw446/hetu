// Files held over a custom card, in the card's own page (made-frame.js), so nothing here needs another file. The browser gives them to this page only.
//
// Code that takes drops itself does so. Otherwise a card that has a file field takes them anywhere on it, as if they were chosen there. A card with neither has no
// use for them, and the desk is told, so that they go to the board (dropping-in.js).

/** wire: the port to the desk. It says files: 'mine' while the card takes what's held over it, '' once that's over, 'board' when it has no use for it, and 'no'
 *  when none of the files let go fit. locked(): whether nobody's hand may change the card now. */
export function makeDropped(wire, locked = () => false) {
  const on = addEventListener.bind(window),
    say = (files) => wire.postMessage({ files });
  let taking = false;
  const over = (now) => {
    if (now || taking) say(now ? 'mine' : '');
    taking = now;
  };
  /** Whether a field takes a file. name: '' while it's still in the hand, when the browser tells its type at most. */
  const fits = (field, type, name) => {
    const all = field.accept
      .toLowerCase()
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
    return (
      !all.length ||
      (!name && (!type || all.some((x) => x.startsWith('.')))) || // an ending can't be told yet
      all.some((x) =>
        x.startsWith('.')
          ? name.toLowerCase().endsWith(x)
          : x.endsWith('/*')
            ? type.startsWith(x.slice(0, -1))
            : x === '*' || x === type,
      )
    );
  };
  /** A field is often hidden behind a button, so it's what holds it that has to show. */
  const shows = (field) => [field, field.parentElement, ...field.labels].some((x) => x?.getClientRects().length);
  /** The file field for what's held: [{ type, name }]. The nearest around the place, if there are several. */
  function fieldFor(target, files) {
    const can = [...document.querySelectorAll('input[type="file"]')].filter(
      (x) => !x.disabled && !x.webkitdirectory && shows(x) && files.some((f) => fits(x, f.type, f.name)),
    );
    for (let at = target; at && can.length > 1; at = at.parentElement) {
      const near = can.find((x) => at.contains(x) || at.control === x);
      if (near) return near;
    }
    return can[0];
  }
  /** Look at an event last, once the card's own code has had it. */
  const last = (type, does) =>
    on(
      type,
      (e) => {
        if (!e.dataTransfer?.types.includes('Files')) return;
        on(type, (x) => x === e && does(e), { once: true });
      },
      true,
    );
  last('dragover', (e) => {
    if (e.defaultPrevented) return over(false); // the card's own way, with its own marks
    const files = [...e.dataTransfer.items].filter((x) => x.kind === 'file').map((x) => ({ type: x.type, name: '' })),
      field = fieldFor(e.target, files);
    e.preventDefault();
    e.dataTransfer.dropEffect = field && !locked() ? 'copy' : 'none';
    over(!!field && !locked());
    if (!field) say('board');
  });
  on('dragleave', (e) => {
    if (!e.relatedTarget) over(false);
  });
  last('drop', (e) => {
    over(false);
    if (e.defaultPrevented) return;
    e.preventDefault(); // or the browser opens the file in place of the board
    if (locked()) return;
    const all = [...e.dataTransfer.files],
      field = fieldFor(e.target, all);
    if (!field) return say('no');
    const some = all.filter((f) => fits(field, f.type, f.name)),
      give = new DataTransfer();
    for (const f of field.multiple ? some : some.slice(0, 1)) give.items.add(f);
    field.files = give.files;
    for (const type of ['input', 'change']) field.dispatchEvent(new Event(type, { bubbles: true }));
  });
}
