// What a Semantic and a Picture card have alike around their prompt: its placeholders as blocks, each with an inlet (blanks.js), the fields that stand for them on the card,
// over the prompt and what comes of it (field-rules.js), and how the card is arranged. What the fields are is chosen in a popup of their own (field-setup.js).
import { blanksFor, blanksIn } from './blanks.js';
import { fieldOf, lacking, renamed, safeField, saysOf, withField } from './field-rules.js';
import { promptBox } from './prompt.js';
import { calledIn } from '../cards/dress.js';
import { get } from '../shared/parts.js';

const up = (s) => s[0].toUpperCase() + s.slice(1);

/**
 * h: the desk's helpers. id: the card. ask: its prompt's textarea. pane(id), set(id, change), plugged(id, inlet): as in ai.js. setup(): opens the popup.
 * Answers { box: the prompt with its blocks (prompt.js), row: the fields, line: what still needs filling, sockets(left): give the placeholders their inlets, now that the prompt
 * changed, refresh({ known, fed, quiet, later }), arranged(root, buttons) }.
 */
export function promptFields(h, { id, ask, pane, set, plugged, setup }) {
  const { el, fill } = h,
    now = () => pane(id),
    blankOf = (name) => now()?.blanks?.find((b) => b.name === name),
    corded = (name) => !!blankOf(name) && plugged(id, blankOf(name).port),
    box = promptBox(h, ask, { look: corded });
  const row = el('div', { class: 'card-fields ask-fields', role: 'group', 'aria-label': 'Fields', hidden: true }),
    says = el('span'),
    line = el(
      'p',
      { class: 'ai-need', hidden: true },
      says,
      ' ',
      el('button', { type: 'button', onclick: setup }, 'Give it a field'),
    );
  let met = false,
    drawn = '',
    shown = new Map(); // name → { root, show(field, corded) }

  /** Keep a value that was set by hand. */
  function put(name, value) {
    const was = fieldOf(now(), name),
      next = was && safeField({ ...was, value });
    if (next && JSON.stringify(next) !== JSON.stringify(was)) set(id, { fields: withField(now().fields, name, next) });
  }
  function control(f) {
    const { name } = f,
      label = el('span', {}, up(name));
    let root, input, show;
    if (f.kind === 'choice') {
      input = el(
        'select',
        { onchange: () => put(name, input.value) },
        f.options.map((o) => el('option', { value: o }, o)),
      );
      show = (x) => (input.value = saysOf(x));
    } else if (f.kind === 'slider') {
      const out = el('output');
      input = el('input', {
        type: 'range',
        min: String(f.low),
        max: String(f.high),
        step: String(f.step),
        oninput: () => (out.textContent = saysOf(safeField({ ...f, value: Number(input.value) }))),
        onchange: () => put(name, Number(input.value)),
      });
      label.append(' ', out);
      show = (x) => {
        input.value = saysOf(x);
        out.textContent = saysOf(x);
      };
    } else if (f.kind === 'switch') {
      input = el('input', { type: 'checkbox', onchange: () => put(name, input.checked) });
      show = (x) => (input.checked = !!x.value);
    } else {
      let soon = 0;
      const keep = () => {
        clearTimeout(soon);
        put(name, input.value);
      };
      input = el('input', {
        type: 'text',
        maxlength: '400',
        oninput: () => {
          clearTimeout(soon);
          soon = setTimeout(keep, 700);
        },
        onchange: keep,
        onkeydown: (e) => {
          if (e.key === 'Enter' && !e.isComposing) keep();
        },
      });
      show = (x) => {
        if (document.activeElement !== input) input.value = x.value ?? '';
      };
    }
    input.addEventListener('keydown', (e) => e.stopPropagation()); // on the board the arrows move the card
    root =
      f.kind === 'switch'
        ? el('label', { class: 'ask-switch' }, input, label)
        : el('label', { class: 'card-field' }, label, input);
    return {
      root,
      show(x, cord) {
        show(x);
        root.classList.toggle('corded', cord);
        root.title = cord ? `A cord fills in “${name}”. This is used while nothing has come` : '';
      },
    };
  }
  /** The fields of the placeholders that are in the prompt, in its order. */
  function draw(fed) {
    const its = fed
        ? []
        : [...new Set(blanksIn(ask.value).map((b) => b.name))].map((name) => fieldOf(now(), name)).filter(Boolean),
      key = JSON.stringify(its.map(({ value, ...f }) => f));
    if (key !== drawn) {
      drawn = key;
      shown = new Map(its.map((f) => [f.name, control(f)]));
      fill(
        row,
        [...shown.values()].map((x) => x.root),
      );
    }
    row.hidden = !its.length;
    for (const f of its) shown.get(f.name).show(f, corded(f.name));
  }

  /** Give the placeholders their inlets. A name half typed waits; one that's gone keeps its inlet until they leave the box, so
   *  cutting it to paste it elsewhere doesn't unplug it. */
  function sockets(left) {
    if (!left && box.inside()) return;
    const was = now()?.blanks || [],
      next = blanksFor(ask.value, was);
    if (!left && document.activeElement === ask && was.some((b) => !next.some((n) => n.port === b.port))) return;
    if (JSON.stringify(was) === JSON.stringify(next)) return;
    const fields = renamed(now()?.fields, was, next);
    set(id, { blanks: next.length ? next : undefined, ...(fields ? { fields } : {}) });
  }
  return {
    box,
    row,
    line,
    sockets,
    /** known: its prompt is here. fed: another card's text stands in for the prompt. quiet: the card says something worse. later: whoever draws many lays the blocks over them after. */
    refresh({ known = true, fed = false, quiet = false, later = false } = {}) {
      // A prompt that got its placeholders elsewhere, or before there were any.
      if (known && !met) {
        met = true;
        if (!fed && !now()?.blanks && blanksIn(ask.value).length) sockets(true);
      }
      box.draw(later);
      draw(fed);
      const lone = fed ? [] : lacking(ask.value, now(), corded);
      line.hidden = quiet || !lone.length || document.activeElement === ask;
      if (lone.length) says.textContent = `Plug something into “${lone[0]}”, or`;
    },
    /** Lay the card out as it was chosen. buttons: { past: [its button, whether it's in use], … }: one in use shows all the same. */
    arranged(root, buttons) {
      const { ask: at, text, hides = [] } = now()?.arrange || {};
      root.classList.toggle('ask-top', at === 'top');
      root.classList.toggle('text-small', text === 'small');
      root.classList.toggle('text-large', text === 'large');
      for (const k of hides) if (buttons[k] && !buttons[k][1]) buttons[k][0].hidden = true;
    },
  };
}

/** The popup that sets up a card's fields and layout. views: the cards that are drawn. Answers { setup(id): open it, setupItem(pane): its line in a card's menu }. */
export function makeSetup({ el, iconButton }, { pane, set, views }) {
  async function setup(id) {
    const { openSetup } = await get('agents/field-setup.js'),
      p = pane(id),
      root = [...views].find((v) => v.id === id)?.root,
      node = root?.closest('.pane');
    if (!p || !node) return;
    openSetup({
      el,
      iconButton,
      title: calledIn(p) || (p.app === 'ai' ? 'Semantic' : 'Picture'),
      app: p.app,
      beside: node.querySelector('.pane-bar'),
      restore: () => node.querySelector('.pane-bar button'),
      now: () => pane(id),
      ask: () => root.querySelector('.ai-ask').value,
      set: (change) => {
        set(id, change);
        for (const v of views) if (v.id === id) v.refresh();
      },
    });
  }
  const setupItem = (p) =>
    ['ai', 'paint'].includes(p.app)
      ? [{ fix: true, label: 'Fields and layout…', icon: 'tune', onSelect: () => setup(p.id) }]
      : [];
  return { setup, setupItem };
}
