// The window that Settings (settings.js) and API keys (keys.js) open in: a list at the left, and beside it the page of what's
// chosen there, over a row of controls at the bottom. It keeps its size whatever is chosen, so nothing in it moves; only its corner
// changes that. On a phone the list lies over the page, and the window fills the screen.
import { guardDialog, sizeGrip, sizeOf } from '../shared/leaf.js';
import { fadeAway } from '../shared/fading.js';
import { showWindow } from '../shared/typing.js';

const SAID_FOR = 5000;

/** The corner of a window (sizeGrip in leaf.js). The window stays in the middle, so it grows on both sides. Windows of one kind have one size, also while one lies on another. How small and large it gets is in desk.css (.connect.win). */
function windowGrip({ el, dialog, kind }) {
  dialog.dataset.size = kind;
  const give = (node, size) =>
    ['--win-w', '--win-h'].forEach((name, i) =>
      size ? node.style.setProperty(name, `${size[i]}px`) : node.style.removeProperty(name),
    );
  const had = sizeOf(kind);
  if (had?.[1]) give(dialog, had);
  return sizeGrip({
    el,
    kind,
    what: 'the window',
    class: 'grip win-grip',
    now: () => [dialog.offsetWidth, dialog.offsetHeight],
    reach: () => [2, 2],
    show: (size) => {
      for (const node of document.querySelectorAll(`dialog.win[data-size="${kind}"]`)) give(node, size);
    },
  });
}

/** What both windows draw with. hear(text): say it where a screen reader keeps listening. */
export function windowParts({ el, iconButton, hear }) {
  const info = (id, about, text) =>
    el(
      'span',
      { class: 'card-info' },
      iconButton('info', about, () => {}, { 'aria-expanded': 'false', 'aria-describedby': id }),
      el('span', { class: 'card-tip', id, role: 'tooltip' }, text),
    );
  const words = (text, onclick, attrs = {}) =>
    el('button', { type: 'button', class: 'plain', onclick, ...attrs }, text);

  /** A small line that something else can be said over: say(text) fades in, and out again by itself unless it's a problem. */
  function line(usual) {
    const over = el('small', { class: 'card-fade', hidden: true }),
      node = el('span', { class: 'card-swap set-line' }, usual, over);
    let timer;
    const back = () => {
      clearTimeout(timer);
      over.hidden = true;
      usual.hidden = false;
    };
    const say = (text, { bad = false, stay = bad } = {}) => {
      clearTimeout(timer);
      over.textContent = text;
      over.classList.toggle('bad', bad);
      over.hidden = false;
      usual.hidden = true;
      hear(text);
      if (!stay) timer = setTimeout(back, SAID_FOR);
    };
    return { node, say, back };
  }

  /** One thing that's on or off. set(on) saves it, and answers whether that worked, or what went wrong (saving.js). failed(text): say that it didn't. */
  function knob({ id, on, set, failed, off = false }) {
    const b = el(
      'button',
      {
        type: 'button',
        role: 'switch',
        id,
        class: 'switch',
        'aria-checked': String(on),
        disabled: off,
        onclick: async () => {
          const next = b.getAttribute('aria-checked') !== 'true';
          b.setAttribute('aria-checked', String(next));
          b.setAttribute('aria-busy', 'true');
          b.disabled = true;
          failed('');
          const ok = await set(next);
          if (!ok || typeof ok === 'string') {
            const why = ok || 'That didn’t save. Try again in a moment.';
            b.setAttribute('aria-checked', String(!next));
            failed(why);
            hear(why);
          }
          b.removeAttribute('aria-busy');
          b.disabled = false;
          b.focus();
        },
      },
      el('span', { class: 'switch-track' }, el('span', { class: 'switch-knob' })),
    );
    return b;
  }
  /** A setting that's on or off, as a row of a page. no: why it can't be changed here. */
  function settingRow({ id, name, about, on, set, no = '' }) {
    const problem = el('small', { class: no ? 'card-fade' : 'bad card-fade', hidden: !no }, no);
    return el(
      'div',
      { class: 'set-row' },
      el(
        'span',
        { class: 'set-what' },
        el(
          'span',
          { class: 'set-name' },
          el('label', { for: id }, name),
          info(`${id}-tip`, `About ${name.toLowerCase()}`, about),
        ),
        problem,
      ),
      knob({
        id,
        on,
        set,
        off: !!no,
        failed: (text) => {
          problem.textContent = text;
          problem.hidden = !text;
        },
      }),
    );
  }
  /** A setting that's one of a few, each with its name, as a row of a page. all: { value: name }. set(value) saves it, and answers whether that worked, or what went wrong. */
  function choiceRow({ id, name, about, all, now, set }) {
    const problem = el('small', { class: 'bad card-fade', hidden: true }),
      failed = (text) => {
        problem.textContent = text;
        problem.hidden = !text;
      };
    let busy = false;
    const show = () => {
      for (const b of buttons) {
        const on = b.dataset.value === now;
        b.setAttribute('aria-checked', String(on));
        b.tabIndex = on ? 0 : -1;
      }
    };
    async function choose(value) {
      if (busy || value === now) return;
      const was = now;
      busy = true;
      now = value;
      failed('');
      show();
      buttons.find((b) => b.dataset.value === value).focus();
      const ok = await set(value);
      if (ok !== true) {
        const why = ok || 'That didn’t save. Try again in a moment.';
        now = was;
        show();
        failed(why);
        hear(why);
      }
      busy = false;
    }
    const buttons = Object.entries(all).map(([value, words]) =>
      el(
        'button',
        { type: 'button', class: 'set-way', role: 'radio', 'data-value': value, onclick: () => choose(value) },
        words,
      ),
    );
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    show();
    return el(
      'div',
      { class: 'set-row' },
      el(
        'span',
        { class: 'set-what' },
        el(
          'span',
          { class: 'set-name' },
          el('span', { id }, name),
          info(`${id}-tip`, `About ${name.toLowerCase()}`, about),
        ),
        problem,
      ),
      el(
        'div',
        {
          class: 'set-choice',
          role: 'radiogroup',
          'aria-labelledby': id,
          onkeydown: (e) => {
            if (!step[e.key]) return;
            e.preventDefault();
            choose(
              buttons.at((buttons.findIndex((b) => b.dataset.value === now) + step[e.key]) % buttons.length).dataset
                .value,
            );
          },
        },
        buttons,
      ),
    );
  }
  return { info, words, line, knob, settingRow, choiceRow };
}

