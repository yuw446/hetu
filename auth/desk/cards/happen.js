// The Desk event and Desk action cards on the page (the rules are in happen-rules.js). desk.js says what the person did; this looks up the
// cards plugged in for it and does what they say, or drops it when the moment is wrong. Nothing waits to be done later.
import { DOES, HAPPENS, MARK, WAYS, doesOf, makePace, markOf, setOffBy, whenOf } from './happen-rules.js';
import { FRESH } from '../shared/hand.js';
import { ASKS } from '../custom/mods.js';

export const REST = 600; // ms after the view has come to rest in which a press on the board does nothing: it was meant for what was there before
const SETTLED = 220; // ms without zooming, after which it has come to rest

/**
 * h: the desk's helpers { el, iconButton }. desk: pane(id), save(id, change), layout() (the open board's), cards() and boards() to choose from, as [id, name], off() (why both rest: safe mode, or no developer mode, in words, or ''),
 * unfit(does, asks) (why nothing may be done now, in words, or ''), run(does, goes) (does it; answers how many ms it moves, or false), phone(), shield(on).
 */
export function makeHappen(h, desk, { page = window, now = () => performance.now(), later = setTimeout } = {}) {
  const { el, iconButton } = h,
    views = new Set(),
    pace = makePace(now),
    said = new Map();
  let doing = false,
    until = 0,
    lift = 0;

  // ---------- a press that was meant for what was there before ----------
  const stops = (e) => {
    if (now() < until && desk.onBoard(e.target)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  };
  for (const type of [
    'pointerdown',
    'pointerup',
    'mousedown',
    'mouseup',
    'click',
    'dblclick',
    'auxclick',
    'contextmenu',
    'touchstart',
    'touchend',
  ])
    page.addEventListener(type, stops, { capture: true, passive: false });
  function rest(ms) {
    until = now() + ms + REST;
    desk.shield(true);
    clearTimeout(lift);
    lift = later(() => {
      doing = false;
      desk.shield(false);
    }, ms + REST);
  }

  const time = () => new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const tell = (id, text) => {
    said.set(id, text);
    for (const v of views) if (v.id === id) v.refresh();
  };
  /** Do what an action card says, or say why not. */
  function act(id) {
    const p = desk.pane(id);
    if (p?.app !== 'act') return false;
    const does = doesOf(p),
      no =
        desk.off() ||
        (p.wait
          ? 'Press Start first'
          : DOES[does].needs && !p.goes
            ? `Choose a ${DOES[does].needs}`
            : DOES[does].moves && desk.phone()
              ? 'Not on a phone'
              : doing
                ? 'Skipped: still moving'
                : desk.unfit(does, ASKS) || (pace.act(does) ? '' : 'Skipped: too soon'));
    if (no) {
      tell(id, no);
      return false;
    }
    doing = true;
    let ms = false;
    try {
      ms = desk.run(does, p.goes);
    } finally {
      if (ms === false || !DOES[does].moves) doing = false;
    }
    if (ms === false) {
      tell(id, DOES[does].needs ? `That ${DOES[does].needs} is gone` : 'It didn’t work');
      return false;
    }
    if (DOES[does].moves) rest(ms);
    tell(id, `Done ${time()}`);
    return true;
  }
  /** They did this. zoom: { from, to }. What an action does isn't theirs, so it's no event: no two cards can keep each other going. */
  function happened(what, zoom = null) {
    if (doing || desk.off()) return;
    const at = now(),
      layout = desk.layout(),
      all = setOffBy(layout, what, zoom),
      by = [...new Set(all.map((x) => x.happen))].filter((id) => pace.happen(id));
    for (const id of by) tell(id, `Went off ${time()}`);
    // Once the press that led to it is over, and only while that board and those cords are still there.
    if (by.length)
      later(() => {
        const here = desk.layout();
        if (now() - at > FRESH || here !== layout) return;
        const still = setOffBy(here, what, zoom);
        for (const x of all)
          if (by.includes(x.happen) && still.some((y) => y.happen === x.happen && y.act === x.act)) act(x.act);
      }, 0);
  }
  /** The zoom changed by hand, from this to that. It counts once it has come to rest. */
  let zoom = null,
    resting = 0;
  function zoomed(from, to) {
    if (doing) {
      zoom = null;
      clearTimeout(resting);
      return;
    }
    const layout = desk.layout();
    if (zoom?.layout !== layout) zoom = { layout, from };
    zoom.to = to;
    clearTimeout(resting);
    resting = later(() => {
      const z = zoom;
      zoom = null;
      if (z && desk.layout() === z.layout) happened('zoom', { from: z.from, to: z.to });
    }, SETTLED);
  }

  // ---------- the cards ----------
  const field = (name, input) => el('label', { class: 'card-field' }, el('span', {}, name), input);
  const choices = (all, first = null) =>
    [
      first ? el('option', { value: '' }, first) : null,
      ...all.map(([v, name]) => el('option', { value: v }, name)),
    ].filter(Boolean);
  const names = (o) => Object.entries(o).map(([k, x]) => [k, x.label || x]);
  const status = () => el('span', { class: 'card-said', role: 'status' });
  function happenView(p) {
    const get = () => desk.pane(p.id) || p,
      out = status();
    const when = el(
      'select',
      {
        onchange: () => {
          desk.save(p.id, { when: when.value, mark: undefined, way: undefined, also: undefined });
          v.refresh();
        },
      },
      choices(names(HAPPENS)),
    );
    const way = el(
      'select',
      { onchange: () => desk.save(p.id, { way: way.value === 'both' ? undefined : way.value }) },
      choices(names(WAYS)),
    );
    const says = el('output'),
      mark = el('input', {
        type: 'range',
        min: String(MARK.least),
        max: String(MARK.most),
        step: '0.05',
        oninput: () => {
          desk.save(p.id, { mark: Number(mark.value) });
          v.refresh();
        },
      });
    const zooming = el(
        'div',
        { class: 'card-rows' },
        el('label', { class: 'card-row' }, el('span', {}, 'Mark'), mark, says),
      ),
      which = field('Which way', way);
    const also = el('input', {
        type: 'checkbox',
        onchange: () => desk.save(p.id, { also: also.checked ? undefined : true }),
      }),
      swap = el('label', { class: 'happen-swap' }, also, el('span', {}, 'Instead of zooming to 100%'));
    const v = {
      id: p.id,
      root: el(
        'div',
        { class: 'card-root' },
        el('div', { class: 'card-look text' }, field('When', when), swap, which, zooming),
        el('div', { class: 'card-bar' }, out),
      ),
      refresh() {
        const x = get();
        when.value = whenOf(x);
        way.value = x.way || 'both';
        mark.value = String(markOf(x));
        says.textContent = `${Math.round(markOf(x) * 100)}%`;
        zooming.hidden = which.hidden = whenOf(x) !== 'zoom';
        swap.hidden = whenOf(x) !== 'middle';
        also.checked = !x.also;
        out.textContent = desk.off() || said.get(p.id) || '';
      },
    };
    return v;
  }
  function actView(p) {
    const get = () => desk.pane(p.id) || p,
      out = status(),
      list = () => {
        const need = DOES[doesOf(get())].needs;
        return need === 'card' ? desk.cards(p.id) : need === 'board' ? desk.boards() : [];
      };
    const does = el(
      'select',
      {
        onchange: () => {
          desk.save(p.id, { does: does.value, goes: undefined });
          said.delete(p.id);
          v.refresh();
        },
      },
      choices(names(DOES)),
    );
    const goes = el('select', {
        onchange: () => {
          desk.save(p.id, { goes: goes.value || undefined });
          said.delete(p.id);
          v.refresh();
        },
      }),
      to = field('Which one', goes);
    const fillIn = () => {
      const x = get(),
        all = list();
      if (x.goes && !all.some(([id]) => id === x.goes)) all.push([x.goes, 'Not here any more']);
      goes.replaceChildren(...choices(all, 'Choose…'));
      goes.value = x.goes || '';
    };
    goes.addEventListener('pointerdown', fillIn);
    goes.addEventListener('focus', fillIn); // names may have changed
    const go = iconButton('play', 'Do it now', () => act(p.id));
    go.classList.add('card-go');
    const v = {
      id: p.id,
      root: el(
        'div',
        { class: 'card-root' },
        el('div', { class: 'card-look text' }, field('Do', does), to),
        el('div', { class: 'card-bar' }, go, out),
      ),
      refresh() {
        const x = get();
        does.value = doesOf(x);
        to.hidden = !DOES[doesOf(x)].needs;
        if (document.activeElement !== goes) fillIn();
        go.disabled = !!desk.off();
        out.textContent = desk.off() || said.get(p.id) || '';
      },
    };
    return v;
  }
  function view(p) {
    const v = p.app === 'act' ? actView(p) : happenView(p);
    for (const x of views) if (x.id === p.id) views.delete(x);
    views.add(v);
    v.refresh();
    return v.root;
  }
  function keep(ids) {
    for (const v of views)
      if (!ids.has(v.id)) {
        views.delete(v);
        said.delete(v.id);
      }
  }
  return {
    view,
    keep,
    again() {
      for (const v of views) v.refresh();
    },
    happened,
    zoomed,
    act,
    busy: () => doing,
  };
}
