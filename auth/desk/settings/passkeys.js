// Settings: their passkeys, which show that it's them before a risky step (check.js; src/people/check.js has the rules).
import { api } from '../shared/api.js';
import { makePasskey } from './check.js';

const call = async (path = '', method = 'GET', body) => {
  try {
    const r = await api(`/desk/api/passkeys${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    return { ok: r.ok, ...(await r.json().catch(() => ({}))) };
  } catch {
    return { ok: false, error: 'You seem to be offline.' };
  }
};
const day = (ms) =>
  new Date(ms).toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: new Date(ms).getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
  });

/** The page of Settings about passkeys: { view, load() }. */
export function passkeysPart({ el, fill, iconButton, info, words, line, choiceRow }) {
  const list = el('div', { class: 'keys', role: 'list' }),
    about = el('small'),
    { node: under, say } = line(about),
    add = iconButton('plus', 'Add a passkey', adding),
    often = el('div');
  const view = el(
    'div',
    { class: 'set-page' },
    el(
      'div',
      { class: 'set-row' },
      el(
        'span',
        { class: 'set-what' },
        el(
          'span',
          { class: 'set-name' },
          'Your passkeys',
          info(
            'passkeys-tip',
            'About passkeys',
            'Hetu asks for one before risky steps, such as adding an API key, inviting someone or connecting an AI. One in Apple Passwords works on all your Apple devices.',
          ),
        ),
        under,
      ),
      el('div', { class: 'set-actions' }, add),
    ),
    list,
    often,
  );

  async function adding() {
    add.disabled = true;
    add.setAttribute('aria-busy', 'true');
    const r = await makePasskey((path, body) => call(path, 'POST', body));
    add.disabled = false;
    add.removeAttribute('aria-busy');
    if (r.error) say(r.error, { bad: true });
    else {
      draw(r.passkeys);
      say('Added. Hetu asks for it before risky steps.');
      dispatchEvent(new CustomEvent('hetu-passkey-added')); // back.js may have a place to go back to
    }
    add.focus();
  }
  function row(k, last) {
    const {
        node: facts,
        say: tell,
        back,
      } = line(el('small', {}, `Added ${day(k.at)}${k.usedAt ? ` · last used ${day(k.usedAt)}` : ''}`)),
      actions = el('div', { class: 'set-actions' });
    const usual = () => {
      actions.classList.remove('asking');
      fill(actions, iconButton('trash', `Remove ${k.name}`, ask));
    };
    function ask() {
      tell(last ? 'Remove your only passkey? A Google sign-in is enough then.' : 'Remove this passkey?', {
        stay: true,
      });
      actions.classList.add('asking');
      const keep = words('Keep', () => {
        back();
        usual();
        actions.firstChild.focus();
      });
      const gone = words(
        'Remove',
        async () => {
          gone.disabled = keep.disabled = true;
          gone.setAttribute('aria-busy', 'true');
          const r = await call(`/${k.id}`, 'DELETE');
          if (!r.ok) {
            usual();
            tell(r.error || 'That didn’t work. Try again.', { bad: true });
            actions.firstChild.focus();
            return;
          }
          draw(r.passkeys);
          if (!r.passkeys.length) drawOften(0);
          say('Removed. Delete it in your password app too.');
          add.focus();
        },
        { class: 'plain danger' },
      );
      fill(actions, gone, keep);
      keep.focus();
    }
    usual();
    return el('div', { class: 'set-row', role: 'listitem' }, el('span', { class: 'set-what' }, k.name, facts), actions);
  }
  function draw(all) {
    about.textContent = all.length
      ? 'Asked for before risky steps'
      : 'Until you add one, a Google sign-in is asked for before risky steps';
    fill(
      list,
      all.map((k) => row(k, all.length === 1)),
    );
  }
  /** How long one check counts (WAITS in src/people/check.js). */
  function drawOften(now) {
    fill(
      often,
      choiceRow({
        id: 'set-check-wait',
        name: 'Ask again',
        about:
          'How often Hetu checks that it’s you. With 5 or 10 minutes, one check counts for most risky steps in the same browser until then, so whoever is at it can take them too. The top bar shows it, and a press there ends it. These always ask: adding or removing a passkey, connecting an AI, a computer or a program, trusting an agent, letting someone in, letting a computer use your Google key, connecting an app for agents, opening a private card, publishing a page, spending more, and choosing a longer time here.',
        all: { 0: 'Every time', 5: '5 min', 10: '10 min' },
        now: String(now),
        set: async (v) => {
          const r = await call('/wait', 'PUT', { minutes: Number(v) });
          return r.ok || r.error || false;
        },
      }),
    );
  }
  /** Shown: look again. */
  async function load() {
    const r = await call();
    if (!r.ok) return say(r.error || 'Your passkeys can’t be read just now.', { bad: true });
    draw(r.passkeys);
    drawOften(r.wait || 0);
  }
  return { view, load };
}