/**
 * Opens one. name: its class and what its ids start with. title: its heading, and about what stands beside it. over: it lies on another window of this kind, which is
 * there again when this one closes. size: windows with the same word here have one size. closed(): it was put away. restore: what has the focus after that.
 * unsaved(): what closing it would lose (mayClose in leaf.js), or null.
 * Answers { dialog, list, page, strip, notice, hear, parts }: the list and the page are for the caller to fill, and so is the strip over them. notice(text) says something beside
 * the heading for a while, where it moves nothing.
 */
export function openWindow({
  el,
  iconButton,
  name,
  title,
  about = null,
  over = false,
  size = name,
  restore,
  closed,
  unsaved = () => null,
}) {
  const heard = el('p', { class: 'sr-only', role: 'status' });
  const hear = (text) => {
    heard.textContent = text;
  };
  const list = el('nav', { class: 'win-list', 'aria-label': title }),
    page = el('div', { class: 'win-page' }),
    strip = el('div', { class: 'win-strip' });
  const said = el('p', { class: 'win-said card-fade', hidden: true });
  let quiet = 0;
  const notice = (text) => {
    clearTimeout(quiet);
    said.textContent = text;
    said.hidden = false;
    hear(text);
    quiet = setTimeout(() => {
      said.hidden = true;
    }, SAID_FOR * 1.6);
  };
  const parts = windowParts({ el, iconButton, hear });
  const dialog = el(
    'dialog',
    { class: `connect prefs win ${name}${over ? ' over' : ''}`, 'aria-labelledby': `${name}-title` },
    el(
      'header',
      { class: 'win-head' },
      el('h2', { id: `${name}-title` }, title),
      about ? parts.info(`${name}-tip`, `About ${title}`, about) : null,
      said,
      iconButton('close', 'Close', () => leave()),
    ),
    strip,
    el('div', { class: 'win-body' }, list, page),
    heard,
  );
  dialog.append(windowGrip({ el, dialog, kind: size }));
  const leave = guardDialog({ el, iconButton }, dialog, unsaved);
  // The board's own keys (Delete, Escape) stay out of it while it's open.
  dialog.addEventListener('keydown', (e) => e.stopPropagation());
  dialog.addEventListener('close', () => {
    closed?.();
    fadeAway(dialog);
    if (restore?.isConnected) restore.focus({ preventScroll: true });
  });
  // A tablet's or phone's keyboard lies over the page without making it smaller: while it's there, the window is in what's left to see.
  const seen = globalThis.visualViewport,
    fit = () => {
      dialog.classList.toggle('typing', seen.height * seen.scale < innerHeight - 120);
      dialog.style.setProperty('--seen', `${seen.height}px`);
      dialog.style.setProperty('--from', `${seen.offsetTop}px`);
    };
  for (const e of ['resize', 'scroll']) {
    seen?.addEventListener(e, fit);
    dialog.addEventListener('close', () => seen?.removeEventListener(e, fit));
  }
  document.body.append(dialog);
  showWindow(dialog);
  return { dialog, list, page, strip, notice, hear, parts };
}
