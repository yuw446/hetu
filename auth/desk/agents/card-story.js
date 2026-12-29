// The story of a custom card: a window with each version of its code on a line, what its note says (src/agents/version-notes.js), and the card itself as it
// was then, run by that version's own code. Play goes through them from the first. The words are changed in the chat's Story (talks.js), and an older version is
// brought back in the code editor.
import { beginningText } from './beginning.js';
import { foldButton, foldLine, kindWord, named } from './tries.js';
import { hetuSince } from './story-hetu.js';
import { KINDS } from './kinds-of-change.js';
import { colourCss } from '../cards/dress.js';
import { preview } from '../custom/card-look.js';
import { when } from '../custom/card-versions.js';
import { fadeAway } from '../shared/fading.js';
import { showWindow } from '../shared/typing.js';

const STEP = 3000; // ms on each version while it plays

/** The line of the story, newest first: [{ n, at, version, note, kept }]. A version without a note says what Hetu knows of it. A note stays when its version isn't kept any more, and so does
 *  what Fran kept from the chat before there was a version. versions: from made.versionsOf. notes: the kept entries of story.js.
 *  began: where the card came from, on its first version, or by itself at the end when that isn't kept any more. */
export function lineOf({ versions, notes, began = null }) {
  const there = new Set(versions.map((v) => v.n)),
    of = (n) => notes.filter((x) => x.version === n);
  const line = versions.map((v) => ({
    n: v.n,
    at: v.at,
    version: v,
    note: of(v.n).findLast((x) => x.kind) || (v.n > 1 && of(v.n).findLast((x) => x.by !== 'you')) || null,
    ...(v.n === 1 && began ? { began } : {}),
  }));
  for (const x of line) x.kept = of(x.n).filter((y) => y !== x.note && !(x.note?.whole && y.kind)); // a try's own note is told by the one it was saved with
  for (const x of notes)
    if (!there.has(x.version)) line.push({ n: x.version || 0, at: x.at, version: null, note: x, kept: [] });
  if (began && !there.has(1) && !line.some((x) => x.n === 1))
    line.push({ n: 1, at: 0, version: null, note: null, kept: [], began });
  return line.sort((a, b) => b.at - a.at || b.n - a.n);
}
/** The whole story in parts, newest first: the card's own line, and then those of the cards whose place it took (src/custom/lineage.js). Each: { of, line }; of is null for its own.
 *  A copy with the same code, or a card that was deleted with all its notes, is a part with an empty line. */
export function partsOf(r) {
  return [
    { of: null, line: lineOf(r) },
    ...(r.before || []).map((of) => ({
      of,
      line: of.versions
        ? lineOf({ versions: of.versions, notes: of.notes, began: of.began }).map((x) => ({ ...x, of }))
        : [],
    })),
  ];
}
/** What stands above the part of an earlier card, beside its name. */
export const beforeText = ({ part, same, gone }) =>
  gone
    ? 'Deleted since'
    : same
      ? 'A copy with the same code'
      : part
        ? 'This card was a part of it'
        : 'The card before this one';
/** What stands on the line for one: { kind, text, none }. */
export function titleOf({ version: v, note, began }) {
  if (note) return { kind: note.kind || '', text: note.what };
  if (began) return { kind: '', text: beginningText(began) };
  if (v.before) return { kind: 'back', text: `Went back to version ${v.before.n} of ${v.before.name}` };
  if (v.back) return { kind: 'back', text: `Went back to version ${v.back}` };
  return {
    kind: '',
    none: true,
    text: v.by === 'you' ? 'You changed its code' : 'No note',
  };
}

let styled = null;
/** Its styles, asked for with the first story that's opened. Without them it opens too. */
const dress = () =>
  (styled ??= new Promise((done) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = new URL('./card-story.css', import.meta.url).href;
    link.onload = done;
    link.onerror = () => {
      link.remove();
      styled = null;
      done();
    };
    document.body.append(link); // after desk.css, which it builds on
  }));

/** card: { name, badge() }. load(): { ok, versions, notes, began, before } or { error }. saves(): what the card saved before, and save(n): one of them (card-versions.js).
 *  compare(): opens the card beside Hetu's own version of it, or null. look(): what a look needs, or null while the card isn't running. code(n): open that version in the editor; one of an earlier card is 'artifact:n'. */
