// The changes a routine suggests to the boards' tabs, to tick and look through before anything changes (src/agents/routine-tabs.js). Boards stand under the group
// they would go into, with their new icon and name, and what they were beside it. It draws a list and says what's ticked. Whoever shows it has the buttons:
// the window of all that waits (routine-waits.js), and the Routines window for one that had its answer.
import { colourCss } from '../cards/dress.js';
import { api } from '../shared/api.js';

const AT = '/desk/api/routines';
/** One list from the server, or null when it's gone: { id, stamp, at, name, rows, fresh, gone, shut }. */
export const setOf = async (id) => {
  const r = await api(`${AT}/${id}`);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
};
/** A press: { do, … }. Answers what the server said, with ok. */
export async function press(body) {
  try {
    const r = await api(AT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { ok: r.ok, ...(await r.json().catch(() => ({}))) };
  } catch {
    return { ok: false, error: 'You seem to be offline. Try again when you’re back.' };
  }
}
export const things = (n) => `${n} ${n === 1 ? 'change' : 'changes'}`;

/**
 * Draw a list. changed(ids): what's ticked now, also told once at the start. held: nothing can be ticked, as while it's being applied or after.
 * Answers { root, ticked(), hold(on) }.
 */
export function drawSet({ el, icon }, set, { changed = () => {}, held = false } = {}) {
  const off = new Set(set.rows.filter((r) => r.shown).map((r) => r.id)), // others see that name, so it takes a tick of its own
    ticked = () => set.rows.map((r) => r.id).filter((id) => !off.has(id));
  const mark = (name, colour, cls = 'routine-mark') => {
    const node = el('span', { class: cls }, icon(name));
    if (colour) node.style.color = colourCss(colour);
    return node;
  };
  const faceOf = (r, was = false) =>
    r.is === 'group'
      ? mark('folder', was ? r.colour_was : r.colour)
      : mark(
          (was && 'icon_was' in r ? r.icon_was : r.icon) || 'board',
          was && 'colour_was' in r ? r.colour_was : r.colour,
        );
  /** What it was: its look when that changes, its name when that does, and the group it comes from. */
  function was(r) {
    const looked = 'icon_was' in r || 'colour_was' in r,
      out = [];
    if (looked || 'called' in r)
      out.push(el('span', { class: 'routine-was' }, 'was ', looked ? faceOf(r, true) : null, r.called ?? null));
    if (r.from) out.push(el('span', {}, `from ${r.from}`));
    if (r.shown) out.push(el('span', { class: 'routine-seen' }, 'Others see this name'));
    return out.length ? el('small', {}, out) : null;
  }
  const row = (r) => {
    const box = el('input', {
      type: 'checkbox',
      checked: !off.has(r.id),
      disabled: held,
      onchange: () => {
        if (box.checked) off.delete(r.id);
        else off.add(r.id);
        changed(ticked());
      },
    });
    return el(
      'li',
      {},
      el(
        'label',
        {},
        set.shut ? null : box,
        faceOf(r),
        el('span', { class: 'routine-names' }, el('b', {}, r.name), was(r)),
      ),
    );
  };
  const parts = new Map(); // where they go → the rows
  for (const r of set.rows) {
    const key = r.into === undefined ? ' stay' : r.into?.id || ' out';
    if (!parts.has(key)) parts.set(key, []);
    parts.get(key).push(r);
  }
  const heading = (key, r) => {
    if (key === ' stay') return [mark('board'), el('span', {}, 'Stay where they are')];
    if (key === ' out') return [mark('board'), el('span', {}, 'Out of their group')];
    const fresh = set.fresh.find((g) => g.id === key);
    return [
      mark('folder', r.into.colour),
      el('span', {}, el('i', {}, 'Into '), r.into.name),
      fresh ? el('small', {}, fresh.in ? `New group in ${fresh.in}` : 'New group') : null,
    ];
  };
  const order = [...parts.keys()].sort((a, b) => a.startsWith(' ') - b.startsWith(' ')),
    root = el(
      'div',
      { class: `routine-set${set.shut ? ' shut' : ''}` },
      order.map((key) =>
        el('section', {}, el('h4', {}, heading(key, parts.get(key)[0])), el('ul', {}, parts.get(key).map(row))),
      ),
      set.gone.length && !set.shut
        ? el(
            'p',
            { class: 'routine-gone' },
            `With all of it applied, ${set.gone.join(' and ')} ${set.gone.length === 1 ? 'is' : 'are'} empty and ${set.gone.length === 1 ? 'goes' : 'go'} away.`,
          )
        : null,
    );
  changed(ticked());
  return {
    root,
    ticked,
    hold(on) {
      for (const x of root.querySelectorAll('input')) x.disabled = on;
    },
  };
}
