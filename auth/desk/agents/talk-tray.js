// The pictures and files that go with a message of a card's chat, before it's sent (talks.js): how each stands over the field, and how one gets there.
import { ready } from './marking.js';
import { startIn } from '../shared/typing.js';

/**
 * list(): what's there now, [{ id once it's in, got: { name, href, shown }, node, one }]. most: how many a message takes. takes(): whether any can be added.
 * pics: note-files.js. mark(what, f): mark up a picture that's in (marking.js). changed(): draw them again, if that chat is open.
 * tray: where they stand. area: the chat's field. root(): the whole chat.
 * Answers { bring(files, from), back(all): those of a message that wasn't sent, lay(): draw them in the tray }.
 */
export function makeBrings(
  { el, icon, iconButton },
  { list, most, takes, mark, pics, tell, changed, tray, area, root },
) {
  /** Writing goes on in the field. With the focus nowhere, the next letter would open the board's menu for a new card. */
  const write = () => startIn(area, root());
  function lay() {
    const had = tray.contains(document.activeElement) ? document.activeElement : null;
    tray.replaceChildren(...list().map((f) => f.node));
    tray.hidden = !list().length;
    // Drawn anew, a button in it loses the focus, or is gone, as once its picture was taken out.
    if (had?.isConnected && !tray.hidden) had.focus({ preventScroll: true });
    else if (had) write();
  }
  /** Make f that file: { id, got, node }. got: { name, href, shown }. from: what it was marked up from, { base, marks }, or nothing: then it's marked as it is. off(): take it out. */
  function into(f, { name, href, shown }, off, from = null) {
    f.id = /^\/desk\/files\/([0-9a-f]{16})\//.exec(href)?.[1] || '';
    f.got = { name, href, shown };
    const src = href.split('#')[0],
      base = async () => from || { base: await (await fetch(src)).blob() };
    f.node = el(
      'span',
      { class: `talk-has${shown ? ' shown' : ''}` },
      shown
        ? el(
            'button',
            {
              type: 'button',
              class: 'talk-mark',
              title: 'Mark up',
              'aria-label': `Mark up ${name}`,
              onclick: async () => mark({ ...(await base()), name }, f),
            },
            el('img', { src, alt: '' }),
          )
        : [icon('note'), el('span', {}, name)],
      iconButton('close', `Don’t send ${name}`, off),
    );
    return f;
  }
  /** Take a file out of what isn't sent. */
  const dropped = (f) => () => {
    const all = list();
    all.splice(all.indexOf(f), 1);
    changed();
  };
  /** of: what a marked picture was made from, instead: the file it takes the place of. */
  async function bring(files, { of = null, instead = null } = {}) {
    if (!files.length) return;
    write();
    if (!takes()) return tell('Files can’t be added just now.', true);
    if (list().length + files.length - (instead ? 1 : 0) > most)
      return tell(`A message takes ${most} files at most.`, true);
    tell('');
    for (const file of files) {
      const f = { node: el('span', { class: 'talk-getting' }, file.name), id: '', one: null },
        at = list().indexOf(instead),
        off = dropped(f);
      if (at < 0) list().push(f);
      else list()[at] = f;
      changed();
      ready(file)
        .then((small) => {
          f.one = pics.add(small, {
            told() {},
            stuck() {},
            again() {},
            here(got) {
              if (!got) return off();
              into(f, got, off, { base: small, ...of });
              changed();
            },
          });
          f.node = f.one.node;
          changed();
        })
        .catch((e) => {
          off();
          tell(e.message, true);
        });
    }
  }
  function back(all) {
    for (const got of all) {
      const f = {};
      list().push(into(f, got, dropped(f)));
    }
  }
  return { bring, back, lay };
}
