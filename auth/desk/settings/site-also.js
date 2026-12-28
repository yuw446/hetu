// "Also at" in the window for websites (site.js): a second address that shows the same page, such as neotype.home.test (src/cards/site-alias.js).
// The addresses come from the server, so nobody types one here. There's nothing to see until it has one.

/** Both addresses of a website, as words. */
export const bothOf = (where, also) => (also ? `${where} and ${also}` : where);

/** changed(): another one was picked. picked() is null until then, and the website keeps the one it has. */
export function siteAlso({ el }, changed) {
  let mine = null;
  const pick = el('select', {
      id: 'site-also',
      onchange: () => {
        mine = pick.value;
        changed();
      },
    }),
    row = el('div', { class: 'set-row site-also', hidden: true }, el('label', { for: 'site-also' }, 'Also at'), pick);
  return {
    row,
    picked: () => mine,
    /** For another website: back to the one that has. */
    forget: () => {
      mine = null;
    },
    /** r: the server's look at an address. One that shows another website can't be picked, and says which. */
    show(r) {
      const list = r.aliases || [];
      row.hidden = !list.length || !!r.no;
      pick.replaceChildren(
        el('option', { value: '' }, 'No other address'),
        ...list.map(({ address, site }) => {
          const taken = !!site && site !== r.name;
          return el('option', { value: address, disabled: taken }, taken ? `${address} (shows “${site}”)` : address);
        }),
      );
      if (r.also && !list.some((x) => x.address === r.also))
        pick.append(el('option', { value: r.also, disabled: true }, r.also));
      pick.value = r.also || '';
    },
    /** What the next Update changes about it, in words, or ''. */
    news(r) {
      const was = r.live?.also || '',
        now = r.also || '';
      if (!r.live || was === now) return '';
      return [was && `${was} stops showing this page.`, now && `${now} shows this page too.`].filter(Boolean).join(' ');
    },
  };
}
