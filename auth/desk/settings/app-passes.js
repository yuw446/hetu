// Settings: the programs that show this desk outside a browser, such as Hetu Room (src/people/rooms.js). Each has a pass, and can be removed here.
import { api } from '../shared/api.js';

const call = async (path = '', method = 'GET') => {
  try {
    const r = await api(`/desk/api/apps${path}`, { method });
    return { ok: r.ok, ...(await r.json().catch(() => ({}))) };
  } catch {
    return { ok: false, error: 'You seem to be offline.' };
  }
};
const when = (ms) =>
  new Date(ms).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** The part of the Computers page about them: { view, load() }. Nothing shows while there's none. */
export function appPassesPart({ el, fill, iconButton, info, words, line, hear }) {
  const list = el('div', { class: 'keys', role: 'list' }),
    view = el(
      'div',
      { hidden: true },
      el(
        'div',
        { class: 'set-row' },
        el(
          'span',
          { class: 'set-what' },
          el(
            'span',
            { class: 'set-name' },
            'Signed-in apps',
            info(
              'apps-tip',
              'About signed-in apps',
              'These can see and change all your boards, and run their cards. They can’t let anyone in, add keys or change sensitive cards. Each ends after 30 days, or after 14 without use.',
            ),
          ),
        ),
      ),
      list,
    );
  function row(a) {
    const name = `Hetu Room${a.system ? ` on ${a.system}` : ''}`,
      {
        node: facts,
        say,
        back,
      } = line(el('small', {}, `Signed in ${when(a.at)} from ${a.ip} · last used ${when(a.usedAt)}`)),
      actions = el('div', { class: 'set-actions' });
    const usual = () => {
      actions.classList.remove('asking');
      fill(actions, iconButton('trash', `Remove ${name}`, ask));
    };
    function ask() {
      say('Remove this app? It has to sign in again to open your desk.', { stay: true });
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
          const r = await call(`/${a.id}`, 'DELETE');
          if (!r.ok) {
            usual();
            say(r.error || 'That didn’t work. Try again.', { bad: true });
            actions.firstChild.focus();
            return;
          }
          const said = `Removed ${name}. It can’t open your desk any more.`;
          hear(said);
          draw(r.apps, said);
        },
        { class: 'plain danger' },
      );
      fill(actions, gone, keep);
      keep.focus();
    }
    usual();
    return el(
      'section',
      { class: 'key', role: 'listitem', 'aria-label': name },
      el('div', { class: 'set-row' }, el('div', { class: 'set-what' }, el('b', {}, name), facts), actions),
    );
  }
  function draw(apps, said = '') {
    view.hidden = !apps.length && !said;
    fill(list, said ? el('p', { class: 'quiet card-fade' }, said) : null, apps.map(row));
  }
  return {
    view,
    async load() {
      const r = await call();
      if (r.ok) draw(r.apps);
    },
  };
}
