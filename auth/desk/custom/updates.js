// What "Update all" shows in the window of all that waits (updating.js, agents/all-waits.js): each card or stack with an update, a tick for each, and one press that takes the ticked ones, one after the other.
//
// What it takes is what the list showed: a version or a reach that's another by then is refused by the server, and stays on the list with what it said.
import { listed } from '../agents/read-for.js';
import { linking } from '../boards/linking.js';
import { icon } from '../shared/icons.js';
import { toastList } from '../shared/toast.js';
import { makeGoes } from './goes-use.js';
import { goesSay } from './goes-with.js';
import { backTo } from './newer.js';
import { counted, makeTicks, plainOf, sizeOf, some } from './update-rules.js';

const LASTS = 20_000; // ms the notice with Undo stays, as the one of versions that go in at once

/** The notice after it, with one Undo for all the cards. done: [{ id, version, name }], or { goes, parts, name } for cards that were used as one. */
function tell(desk, done, stacks) {
  const all = [...done, ...Array.from({ length: stacks }, () => ({ stack: true }))];
  const cards = (list) => list.reduce((n, x) => n + sizeOf(x), 0);
  let box = null;
  const show = (text, more, bad, act) => {
    box = toastList(desk, {
      over: box,
      lasts: LASTS,
      rows: [{ icon: 'loop', colour: 'inherit', text, more, bad, act }],
    });
  };
  const undo = async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    b.setAttribute('aria-busy', 'true');
    const wrong = [];
    let n = 0;
    for (const x of [...done].reverse()) {
      const r = x.goes ? await makeGoes(desk, desk).back(x.goes) : await backTo(x.id, x.version - 1, x.version);
      if (r.error) wrong.push(`${x.name}: ${r.error}`);
      else n += sizeOf(x);
    }
    show(n ? `${some(n, 'card')} back as before` : 'Nothing was undone', '', wrong.slice(0, 2).join(' '), null);
  };
  show(
    `${counted(all)} updated`,
    stacks && done.length ? `Undo leaves the ${stacks === 1 ? 'stack' : 'stacks'} updated` : '',
    '',
    done.length
      ? { label: 'Undo', icon: 'undo', about: `Undo the update of ${some(cards(done), 'card')}`, go: undo }
      : null,
  );
}

