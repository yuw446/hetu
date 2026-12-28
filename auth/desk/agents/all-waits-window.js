// The window of all that waits for their yes (all-waits.js): the list at the left, and beside it the one that's chosen, drawn by its own source, over its buttons.
// On a phone the list fills the window, and one of them after a press, with an arrow back.
import { icon } from '../shared/icons.js';
import { late } from '../shared/late.js';
import { keepToast } from '../shared/toast.js';
import { openWindow } from '../settings/window.js';

/** The rows as they are now, each where it was: a source may say them in another order, and none moves while they read. New ones come last under their heading. */
export function inPlace(was, now) {
  const groups = [...new Set(now.map((r) => r.group))],
    stay = was.flatMap((r) => now.find((x) => x.key === r.key) ?? []);
  return groups.flatMap((g) =>
    [...stay, ...now.filter((r) => !was.some((x) => x.key === r.key))].filter((r) => r.group === g),
  );
}

/** desk: { el, fill, iconButton }. rows(): what waits. part(row, frame): draws one (source in all-waits.js). at: the key of the one to begin with. Answers { fresh }. */
export function openWaiting(desk, { name, rows, part: drawn, at, restore, closed }) {
  const { el, fill, iconButton } = desk;
  let list = rows(),
    current = null, // the row that's chosen
    part = null, // how its source draws it, once that's here
    since = 0, // when what they read became what it is: a press meant for what was there before doesn't count
    busy = false;
  const gone = () => {
    keepToast(dialog);
    closed();
  };
  const kept = {},
    w = openWindow({ el, iconButton, name: 'waiting', title: name, restore, closed: gone }),
    { dialog } = w;

  const title = el('b', {}),
    when = el('small', {}),
    body = el('div', { class: 'waits-one' }),
    bad = el('p', { class: 'bad', role: 'alert', hidden: true }),
    left = el('div', { class: 'waits-left' }),
    says = el('small', { role: 'status' }),
    button = (kind, which) =>
      el(
        'button',
        {
          type: 'button',
          class: kind,
          onclick: (e) => {
            let took = false;
            late(() => {
              took = true;
              press(which);
            }, since)(e);
            if (!took) since = performance.now(); // so a row of quick presses never gets to say yes to what came after the first
          },
        },
        '',
      ),
    no = button('plain', 'no'),
    also = button('plain', 'also'),
    yes = button('card-go', 'yes'),
    scroll = el('div', { class: 'win-rows' }, el('div', { class: 'waits-head' }, title, when), body, bad),
    foot = el('div', { class: 'win-foot' }, left, says, el('span', { class: 'win-gap' }), no, also, yes),
    none = el('div', { class: 'waits-none' }, icon('check'), el('p', {}, 'Nothing waits for you.'));
  w.page.append(scroll, foot);
  w.page.after(none);
  const back = iconButton(
    'back',
    'Back to the list',
    () => {
      dialog.classList.remove('one');
      item(current?.key)?.focus();
    },
    { class: 'icon waits-back' },
  );
  dialog.querySelector('.win-head').prepend(back);
  const item = (key) => [...w.list.querySelectorAll('.win-item')].find((b) => b.dataset.key === key);

  let shown = '';
  function drawList() {
    // Only when it's another: a row that's drawn anew under a finger takes no press.
    const is = JSON.stringify([current?.key, busy, list.map((r) => [r.key, r.group, r.icon, r.title, r.line])]);
    if (is === shown) return;
    shown = is;
    const held = w.list.contains(document.activeElement) && document.activeElement.dataset.key,
      top = w.list.scrollTop;
    let group = '';
    fill(
      w.list,
      list.flatMap((r) => {
        const head = r.group === group ? null : el('h3', {}, (group = r.group));
        return [
          head,
          el(
            'button',
            {
              type: 'button',
              class: 'win-item',
              'data-key': r.key,
              'aria-current': r.key === current?.key ? 'true' : null,
              disabled: busy,
              onclick: () => {
                choose(r);
                dialog.classList.add('one');
                if (!item(r.key)?.checkVisibility()) back.focus();
              },
            },
            icon(r.icon),
            el('span', {}, el('b', {}, r.title), el('small', {}, r.line)),
            el('i', { class: 'waits-into' }, icon('into')),
          ),
        ];
      }),
    );
    w.list.scrollTop = top;
    if (held) item(held)?.focus({ preventScroll: true });
    dialog.classList.toggle('none', !list.length);
  }
  /** The heading and the buttons, as the part has them now. The buttons stay the same ones, so none is lost under a finger. */
  function drawFoot() {
    const h = part?.head(),
      f = part?.foot();
    title.textContent = h?.title ?? '';
    when.textContent = h?.when ?? '';
    foot.hidden = !f;
    if (!f) return;
    if (left.firstChild !== f.left) left.replaceChildren(...(f.left ? [f.left] : []));
    says.textContent = f.says || '';
    for (const [b, x] of [
      [no, f.no],
      [also, f.also],
      [yes, f.yes],
    ]) {
      b.hidden = !x;
      b.disabled = busy || !!x?.off;
      b.textContent = x?.label ?? '';
      b.title = x?.title ?? '';
    }
  }
  function tell(text) {
    bad.textContent = text;
    bad.hidden = !text;
    if (text) bad.scrollIntoView({ block: 'nearest' });
  }
  async function choose(row) {
    current = row;
    part = null;
    tell('');
    fill(body);
    scroll.scrollTop = 0;
    drawList();
    drawFoot();
    if (!row) return;
    const frame = {
      changed: () => current?.key === row.key && drawFoot(),
      close: () => dialog.close(),
      kept: (kept[row.source] ??= new Map()),
    };
    let it = null;
    try {
      it = await drawn(row, frame);
    } catch (e) {
      console.error(e);
      if (current === row) tell('That didn’t arrive. Check your connection, then open it again.');
      return;
    }
    if (current?.key !== row.key) return;
    part = it;
    part.fresh(current); // it may have changed while its file came
    since = performance.now();
    fill(body, part.node);
    drawFoot();
  }
  async function press(which) {
    const go = part?.foot()[which]?.go;
    if (busy || !go) return;
    busy = true;
    tell('');
    drawList();
    drawFoot();
    const wrong = await go().catch((e) => {
      console.error(e);
      return 'That didn’t work. Try again in a moment.';
    });
    busy = false;
    const was = current;
    fresh();
    if (wrong && current === was) tell(wrong);
    if (!list.length) return dialog.close(); // it was the last one, and the notice says what became of it
    if (dialog.open && !dialog.contains(document.activeElement))
      (dialog.classList.contains('one') && back.checkVisibility() ? back : item(current?.key))?.focus({
        preventScroll: true,
      });
  }
  /** Something came, went or changed. While a press is on its way nothing moves. */
  function fresh() {
    if (busy) return;
    const was = list,
      now = inPlace(was, rows());
    list = now;
    const same = current && now.find((r) => r.key === current.key);
    if (!same) {
      if (current) dialog.classList.remove('one');
      const place = current ? was.findIndex((r) => r.key === current.key) : 0;
      return void choose(now[Math.min(place, now.length - 1)] ?? null);
    }
    Object.assign(current, same);
    if (part?.fresh(current)) since = performance.now();
    drawList();
    drawFoot();
  }

  const first = list.find((r) => r.key === at);
  dialog.classList.toggle('one', !!first);
  choose(first ?? list[0] ?? null);
  return { fresh };
}
