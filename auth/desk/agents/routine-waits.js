// The changes a routine suggests to the boards' tabs as they stand in the window of all that waits (all-waits.js): the list with its ticks (routine-set.js), and its answers.
import { toastList } from '../shared/toast.js';
import { drawSet, press, setOf, things } from './routine-set.js';

const LASTS = 20_000; // ms the notice with Undo stays, as after changes to a board

/** h: el, icon, iconButton, took(got): the tabs are what an answer says now. words(routine): show what it does and when. when(at). */
export async function routinePart(h, row, frame) {
  const { el } = h,
    set = await setOf(row.id);
  if (!set) return { node: el('p', { class: 'dim' }, 'This list doesn’t wait any more.'), ...EMPTY };
  let ids = [],
    part = null;
  const view = drawSet(h, set, {
    changed(now) {
      ids = now;
      if (part) frame.changed();
    },
  });
  /** Send an answer. Answers what went wrong, or ''. */
  async function answer(body, then = () => {}) {
    view.hold(true);
    const got = await press({ run: set.id, ...body });
    if (!got.ok) {
      view.hold(false);
      return got.error || 'That didn’t work. Try again.';
    }
    h.took(got, set.id);
    then(got);
    return '';
  }
  part = {
    node: view.root,
    fresh: () => false, // a list stays as it was suggested; what changed since is named after Apply
    head: () => ({ title: `“${set.name}” suggested ${things(set.rows.length)} to your tabs`, when: h.when(set.at) }),
    foot: () => ({
      left: way,
      no: {
        label: 'Leave all',
        title: 'Your tabs stay as they are, and this goes off the list',
        go: () => answer({ do: 'leave', stamp: set.stamp }),
      },
      yes: {
        label: `Apply ${ids.length}`,
        off: !ids.length,
        go: () => answer({ do: 'apply', stamp: set.stamp, ticked: ids }, (got) => tell(h, set.id, got)),
      },
    }),
  };
  const way = el(
    'button',
    {
      type: 'button',
      class: 'plain',
      onclick: () => {
        frame.close();
        h.words(set.routine);
      },
    },
    'Words and time',
  );
  return part;
}
const EMPTY = { fresh: () => false, head: () => ({}), foot: () => ({}) };

const names = (all) => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`);
/** The notice after Apply, with Undo. */
function tell(h, run, { done, missed }) {
  let box = null;
  const show = (text, { more = '', bad = '', act = null }) => {
    box = toastList(h, {
      over: box,
      lasts: LASTS,
      rows: [{ icon: 'clock', colour: 'inherit', text, more, bad, act }],
    });
  };
  const undo = async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    b.setAttribute('aria-busy', 'true');
    const got = await press({ do: 'undo', run });
    if (!got.ok) return show('Nothing was undone', { bad: got.error || 'That didn’t work. Try again.' });
    h.took(got);
    show('Your tabs are as they were before', {
      more: got.stay.length ? `Except what you changed since: ${names(got.stay)}` : '',
    });
  };
  show(`${things(done)} applied`, {
    more: missed.length
      ? `Changed since, so left as ${missed.length === 1 ? 'it is' : 'they are'}: ${names(missed)}`
      : '',
    act: { label: 'Undo', icon: 'undo', about: 'Undo what changed in your tabs', go: undo },
  });
}