/** desk: as updating.js has it. row.list: updatesOf(). frame: the window's (agents/all-waits.js), which keeps what they ticked or unticked themselves, by key. */
export function updatesPart(desk, row, frame) {
  const { el, fill, iconButton } = desk,
    ticked = frame.kept,
    failed = new Map(); // what the server said against one, by key
  let rows = row.list,
    says = '',
    busy = false;
  const { on, tick } = makeTicks(ticked),
    nameOf = (r) => listed((r.parts || [r]).map((p) => desk.titleOf(p.pane)));
  const node = el('div', { class: 'updates-list' }),
    all = el('input', {
      type: 'checkbox',
      onchange: () => {
        for (const r of all.checked ? plainOf(rows) : rows) tick(r, all.checked);
        draw();
      },
    }),
    allSays = el('span', {}),
    left = el('label', { class: 'updates-all' }, all, allSays);
  function rowOf(r) {
    const words = [
        r.board.id === desk.S.current ? '' : `On “${r.board.name}”`,
        r.more ? `${some(r.more + 1, 'card')} use it` : '',
        r.parts ? 'Go together' : '',
        ...(r.parts
          ? r.parts.filter((p) => p.says.length).map((p) => `“${desk.titleOf(p.pane)}”: ${p.says.join(' ')}`)
          : r.says),
        ...((!r.parts && goesSay(r.x?.goes)?.says) || []),
      ].filter(Boolean),
      no = failed.get(r.key);
    const inside = [
      el('span', { class: 'updates-badge', style: { color: desk.accentOf(r.pane) } }, icon(desk.iconOf(r.pane))),
      el(
        'span',
        { class: 'updates-what' },
        el('b', {}, nameOf(r)),
        words.length ? el('small', {}, words.join(' · ')) : null,
        r.mind || r.alone ? el('small', { class: 'updates-mind' }, [r.mind, r.alone].filter(Boolean).join(' ')) : null,
        no ? el('small', { class: 'bad', role: 'alert' }, no) : null,
      ),
    ];
    return el(
      'li',
      { 'data-key': r.key },
      r.alone
        ? el('div', { class: 'updates-row' }, el('span', { class: 'updates-none' }), inside)
        : el(
            'label',
            { class: 'updates-row' },
            el('input', {
              type: 'checkbox',
              checked: on(r),
              disabled: busy,
              onchange: (e) => {
                tick(r, e.currentTarget.checked);
                foot();
                frame.changed();
              },
            }),
            inside,
          ),
      iconButton('eye', `Go to “${nameOf(r)}”`, () => {
        frame.close();
        desk.goPinned(r.pane.id);
      }),
    );
  }
  function foot() {
    const plain = plainOf(rows),
      n = rows.filter(on);
    all.checked = plain.length > 0 && plain.every(on);
    all.indeterminate = n.length > 0 && !all.checked;
    all.disabled = busy || !plain.length;
    allSays.textContent = plain.length === rows.length ? 'All' : 'All ready';
  }
  function draw() {
    const held = node.contains(document.activeElement) && document.activeElement.closest('li')?.dataset.key;
    fill(node, el('ul', {}, rows.map(rowOf)));
    if (held)
      [...node.querySelectorAll('li')]
        .find((li) => li.dataset.key === held)
        ?.querySelector('input, button')
        ?.focus({ preventScroll: true });
    foot();
    frame.changed();
  }
  /** Take one: { ok, error, version }. */
  const one = (made, r) =>
    r.parts
      ? makeGoes(desk, desk).take(r.x.goes)
      : r.stack
        ? linking.update(r.stack).then((x) => ({ ok: x.ok, error: x.error }))
        : made.answerTo(r.x, 'POST');
  async function take() {
    // Those used as one come last, and their Undo first: it needs the board as they left it (src/agents/board-done.js).
    const chosen = rows.filter(on).sort((a, b) => !!a.parts - !!b.parts),
      updated = [];
    let stacks = 0;
    if (busy || !chosen.length) return '';
    busy = true;
    failed.clear();
    draw();
    try {
      const made = await desk.made.come();
      for (const [i, r] of chosen.entries()) {
        says = `${i + 1} of ${chosen.length}`;
        frame.changed();
        const a = await one(made, r).catch(() => ({}));
        if (!a.ok) {
          failed.set(r.key, `Not updated. ${a.error || 'Try again in a moment.'}`);
          continue;
        }
        if (r.stack) stacks++;
        else if (r.parts) updated.push({ goes: r.x.goes, parts: r.parts, name: nameOf(r) });
        else updated.push({ id: r.x.id, version: a.version, name: nameOf(r) });
        if (r.x) desk.taken(r.key);
        rows = rows.filter((x) => x !== r);
      }
    } finally {
      busy = false;
      says = '';
      draw();
      if (updated.length || stacks) tell(desk, updated, stacks);
      desk.lookForChanges();
    }
    return '';
  }
  const seen = (list) => JSON.stringify(list.map((r) => [r.key, r.alone, r.mind, r.says, r.ticked, r.x?.goes?.with]));
  draw();
  return {
    node,
    head: () => ({ title: `${counted(rows)} to update`, when: '' }),
    foot: () => {
      const n = rows.filter(on);
      return {
        left,
        says,
        yes: { label: n.length ? `Update ${counted(n)}` : 'Update', off: !n.length, go: take },
      };
    },
    /** Something changed meanwhile: a row that's still the same keeps its tick. */
    fresh(now) {
      if (busy) return false;
      const same = seen(now.list) === seen(rows);
      rows = now.list; // with the newest stamps, also when it looks the same
      if (!same) draw();
      return !same;
    },
  };
}
