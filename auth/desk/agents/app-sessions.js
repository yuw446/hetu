// Under an agent in the list of connected AIs (ais.js): each connected app it may change things in for now, how many changes it made, what they were, and End. And
// YOLO mode's mark in the top bar. The sessions are the server's (src/agents/app-sessions.js); the words of the changes are only fetched when they're opened.
import { api } from '../shared/api.js';
import { icon } from '../shared/icons.js';

const WAS = {
  running: 'Under way',
  failed: 'Failed',
  unknown: 'The answer was lost, so it may have happened',
};
const BY = {
  once: 'you allowed it',
  session: 'in the session',
  skip: 'without asking',
  yolo: 'YOLO mode',
};

/** h: { el, fill }. send(path, method, body): sends a change and shows what the server then says, answering an error or ''. clock(at): a time in words. */
export function makeAppSessions({ el, fill }, { conn, send, clock }) {
  const lines = el('div', {}),
    list = el('div', { class: 'app-changes', hidden: true }),
    root = el('div', { class: 'ai-lets app-sessions', hidden: true }, lines, list),
    bad = el('small', { class: 'bad', role: 'status' });
  let was = '',
    n = 0;
  async function load() {
    const r = await api(`/desk/api/linked/changes?conn=${conn}`).catch(() => null),
      x = await r?.json().catch(() => null);
    if (list.hidden) return;
    if (!r?.ok || !x?.changes) return fill(list, el('p', { class: 'bad' }, x?.error || 'They can’t be read just now.'));
    fill(
      list,
      x.changes.length
        ? el('ul', { tabindex: '0', 'aria-label': 'Changes in the last day' }, x.changes.map(change))
        : el('p', { class: 'ai-would' }, 'Nothing was changed in the last day.'),
    );
  }
  /** One change: what it was, and folded under it its words, which are an agent's or an app's and only ever put in as text. */
  const change = (c) =>
    el(
      'li',
      {},
      el(
        'details',
        {},
        el(
          'summary',
          {},
          el('b', {}, `${c.app}: ${c.tool}`),
          el(
            'small',
            { class: ['failed', 'unknown'].includes(c.state) ? 'bad' : null },
            [clock(c.at), WAS[c.state], BY[c.by]].filter(Boolean).join(' · '),
          ),
        ),
        el(
          'dl',
          { class: 'ai-sends' },
          [...(c.was ? [['Before', c.was]] : []), ...c.input].map(([k, v]) =>
            el('div', {}, el('dt', {}, k), el('dd', {}, v || '(empty)')),
          ),
        ),
      ),
    );
  const see = el('button', { type: 'button', 'aria-expanded': 'false' }, 'See changes');
  see.onclick = () => {
    list.hidden = !list.hidden;
    see.setAttribute('aria-expanded', String(!list.hidden));
    see.textContent = list.hidden ? 'See changes' : 'Hide changes';
    if (list.hidden) fill(list);
    else load();
  };
  const session = (s) =>
    el(
      'div',
      { class: 'app-session' },
      el(
        'p',
        {},
        s.tool ? `May use ${s.tool} in ` : 'May change things in ',
        el('b', {}, s.name),
        ` until ${clock(s.until)}, in all its chats. ${s.n ? `${s.n} ${s.n === 1 ? 'change' : 'changes'} so far.` : ''}`,
      ),
      el(
        'button',
        {
          type: 'button',
          'aria-label': `End this in ${s.name}`,
          onclick: async (e) => {
            e.currentTarget.disabled = true;
            bad.textContent = await send('/desk/api/linked/end', 'POST', { conn, app: s.app, tool: s.tool });
          },
        },
        icon('stop'),
        'End',
      ),
    );
  /** An app that's set so in Settings, where it's switched off too. */
  const ahead = (s) =>
    el('div', { class: 'app-session' }, el('p', {}, 'Goes ahead in ', el('b', {}, s.name), ' without asking you.'));
  return {
    root,
    /** x: what the server said last. */
    refresh(x) {
      const mine = x.lost ? [] : (x.appSessions || []).filter((s) => s.conn === conn),
        skips = x.lost ? [] : (x.appSkips || []).filter((s) => s.conns.includes(conn)),
        yolo = !x.lost && x.yolo > 0,
        is = JSON.stringify([mine, skips, yolo]);
      if (is === was) return;
      was = is;
      root.hidden = !mine.length && !skips.length && !yolo && list.hidden;
      fill(lines, skips.map(ahead), mine.map(session), bad, el('div', { class: 'ai-bar' }, see));
      const now = mine.reduce((sum, s) => sum + s.n, 0);
      if (!list.hidden && now !== n) load();
      n = now;
    },
  };
}

/** YOLO mode's mark in the top bar: there on every board for as long as it's on, and a press switches it off. failed(text): what went wrong. */
export function makeYolo({ el, fill }, { place, clock, failed }) {
  const b = el('button', {
    class: 'halt-pill yolo-pill',
    'data-own-look': '',
    type: 'button',
    onclick: async () => {
      b.disabled = true;
      const r = await api('/desk/api/linked/yolo', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ on: false }),
      }).catch(() => null);
      b.disabled = false;
      if (r?.ok) show(0);
      else failed('YOLO mode is still on. Try again.');
    },
  });
  let was = 0;
  function show(until) {
    if (until === was) return;
    was = until;
    if (!until) return b.remove();
    const words = `YOLO mode until ${clock(until)}`;
    b.title = 'Agents change things in your connected apps without asking. Press to switch it off';
    b.setAttribute('aria-label', `${words}. Switch it off`);
    fill(b, icon('bolt'), el('span', {}, words));
    if (!b.isConnected) place(b);
  }
  return { show };
}
