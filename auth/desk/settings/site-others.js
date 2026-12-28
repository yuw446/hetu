// "Your other websites" at the end of the window for websites (site.js).

const when = (ms) =>
  new Date(ms).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** box: where they go. now: the last look, with all websites and the one that's in the window. link(name): its address, to open. leave(name, button): take it offline. */
export function siteOthers({ el, fill }, box, now, { link, leave }) {
  const list = now.sites.filter((s) => s.name !== now.live?.name);
  box.hidden = !list.length;
  fill(
    box,
    el('h4', {}, 'Your other websites'),
    el(
      'ul',
      {},
      ...list.map((s) =>
        el(
          'li',
          {},
          el(
            'span',
            { class: 'share-name' },
            link(s.name),
            el('small', {}, `“${s.title}”${s.also ? `, also at ${s.also}` : ''}, since ${when(s.at)}`),
          ),
          el(
            'button',
            {
              type: 'button',
              class: 'plain',
              'aria-label': `Take ${s.name} offline`,
              onclick: (e) => leave(s.name, e.currentTarget),
            },
            'Take offline',
          ),
        ),
      ),
    ),
  );
}
