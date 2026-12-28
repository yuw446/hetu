// API keys, on Google's page: where Google is asked from. Hetu's server asks it as any other service, unless one of the person's own
// computers may do it for their cards (src/cards/google.js). Each computer needs a yes with Touch ID, after its code was compared with the one in the
// Hetu app there: the code stands for the lock that their key goes along in, so the same one at both ends means that no one stands between.
import { api } from '../shared/api.js';

const call = async (path, method = 'GET', body) => {
  try {
    const r = await api(`/desk/api/computers${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    return { ok: r.ok, ...(await r.json().catch(() => ({}))) };
  } catch {
    return { ok: false, error: 'You seem to be offline.' };
  }
};
const FAILED = 'That didn’t work. Try again.';

/** What stands under a computer's name. */
export const saying = (c, from) =>
  !c.agreed
    ? c.changed
      ? 'It has a new code, so it needs your yes again.'
      : 'It needs your yes.'
    : !c.on
      ? 'Not connected'
      : from === 'computers'
        ? 'Asks Google for your cards'
        : 'May ask Google';

/** The part of the page. gone(): whether the page shows something else by now. */
export function googleWay({ el, fill, info, words, knob, hear, gone }) {
  const list = el('ul'),
    said = el('p', { class: 'quiet win-note', role: 'status' }),
    problem = el('small', { class: 'bad', hidden: true }),
    top = el('div', { class: 'set-row' });
  const tell = (text, bad = false) => {
    said.textContent = text;
    said.className = `${bad ? 'bad' : 'quiet'} win-note`;
  };
  const press = (text, busy, go, attrs) => {
    const b = words(
      text,
      async () => {
        b.disabled = true;
        b.setAttribute('aria-busy', 'true');
        if (busy) tell(busy);
        await go();
        b.disabled = false;
        b.removeAttribute('aria-busy');
      },
      attrs,
    );
    return b;
  };

  function row(c, from) {
    const act = c.agreed
      ? press(
          'Stop',
          '',
          async () => {
            const r = await call(`/${c.id}/google`, 'DELETE');
            await refresh(r.ok ? `${c.name} can’t ask Google any more.` : r.error || FAILED, !r.ok);
          },
          { 'aria-label': `Stop ${c.name} asking Google` },
        )
      : press(
          'Allow',
          '',
          async () => {
            const r = await call(`/${c.id}/google`, 'PUT', { code: c.code });
            await refresh(r.ok ? `${c.name} asks Google for your cards from now on.` : r.error || FAILED, !r.ok);
          },
          { 'aria-label': `Allow ${c.name} to ask Google`, disabled: !c.on || null },
        );
    return el(
      'li',
      {},
      el('span', { class: 'key-user' }, el('span', {}, c.name), el('small', {}, saying(c, from))),
      c.agreed ? null : el('code', { class: 'key-code', 'aria-label': `Its code: ${c.code}` }, c.code),
      act,
    );
  }
  async function refresh(text = '', bad = false) {
    const r = await call('/google');
    if (gone()) return;
    if (!r.ok) return tell(r.error || 'Your computers can’t be read just now.', true);
    const { from, computers } = r,
      any = computers.some((c) => c.agreed);
    fill(
      top,
      el(
        'span',
        { class: 'set-what' },
        el(
          'span',
          { class: 'set-name' },
          el('label', { for: 'google-way' }, 'Ask Google from my computers'),
          info(
            'google-way-tip',
            'About asking Google from your computers',
            'Google goes by where a request comes from, and may refuse Hetu’s server. When this is on, a computer of yours asks Google for your cards instead. Your key goes along for each request, locked so that only that computer can open it. With none of them on, a card says so and nothing is asked.',
          ),
        ),
        problem,
      ),
      any || from === 'computers'
        ? knob({
            id: 'google-way',
            on: from === 'computers',
            failed: (t) => {
              problem.textContent = t;
              problem.hidden = !t;
            },
            set: async (on) => {
              const x = await call('/google', 'PUT', { from: on ? 'computers' : 'server' });
              if (x.ok) setTimeout(() => refresh(), 0);
              return x.ok;
            },
          })
        : null,
    );
    fill(
      list,
      computers.map((c) => row(c, from)),
    );
    list.hidden = !computers.length;
    if (text) {
      tell(text, bad);
      if (bad) hear(text);
    } else
      tell(
        !computers.length
          ? 'In the Hetu app on your Mac, switch on Google. It shows up here then.'
          : computers.some((c) => !c.agreed)
            ? 'Press Allow only if the Hetu app on that computer shows the same code.'
            : '',
      );
  }
  const check = press(
    'Check Hetu’s server',
    'Asking Google…',
    async () => {
      const r = await call('/google/check', 'POST');
      if (!gone())
        tell(
          !r.ok
            ? r.error || FAILED
            : r.answers
              ? 'Google gave Hetu’s server its list of models. A picture may still be refused, so try one with this off.'
              : r.place
                ? 'Google still refuses Hetu’s server for where it is.'
                : 'Google didn’t take this key.',
          !r.ok,
        );
    },
    { title: 'Asks Google for its list of models, which is free' },
  );
  refresh();
  return el(
    'div',
    { class: 'key-users key-way' },
    el('h4', {}, 'Where it’s asked from'),
    top,
    list,
    said,
    el('div', { class: 'set-actions' }, check),
  );
}