export async function openCardStory({
  el,
  fill,
  icon,
  iconButton,
  card,
  restore,
  load,
  saves,
  save,
  look,
  code,
  compare = null,
}) {
  await dress();
  let parts = [],
    line = [], // all of them, one after the other
    main = [], // without the tries that led to a version, which fold under it (tries.js): what the dots and Play go through
    older = [],
    chosen = null,
    asked = 0,
    shown = null,
    playing = 0,
    hetu = null; // the press for what Hetu's own version gained since (story-hetu.js)
  const list = el('div', { class: 'v-list' }, el('p', { class: 'v-quiet' }, 'Loading…')),
    panel = el('section', { class: 'v-panel', 'aria-label': 'The chosen version', tabindex: '-1' }),
    dots = el('div', { class: 's-dots', 'aria-hidden': 'true' }),
    play = iconButton('play', 'Play the versions', () => (playing ? pause() : begin()), { class: 'icon s-play' }),
    see = el('button', { type: 'button', class: 'v-plain', onclick: () => open() }, 'See its code');
  const foot = el('footer', { class: 'v-foot s-foot', hidden: true }, play, dots, see);
  const body = el('div', { class: 'v-changes', role: 'group', 'aria-label': 'What changed', tabindex: '0' });
  const dialog = el(
    'dialog',
    { class: 'connect versions of-card of-story', 'aria-labelledby': 'card-story-title' },
    el(
      'div',
      { class: 'v-root' },
      el(
        'header',
        { class: 'v-top' },
        card.badge(),
        el('h2', { id: 'card-story-title' }, card.name),
        el('span', { class: 'v-board' }, 'Card version history'),
        iconButton('close', 'Close', () => dialog.close()),
      ),
      el('div', { class: 'v-body' }, el('div', { class: 'v-side-list' }, list), panel),
    ),
  );
  const side = list.parentElement,
    small = () => window.matchMedia('(max-width: 720px)').matches,
    tint = (kind) => ({ '--k': KINDS[kind] ? colourCss(KINDS[kind].colour) : 'var(--dim)' }),
    word = (x) => kindWord(el, { kind: titleOf(x).kind, version: x.n, whole: x.note?.whole });
  const clear = () => {
    shown?.stop();
    shown = null;
  };

  const unfolded = new Set(), // the lines' versions whose tries are shown
    buttons = new Map();
  const item = (x, tried = false) => {
    const t = titleOf(x);
    const b = el(
      'button',
      {
        type: 'button',
        class: `v-item s-item${t.none ? ' blank' : ''}${tried ? ' tried' : ''}`,
        onclick: () => (pause(), choose(x, true)),
      },
      el('span', { class: 's-dot', style: tint(t.kind) }),
      el(
        'span',
        { class: 'v-what' },
        tried ? null : el('span', { class: 's-line' }, word(x), el('small', {}, x.at ? when(x.at) : '')),
        ...(tried ? [word(x), ' '] : []),
        el('span', { class: 'v-name' }, t.text),
        x === main[0] && x.version?.try ? el('small', {}, 'Not saved yet') : null,
      ),
    );
    buttons.set(x, b);
    return b;
  };
  function drawLine() {
    buttons.clear();
    main = [];
    fill(
      list,
      parts.flatMap(({ of, line: own }) => [
        of
          ? el(
              'div',
              { class: `s-before${own.length ? '' : ' bare'}`, role: 'heading', 'aria-level': '3' },
              el('b', {}, of.name),
              el('small', {}, beforeText(of)),
            )
          : null,
        ...foldLine(own).flatMap(({ head: saved, tries: under }) => {
          const head = saved || under[0],
            tries = saved ? under : under.slice(1),
            open = unfolded.has(head);
          main.push(head);
          return [
            item(head),
            tries.length
              ? foldButton(
                  { el, icon },
                  named(
                    tries.map((x) => x.n),
                    'earlier ',
                  ),
                  open,
                  () => {
                    pause();
                    if (open) unfolded.delete(head);
                    else unfolded.add(head);
                    drawLine();
                    if (tries.includes(chosen)) choose(head);
                    else mark();
                    buttons.get(head).nextElementSibling.focus();
                  },
                )
              : null,
            ...(open ? tries.map((x) => item(x, true)) : []),
          ];
        }),
      ]),
    );
    fill(
      dots,
      [...main].reverse().map((x, i, all) =>
        el('span', {
          class: `s-dot${i && all[i - 1].of !== x.of ? ' first' : ''}`,
          style: tint(titleOf(x).kind),
          onclick: () => (pause(), choose(x)),
        }),
      ),
    );
    foot.hidden = false;
    play.hidden = main.length < 2;
  }
  function mark() {
    const at = main.indexOf(chosen);
    buttons.forEach((b, x) => {
      if (x === chosen) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    });
    [...dots.children].forEach((d, i) => d.classList.toggle('on', at >= 0 && i === main.length - 1 - at));
    buttons.get(chosen)?.scrollIntoView({ block: 'nearest' });
    if (at >= 0) dots.children[main.length - 1 - at]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  /** What it was asked for: Fran's own words, or the agent's account of them. */
  const quote = (x) =>
    x?.said || x?.asked
      ? el(
          'p',
          { class: 'talk-asked' },
          el('span', {}, x.said ? 'You asked' : 'You asked, as the AI tells it'),
          x.said || x.asked,
        )
      : null;
  const sockets = (names, sign, label) =>
    (names || []).map((name) => el('span', { class: 's-socket', title: `${label}: ${name}` }, icon(sign), name));

  const back = () =>
    iconButton(
      'back',
      'All versions',
      () => {
        pause();
        dialog.classList.remove('v-open');
        side.querySelector('[aria-current]')?.focus();
      },
      { class: 'icon v-back' },
    );
  /** What Hetu's own version gained since, in place of a version. */
  function showHetu() {
    asked++;
    pause();
    clear();
    chosen = null;
    mark();
    hetu.button.setAttribute('aria-current', 'true');
    dialog.classList.add('v-open');
    fill(panel, el('header', { class: 'v-head' }, back(), el('div', {}, hetu.title)), hetu.body);
    if (small()) panel.focus({ preventScroll: true });
  }

  async function choose(x, opened = false) {
    const turn = ++asked,
      v = x.version,
      t = titleOf(x),
      bad = el('p', { class: 'v-told bad', role: 'status' }),
      room = el('div', { class: 'v-look s-room' });
    chosen = x;
    hetu?.button.removeAttribute('aria-current');
    clear();
    mark();
    if (opened) {
      dialog.classList.add('v-open');
      if (small()) panel.focus({ preventScroll: true });
    }
    see.hidden = !v || v.held || !code || !!x.of?.part;
    const next = v && line.findLast((y) => y.version && y.of === x.of && y.n > x.n),
      until = next?.at || x.of?.at; // the last one of an earlier card was in use until this one took its place
    fill(
      body,
      room,
      el(
        'div',
        { class: 's-note' },
        el('p', { class: 's-what' }, word(x), el('span', { class: t.none ? 'v-quiet' : '' }, t.text)),
        x.note?.why ? el('p', {}, x.note.why) : null,
        quote(x.note),
        x.kept.map((k) => el('p', { class: 'talk-asked' }, el('span', {}, 'You kept from the chat'), k.what)),
        v?.added || v?.gone
          ? el(
              'p',
              { class: 's-sockets' },
              sockets(v.added, 'plus', 'New socket'),
              sockets(v.gone, 'minus', 'Socket taken away'),
            )
          : null,
        bad,
      ),
    );
    fill(
      panel,
      el(
        'header',
        { class: 'v-head' },
        back(),
        el(
          'div',
          {},
          el('h3', {}, x.n ? `Version ${x.n}${x.of ? ` of ${x.of.name}` : ''}` : 'Kept by you'),
          el(
            'small',
            {},
            !x.at
              ? 'The beginning'
              : `${when(x.at)}${v && until ? ` · in use for ${span(until - x.at)}` : v ? ' · in use now' : ''}`,
          ),
        ),
      ),
      body,
      foot,
    );
    const why = (text, ...more) =>
      fill(room, el('div', { class: 's-none' }, el('p', { class: 'v-quiet' }, text), ...more));
    if (!v)
      return why(
        x.n
          ? `This version isn’t kept any more${x.note ? ', only its note' : ''}.`
          : 'You kept this before there was a new version.',
      );
    if (v.held) return why('Its code came from someone else and hasn’t been let run, so it isn’t shown.');
    const now = look();
    if (!now) return why('Start the card on its board to see its versions here.');
    const src = now.at(v.n, x.of?.id);
    if (src === null) return why('In safe mode only the version in use is shown.');
    if (!src)
      return why(
        `${now.unsealed} Here it gets what this card has saved.`,
        el(
          'button',
          {
            type: 'button',
            class: 'v-go',
            onclick: () => {
              now.allow(v.n, x.of?.id);
              choose(x);
            },
          },
          `Show version ${v.n}`,
        ),
      );
    // With what that version saved itself, where that's kept. Newer data can be more than older code understands.
    const s = !x.of && older.find((y) => y.code === v.n && y.n),
      kept = s ? await save(s.n) : null;
    if (turn !== asked || !dialog.isConnected) return;
    shown = preview(
      { el },
      { ...now, feed: null, src, white: !!v.white },
      kept?.ok ? kept.state : now.state,
      (text) => {
        bad.textContent = text.replace(/^With this data the card says/, 'It says');
      },
    );
    shown.root.classList.add('s-room');
    room.replaceWith(shown.root);
  }

  function pause() {
    clearTimeout(playing);
    playing = 0;
    play.replaceChildren(icon('play'));
    play.ariaLabel = play.title = 'Play the versions';
  }
  /** On from the version that's chosen, or from the first when that's the last. One whose code broke is left out: it's run only when it's chosen. */
  function begin() {
    const next = () => {
      const x = nextOf(main, chosen);
      if (!x) return pause();
      choose(x);
      playing = setTimeout(next, STEP);
    };
    play.replaceChildren(icon('pause'));
    play.ariaLabel = play.title = 'Pause';
    if (chosen === main[0] || !main.includes(chosen)) choose(nextOf(main) || main[0]);
    playing = setTimeout(next, STEP);
  }
  async function open() {
    const n = chosen.of ? `${chosen.of.id}:${chosen.n}` : chosen.n;
    dialog.close();
    await code(n);
  }

  // Up and down go through the list, as in the card's Versions.
  list.addEventListener('keydown', (e) => {
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key],
      rows = [...buttons.values()],
      next = by && rows[rows.indexOf(document.activeElement) + by];
    if (!by) return;
    e.preventDefault();
    if (next) {
      next.focus();
      if (!small()) next.click();
    }
  });
  let pressed = null;
  dialog.addEventListener('pointerdown', (e) => {
    pressed = e.target;
  });
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog && pressed === dialog) dialog.close();
  });
  dialog.addEventListener('keydown', (e) => e.stopPropagation());
  dialog.addEventListener('close', () => {
    asked++;
    pause();
    clear();
    fadeAway(dialog);
    if (restore?.isConnected) restore.focus({ preventScroll: true });
  });
  document.body.append(dialog);
  showWindow(dialog);
  Promise.all([load(), saves()]).then(async ([r, s]) => {
    if (r.hetu)
      hetu = await hetuSince(
        { el, icon },
        { hetu: r.hetu, compare: compare && (() => (dialog.close(), compare())), onclick: showHetu },
      );
    if (!dialog.isConnected) return;
    if (!r.ok)
      return fill(list, el('p', { class: 'v-quiet bad' }, r.error || 'That didn’t work. Try again in a moment.'));
    parts = partsOf(r);
    line = parts.flatMap((p) => p.line);
    older = s.ok ? s.saves : [];
    drawLine();
    if (hetu) side.append(hetu.button);
    choose(line[0]);
  });
  return dialog;
}
/** What Play shows after one, or first of all. A version whose code broke is left out: that one runs only when it's chosen. */
export const nextOf = (line, after) =>
  line.slice(0, after ? line.indexOf(after) : undefined).findLast((x) => !x.version?.broke);
/** How long, in the largest unit that fits: "4 minutes". */
export function span(ms) {
  const m = Math.max(1, Math.round(ms / 60_000)),
    [n, unit] = m < 60 ? [m, 'minute'] : m < 1440 ? [Math.round(m / 60), 'hour'] : [Math.round(m / 1440), 'day'];
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}
