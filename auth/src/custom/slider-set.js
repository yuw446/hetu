// A Slider's label, unit, step, stand and look, as an agent gives and gets them: by the same names as its ends, though the board keeps them together (dial,
// desk/cards/dial-rules.js). On a slider that's there already an agent changes only these: they change nothing that goes on along its cords.
import { DIAL_LOOKS, DIAL_MOST, dialOf, resized, withoutTheirs, writtenIn } from '../../desk/cards/dial-rules.js';
import { limitsOf } from '../../desk/cards/number-rules.js';

const text = (k) => ({
  ok: (v) => typeof v === 'string' && (v === '' || dialOf({ app: 'slider', dial: { [k]: v } })?.[k] === v),
  is: `one line of at most ${DIAL_MOST[k]} characters, or empty for none`,
});
/** What each can be, as in kinds.js. */
export const DIAL_SETS = {
  label: text('label'),
  unit: text('unit'),
  step: {
    ok: (v) => v === 0 || dialOf({ app: 'slider', dial: { step: v } })?.step === v,
    is: 'how far it goes at a time, a number above 0, or 0 to let Hetu choose',
  },
  upright: { ok: (v) => typeof v === 'boolean', is: 'true or false' },
  look: { ok: (v) => Object.hasOwn(DIAL_LOOKS, v), is: `one of: ${Object.keys(DIAL_LOOKS).join(', ')}` },
};
const NAMES = Object.keys(DIAL_SETS);

/** A slider's settings put into the fields the board has: { low, high, value, dial }. p: the slider as it is, for those that aren't given. */
export function dialled(settings, p = {}) {
  const rest = Object.fromEntries(Object.entries(settings).filter(([k]) => !NAMES.includes(k))),
    given = Object.fromEntries(Object.entries(settings).filter(([k]) => NAMES.includes(k)));
  if (!Object.keys(given).length) return rest;
  const dial = writtenIn({ ...p, app: 'slider' }, { ...p.dial, ...given });
  return { ...rest, ...(dial ? { dial } : {}) };
}
/** Why this step can't be, or ''. */
export const stepWrong = (p) => {
  const { low, high } = limitsOf({ app: 'slider', ...p });
  return p.step > high - low ? 'step is longer than the way from low to high.' : '';
};

/** board_set_card with settings on a slider. No: the error whose words the AI gets. */
export function makeSliderSet({ desk, No }) {
  return function setSlider(e, b, p, a) {
    const locked = desk.locks.agent(e, p.id);
    if (locked) throw new No(locked.error);
    const extra = Object.keys(a).find((k) => !['board', 'card', 'settings', 'author', 'conn', 'agent'].includes(k));
    if (extra) throw new No(`${extra} isn’t for a slider. It takes settings: ${NAMES.join(', ')}.`);
    const s = a.settings;
    if (!s || typeof s !== 'object' || Array.isArray(s) || !Object.keys(s).length)
      throw new No(`settings is an object with one or more of: ${NAMES.join(', ')}.`);
    for (const [k, v] of Object.entries(s)) {
      if (['low', 'high', 'value'].includes(k))
        throw new No(`Only Fran changes ${k} on a slider that’s there: it changes what goes to other cards.`);
      if (!Object.hasOwn(DIAL_SETS, k))
        throw new No(`A slider has no setting ${k.slice(0, 40)}. It has: ${NAMES.join(', ')}.`);
      if (!DIAL_SETS[k].ok(v)) throw new No(`${k} is ${DIAL_SETS[k].is}.`);
    }
    const wrong = stepWrong({ ...p, step: s.step });
    if (wrong) throw new No(wrong);
    const { dial } = dialled(s, p);
    const r = desk.change(e, b.id, (layout) => {
      const now = layout.panes.find((x) => x.id === p.id);
      Object.assign(now, resized(now, now.dial, dial));
      if (dial) now.dial = dial;
      else delete now.dial;
    });
    if (r.status !== 200) throw new No(r.error || 'The board changed just now. Try again.', r.full, r.want);
    return { board: { id: b.id, name: b.name }, card: p.id, settings: withoutTheirs({ ...p, dial }).dial || {} };
  };
}
