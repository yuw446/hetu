// While one check of who they are counts for other risky steps too (Settings, Passkeys), a mark in the top bar says so, and a press ends it.
// The server keeps the time (src/people/check.js); this only shows it.
import { api } from '../shared/api.js';
import { icon } from '../shared/icons.js';

/** beside: the mark it stands after. say(text): a line at the top. Answers { hear(ms) }: how long is left, as the server says. */
export function makeCheckTime({ beside, say }) {
  let until = 0,
    timer = 0,
    b = null;
  async function end() {
    b.disabled = true;
    const r = await api('/desk/api/passkeys/end', { method: 'POST' }).catch(() => null);
    b.disabled = false;
    if (!r?.ok) return say('That didn’t work. Try again.');
    hear(0);
    say('Risky steps ask again.');
  }
  function show() {
    clearTimeout(timer);
    const left = until - Date.now();
    if (left <= 0) {
      if (b) b.hidden = true;
      return;
    }
    if (!b) {
      b = document.createElement('button');
      b.type = 'button';
      b.className = 'trusted unlocked unasked';
      b.dataset.ownLook = '';
      b.append(icon('finger'));
      b.addEventListener('click', end);
      beside().after(b);
    }
    const mins = Math.ceil(left / 60_000),
      says = `Most risky steps go on without a check for ${mins} more minute${mins === 1 ? '' : 's'}. Press to be asked again.`;
    b.hidden = false;
    b.title = says;
    b.setAttribute('aria-label', says);
    b.dataset.left = `Fewer checks, ${mins} min`;
    timer = setTimeout(show, (left % 60_000 || 60_000) + 50);
  }
  function hear(ms = 0) {
    until = ms ? Date.now() + ms : 0;
    show();
  }
  // Passed just now: shown at once, and not only when the server is next asked.
  addEventListener('hetu-checked', (e) => {
    const { step, lasts } = e.detail;
    if (lasts && step !== 'unlock' && step !== 'judge') hear(lasts * 60_000);
  });
  return { hear };
}
