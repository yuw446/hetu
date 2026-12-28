// "Agent instructions" in Settings: what a board's agent is told, in the very words, and the ways to all that agents go by. It changes nothing here:
// the words are cards on the board "How agents work" (agents/told.js, agents/steps.js), and how cards are made is in the docs (docs.js).
import { api } from '../shared/api.js';
import { WHY } from '../agents/told.js';
import { listOf } from '../agents/front-door.js';

const read = async (path) => {
  const r = await api(`/desk/api/steps${path}`).catch(() => null);
  return r?.ok ? r.json().catch(() => null) : null;
};

/** board: the part that has that board (steps.js), once it's here. flash(text): say it on the desk. docs(): open the docs. inWork: how many AIs are connected to Work, which doesn't show here. shut(): close this window. Answers the page, as Settings lists it. */
export function agentWords({ el, fill, info, words, shut, board, flash, docs, inWork = 0 }) {
  const leave = (go) => {
    shut();
    return go();
  };
  /** To the board, where a problem can only be said once the window is gone. */
  const lead = (go) =>
    leave(async () => {
      const no = await board
        .come()
        .then(go)
        .catch(() => 'That didn’t work. Try again in a moment.');
      if (no) flash(no);
    });
  const change = (card) => lead((b) => b.tell(card));
  const row = (name, about, label, go) =>
    el(
      'div',
      { class: 'set-row' },
      el('span', { class: 'set-what' }, el('span', { class: 'set-name' }, name), about),
      words(label, go),
    );
  const from = el('small', { class: 'set-about', role: 'status' }, 'Loading…'),
    given = el('small', { class: 'set-about' }, 'Loading…'),
    now = el('div', { class: 'told-now', tabindex: '0', role: 'group', 'aria-label': 'What a board’s agent is told' });
  const view = el(
    'div',
    { class: 'set-page' },
    row(
      [
        'A board’s agent',
        info(
          'set-told-tip',
          'About a board’s agent',
          'What it’s told. This goes along with each message you write in a board’s chat. Hetu’s own rules come before it. Words you wrote for only one board show in that board’s chat.',
        ),
      ],
      from,
      'Change',
      () => change(''),
    ),
    now,
    row(
      'Every AI you connect',
      el('small', { class: 'set-about' }, 'What they read as they connect, in your own words.'),
      'Change',
      () => lead((b) => b.tell('', 'door')),
    ),
    row('Steps for a work order', given, 'Open', () => lead((b) => b.open())),
    row(
      [el('span', { lang: 'zh' }, '洛书'), '\u00a0Docs'],
      el('small', { class: 'set-about' }, 'How agents make cards that fit in with Hetu.'),
      'Open',
      () => leave(docs),
    ),
    inWork
      ? row(
          'AIs connected to Work',
          el(
            'small',
            { class: 'set-about' },
            `${inWork === 1 ? '1 AI reaches' : `${inWork} AIs reach`} the boards in Work, and nothing here. End ${inWork === 1 ? 'it' : 'them all'} on your account page.`,
          ),
          'Your account',
          () => location.assign('/account'),
        )
      : null,
  );
  async function load() {
    const [told, way] = await Promise.all([read('?told='), read('')]);
    given.textContent = way
      ? way.on
        ? 'On. Agents get them with each work order.'
        : 'Off, so agents don’t get them.'
      : 'Couldn’t be read just now.';
    from.textContent = told ? WHY[told.why] || 'These are your own words.' : 'Couldn’t be read just now.';
    fill(now, told ? listOf(el, told.parts, change) : words('Try again', load));
  }
  return { name: 'Agent instructions', icon: 'scroll', rows: view, load };
}
