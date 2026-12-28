/* The page's own script: the stack from board.js, with what its cards saved. What they save from now on stays in this browser. */
import stack from '../board.js';
import { HetuCard } from './hetu-card.js';
import { show } from './page.js';

const json = async (name) => (await fetch(name)).json();
const [saved, last, { name, made }] = await Promise.all(['saved.json', 'inputs.json', 'hetu.json'].map(json));
const KEY = `${name} ${made}`;
let mine = {};
try {
  mine = JSON.parse(localStorage.getItem(KEY)) || {};
} catch {}
// The check (check.html) starts from what was saved on the board.
const fresh = document.documentElement.hasAttribute('data-check');
const board = stack(fresh ? saved : { ...saved, ...mine }, last);
document.getElementById('again')?.addEventListener('click', () => {
  localStorage.removeItem(KEY);
  location.reload();
});
if (!fresh)
  for (const [key, card] of Object.entries(board.named))
    if (card instanceof HetuCard)
      card.kept = (value) => {
        mine[key] = value;
        try {
          localStorage.setItem(KEY, JSON.stringify(mine));
        } catch {}
      };
try {
  await show(board, document.querySelector('main'));
} catch (e) {
  document.getElementById('error').textContent = `This page can’t start: ${e.message}`;
}
export { board };
