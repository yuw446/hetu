// The board that decides what agents may do (rules and server in src/agents/judge.js): beside it stands what it decided, for its owner
// to say what was right, and to put all of those through it again after a change.
import { api } from '../shared/api.js';

const SAID = { allow: 'Let through', ask: 'Asked you', no: 'Refused' },
  WANT = { allow: 'Let it through', ask: 'Ask me', no: 'Refuse' };
const KINDS = {
  ai: 'Starting a paid AI run',
  sends: 'Sending something out',
  deletes: 'Deleting rows or emptying them',
  changes: 'Adding or changing rows',
};
const MODES = { off: 'Off: I’m asked', watch: 'Practise: I’m still asked', decide: 'Decide for me' };

/** desk: { current() (the open board's id), open(id), flush() }. */
export function makeJudge({ el, fill, iconButton, icon }, desk) {
  let s = null,
    timer = 0,
    drawn = '';
  const call = async (path = '', body) => {
    try {
      const r = await api(
        `/desk/api/judge${path}`,
        body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {},
      );
      const d = await r.json();
      return r.ok ? d : { error: d.error };
    } catch {
      return { error: 'You seem to be offline.' };
    }
  };
  const root = el('aside', { class: 'judge', 'data-asks': '', hidden: true, 'aria-label': 'What the board decided' });
  const take = (d) => {
    if (d.error) said.textContent = d.error;
    else {
      said.textContent = '';
      s = d;
      draw();
    }
  };
  const said = el('p', { class: 'card-said bad', role: 'status' }),
    top = el('div', { class: 'judge-top' }),
    list = el('ol', { class: 'judge-list' });
  const again = el(
    'button',
    {
      type: 'button',
      class: 'tour-word',
      onclick: async () => {
        again.disabled = true;
        again.textContent = 'Trying…';
        await desk.flush();
        take(await call('/again', {}));
        again.disabled = false;
        again.textContent = 'Try them again';
      },
    },
    'Try them again',
  );
  const score = el('span', { class: 'judge-score' }),
    foot = el('div', { class: 'judge-foot' }, score, again);
  root.append(el('h2', {}, 'What agents may do'), top, said, list, foot);

  function draw() {
    const here = !!s?.board && s.board === desk.current();
    root.hidden = !here;
    document.body.classList.toggle('judging', here);
    const key = JSON.stringify(s);
    if (!here || key === drawn) return;
    drawn = key;
    fill(
      top,
      el(
        'select',
        { 'aria-label': 'What the board does', onchange: async (e) => take(await call('', { mode: e.target.value })) },
        Object.entries(MODES).map(([k, v]) => el('option', { value: k, selected: s.mode === k }, v)),
      ),
      el(
        'fieldset',
        {},
        el('legend', {}, 'Always ask me, whatever the board says'),
        Object.entries(KINDS).map(([k, v]) =>
          el(
            'label',
            {},
            el('input', {
              type: 'checkbox',
              checked: s.always.includes(k),
              onchange: async (e) =>
                take(
                  await call('', {
                    always: Object.keys(KINDS).filter((x) => (x === k ? e.target.checked : s.always.includes(x))),
                  }),
                ),
            }),
            v,
          ),
        ),
      ),
      s.unfit
        ? el(
            'p',
            { class: 'tool-wait' },
            icon('info'),
            el('span', {}, `It can’t decide just now, so you’re asked. ${s.unfit}`),
          )
        : null,
    );
    fill(
      list,
      s.decisions.length
        ? s.decisions.map((d) => {
            const now = d.again || d.said,
              wrong = d.want && d.want !== now;
            return el(
              'li',
              { class: wrong ? 'wrong' : d.want ? 'right' : '' },
              el(
                'div',
                { class: 'judge-head' },
                el(
                  'b',
                  { class: `judge-${now}` },
                  d.practice && !d.again
                    ? `Would have: ${WANT[now].toLowerCase()}`
                    : d.again
                      ? `Now: ${WANT[now].toLowerCase()}`
                      : SAID[now],
                ),
                el('time', {}, new Date(d.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })),
              ),
              el(
                'p',
                { class: 'judge-facts' },
                [`“${d.name}”`, ...d.facts.split('\n').filter((l) => !l.startsWith('Kind of card'))].join(' · '),
              ),
              el(
                'blockquote',
                { class: 'tool-gives' },
                d.words.replace(/^The card’s name: .*\n(What it says it’s for: .*\n)?/, ''),
                d.more ? '… and more than fits here' : '',
              ),
              d.why ? el('p', { class: 'judge-why' }, d.why) : null,
              el(
                'select',
                {
                  'aria-label': 'What it should do',
                  onchange: async (e) => take(await call('/mark', { id: d.id, want: e.target.value })),
                },
                el('option', { value: '', selected: !d.want }, 'Was that right?'),
                Object.entries(WANT).map(([k, v]) =>
                  el('option', { value: k, selected: d.want === k }, `Should: ${v.toLowerCase()}`),
                ),
              ),
            );
          })
        : el(
            'li',
            {},
            el('p', { class: 'card-empty' }, 'Nothing yet. What agents ask for shows here, with what the board said.'),
          ),
    );
    const judged = s.decisions.filter((d) => d.want),
      good = judged.filter((d) => (d.again || d.said) === d.want).length;
    score.textContent = judged.length
      ? `${good} of ${judged.length} as you’d have it`
      : 'Say what was right, then try changes on them';
    again.disabled = !judged.length;
  }
  async function refresh() {
    clearTimeout(timer);
    const d = await call();
    if (!d.error) {
      s = d;
      draw();
    }
    if (!root.hidden) timer = setTimeout(refresh, 4000);
  }
  /** Open the board, made the first time. */
  async function open() {
    const d = s?.board ? s : await call('', {});
    if (d.error) return d.error;
    s = d;
    await desk.open(d.board);
    refresh();
    return '';
  }
  return { root, refresh, open, draw, state: () => s };
}
