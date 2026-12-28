// The first line of a custom card's story: where the card came from, as Hetu knows it (src/custom/beginning.js).

const quoted = (name) => (name ? ` “${name}”` : '');
/** In words. The name of a board or a package can be a stranger's, so it's only ever put on the page as text. */
export function beginningText({ how, name }) {
  return (
    {
      ai: 'Made by an AI',
      board: `Came with the board${quoted(name)}`,
      package: `Came in the package${quoted(name)}`,
      file: 'Came in a file',
      link: 'Came from a link',
      library: 'Copied from your library',
      docs: 'Made from an example in the docs',
      pasted: 'Pasted in by you',
      hetu: `Hetu’s own card${quoted(name)}, made yours`,
      added: 'Added by you',
    }[how] || 'Its first version isn’t kept any more'
  );
}

/** For the Story in a card's chat (talks.js), which has the notes but not the versions. api: shared/api.js. */
export function makeBeginnings({ el, api }) {
  const known = new Map(); // artifact → its beginning, which never changes
  /** The entry at the end of the list, or null when the first version has its own note there. It comes a moment later the first time. kept: the notes. when, versionWord: from the chat. */
  return function first(thing, kept, when, versionWord) {
    if (kept.some((x) => x.version === 1 && x.kind)) return null;
    const line = el('article', { class: 'talk-entry', hidden: true }),
      write = (b) => {
        const words = [
          el('b', {}, b.at ? versionWord(1, 'Version 1') : 'The beginning'),
          b.at ? el('span', {}, when(b.at).replace(/, \d.*$/, '')) : '',
        ];
        line.replaceChildren(
          el('div', { class: 'talk-by' }, words),
          el('div', { class: 'notes-view' }, el('p', {}, beginningText(b))),
        );
        line.hidden = false;
      };
    if (known.has(thing)) write(known.get(thing));
    else
      api(`/desk/api/made/${thing}/story`)
        .then((r) => (r.ok ? r.json() : null))
        .then((r) => {
          if (!r?.began) return;
          known.set(thing, r.began);
          write(r.began);
        })
        .catch(() => {}); // the Story is there without it
    return line;
  };
}
