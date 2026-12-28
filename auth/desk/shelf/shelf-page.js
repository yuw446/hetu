// The shelf's page (src/shelf/shelf-page.js), for someone who isn't signed in: pressing Install asks where the pack should go.
//
// The address of their own Hetu can only be typed here. It's never taken from this page's address, another page or a message, and it's sent nowhere: this browser keeps it.
import { packLink } from '../shared/links.js';
import { showWindow } from '../shared/typing.js';

const KEPT = 'hetu-shelf-own';

/** What someone typed as the address of their Hetu: its origin, or '' when it can't be one. Only https, or http on this very computer, and never with a name or a password. */
export function ownHetu(typed) {
  const text = String(typed ?? '').trim();
  if (!text || /\s/.test(text)) return '';
  const here = /^(localhost|127\.0\.0\.1)(:|\/|$)/i.test(text),
    whole = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `${here ? 'http' : 'https'}://${text}`;
  if (!URL.canParse(whole)) return '';
  const u = new URL(whole),
    local = ['localhost', '127.0.0.1'].includes(u.hostname);
  if (u.username || u.password || (u.protocol !== 'https:' && !(local && u.protocol === 'http:'))) return '';
  return local || u.hostname.includes('.') ? u.origin : '';
}

/** Make the question work. store: where the typed address is kept. */
export function begin(
  doc,
  { store = () => localStorage, open = (to) => window.open(to, '_blank', 'noopener,noreferrer') } = {},
) {
  const dialog = doc.querySelector('dialog.ask'),
    form = dialog.querySelector('.own'),
    field = form.querySelector('input'),
    go = form.querySelector('button'),
    said = dialog.querySelector('.said');
  const to = (name) => dialog.querySelector(`[data-to="${name}"]`);
  let asked = null; // { pack, release }
  /** The button says the whole host it would open, so nobody is sent somewhere they can't read. */
  const show = () => {
    const at = ownHetu(field.value);
    go.disabled = !at;
    go.textContent = at ? `Open ${new URL(at).host}` : 'Open mine';
    said.textContent = '';
    return at;
  };
  field.addEventListener('input', show);
  field.addEventListener('change', () => {
    if (field.value.trim() && !ownHetu(field.value))
      said.textContent = 'That isn’t an address Hetu can open. It looks like hetu.example.com.';
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const at = show();
    if (!at || !asked) return;
    try {
      store().setItem(KEPT, at);
    } catch {}
    open(packLink(asked, at));
    dialog.close();
  });
  doc.addEventListener('click', (e) => {
    const a = e.target.closest?.('[data-install]');
    if (e.target === dialog) return dialog.close(); // beside the window
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    asked = { pack: a.dataset.install, release: a.dataset.release };
    to('here').href = a.href;
    to('play').href = `/?play=${asked.pack}`;
    to('file').href = a.dataset.file;
    const plays = !!a.dataset.plays; // someone else's code doesn't run for a visitor
    to('play').hidden = dialog.querySelector('[data-plays]').hidden = !plays;
    dialog.querySelector('[data-saves]').hidden = plays;
    try {
      field.value = ownHetu(store().getItem(KEPT)).replace(/^https:\/\//, '');
    } catch {}
    show();
    showWindow(dialog);
  });
}
if (globalThis.document) begin(document);
