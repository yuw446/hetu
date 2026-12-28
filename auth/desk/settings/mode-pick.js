// Where a mode is turned on, in the Hetu menu, and where what it sets is changed, in Settings. What modes are is in modes.js.
import { MODES, SWITCHES, modes } from './modes.js';
import { apart } from '../custom/apart.js';

/** The four of them in the Hetu menu. pick(mode): turn it on. more(): change what they set. */
export function modePick({ el, icon }, { pick, more }) {
  return el(
    'div',
    { class: 'mode-pick', role: 'group', 'aria-label': 'Mode, for this browser' },
    Object.entries(MODES).map(([id, m]) =>
      el(
        'button',
        {
          type: 'button',
          role: 'menuitemradio',
          'aria-checked': String(modes.now() === id),
          'data-mode': id,
          title: m.says,
          onclick: (e) => e.isTrusted && pick(id), // only a real press
        },
        icon(m.icon),
        el('span', {}, m.name),
      ),
    ),
    el(
      'button',
      { type: 'button', role: 'menuitem', class: 'mode-more', 'aria-haspopup': 'dialog', onclick: more },
      icon('tune'),
      el('span', {}, 'What each mode sets…'),
    ),
  );
}

/** On the page of settings that a mode may hold: which mode does, or null. */
export const heldLine = ({ el }) =>
  modes.now() === 'everyday'
    ? null
    : el(
        'p',
        { class: 'set-about' },
        `${MODES[modes.now()].name} is on. If you change something here that it sets, the change is kept for that mode only.`,
      );

/** The page in Settings. change(fn): does fn, and what has to follow from it (choices.js). */
export function modesPage({ el, fill, settingRow, choiceRow }, change) {
  const page = el('div', { class: 'set-page' }),
    rows = el('div', { class: 'mode-rows' }),
    names = Object.fromEntries(
      Object.entries(MODES)
        .filter(([id]) => id !== 'everyday')
        .map(([id, m]) => [id, m.name]),
    );
  let mode = modes.now() === 'everyday' ? 'building' : modes.now();
  const usual = el(
    'button',
    {
      type: 'button',
      class: 'plain',
      onclick: async () => {
        await change(() => modes.usual(mode));
        draw();
      },
    },
    'Back to how it came',
  );
  const save = (k, v) =>
    change(() => modes.change(k, v, mode)).then((ok) => {
      usual.disabled = !modes.changed(mode);
      return ok;
    });
  function draw() {
    const sets = modes.setsOf(mode);
    usual.disabled = !modes.changed(mode);
    fill(
      rows,
      Object.entries(SWITCHES).map(([k, s]) =>
        k === 'apart' && apart.why()
          ? settingRow({ id: `mode-${k}`, name: s.name, about: s.about, on: false, no: apart.why() })
          : s.own
            ? choiceRow({
                id: `mode-${k}`,
                name: s.name,
                about: s.about,
                all: s.less ? { off: 'Off', own: 'As I set it' } : { on: 'On', off: 'Off', own: 'As I set it' },
                now: k in sets ? (sets[k] ? 'on' : 'off') : 'own',
                set: (v) => save(k, v === 'own' ? null : v === 'on'),
              })
            : settingRow({ id: `mode-${k}`, name: s.name, about: s.about, on: !!sets[k], set: (v) => save(k, v) }),
      ),
    );
  }
  fill(
    page,
    el(
      'p',
      { class: 'set-about' },
      'A mode lays these over your settings, in this browser only. Turn one on in the Hetu menu. Everyday leaves everything as you set it.',
    ),
    choiceRow({
      id: 'mode-which',
      name: 'What it sets',
      about: 'Which mode the switches below are for. This doesn’t turn it on.',
      all: names,
      now: mode,
      set: (v) => {
        mode = v;
        draw();
        return true;
      },
    }),
    rows,
    el('div', { class: 'set-row' }, el('span', { class: 'set-what' }), usual),
  );
  draw();
  return page;
}
