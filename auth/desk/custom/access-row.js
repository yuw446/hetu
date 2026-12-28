// One row in Access (access.js): a sign, what it is, what it means, what its maker says it's for, and the buttons.
import { makerSays, whyClass } from './why.js';

const clock = (ms) =>
  new Date(ms).toLocaleString(
    [],
    new Date(ms).toDateString() === new Date().toDateString()
      ? { hour: 'numeric', minute: '2-digit' }
      : { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' },
  );

/** out: something can leave by it. why: the maker's words (why.js), or null. at: when they said yes. */
export const makeRow =
  ({ el, icon }) =>
  ({ icon: i, out, name, says, why = null, at: when }, ...acts) =>
    el(
      'div',
      { class: out ? 'a-row out' : 'a-row' },
      el('span', { class: 'a-sign' }, icon(i)),
      el(
        'div',
        {},
        el('b', {}, name),
        why === null ? null : el('small', { class: whyClass(why) }, makerSays(why)),
        says ? el('small', {}, says) : null,
        when ? el('small', {}, `You said yes ${clock(when)}.`) : null,
      ),
      acts.some(Boolean) ? el('div', { class: 'a-acts' }, acts) : null,
    );
