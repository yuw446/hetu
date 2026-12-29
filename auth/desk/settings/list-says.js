// What stands at the right of a page's name in Settings: which mode is on, and how many keys, computers and apps there are, so the list
// answers without a page being opened. One that can't be asked says nothing.
import { api } from '../shared/api.js';
import { outOf } from './performance.js';
import { MODES, modes } from './modes.js';

const ask = (path) =>
  api(`/desk/api/${path}`)
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
const count = (all) => (all?.length ? String(all.length) : '');

/** Answers { say(name, text) }, for a page that changes what's said. rows: the names. heard(what, answer): what the server said of the apps and keys, for the search. has: which pages there are, by what they say; dev: { on }, or null. */
export function listSays({ el, rows, heard }, has) {
  const say = (name, text) => {
    const row = rows.find((b) => b.querySelector('span')?.textContent === name);
    if (!row) return;
    let at = row.querySelector('.win-now');
    if (!text) return at?.remove();
    if (!at) row.children[1].after((at = el('small', { class: 'win-now' })));
    at.textContent = text;
  };
  const mode = () => say('Modes', MODES[modes.now()].name);
  if (has.modes) mode();
  if (has.dev) say('Developer', has.dev.on ? 'On' : '');
  if (has.computers) ask('computers').then((r) => say('Computers', count(r?.computers)));
  if (has.passkeys) ask('passkeys').then((r) => say('Passkeys', count(r?.passkeys)));
  if (has.storage) ask('storage').then((r) => r && say('Storage', outOf(r.used, r.most).split(' of ')[0]));
  if (has.apps)
    ask('linked').then((r) => {
      say('Connected apps', count(r?.apps));
      heard('linked', r);
    });
  if (has.keys)
    ask('keys').then((r) => {
      say('API keys', count(r?.keys));
      heard('keys', r);
    });
  return { say };
}
