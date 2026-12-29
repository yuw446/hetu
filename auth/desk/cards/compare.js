// "Compare versions": a window with two versions of a card's content and what's different, part by part. At first what the card has now against the version before it.
// What's in a version comes from compare-sources.js, and how two of a type are shown from compare-views.js.
import { fadeAway } from '../shared/fading.js';
import { showWindow } from '../shared/typing.js';
import { when } from '../shared/when.js';
import { firstPair, pairUp } from './compare-rules.js';
import { saysOf, versionsOf } from './compare-sources.js';
import { VIEWS } from './compare-views.js';

/** desk: { el, fill, icon, iconButton, named(p), board(), saved(id): what a custom card has now }. p: the card. */
export function openCompareVersions(desk, p, restore) {
  const { el, fill, iconButton, named } = desk,
    { name, badge } = named(p),
    body = el('div', { class: 'cv-body', tabindex: '0', role: 'region', 'aria-label': 'Differences' }),
    bar = el('div', { class: 'cv-bar', hidden: true }),
    read = new Map(); // a version's parts, once they came
  let all = null,
    turn = 0;
  const dialog = el(
    'dialog',
    { class: 'connect versions cv', 'aria-labelledby': 'cv-title' },
    el(
      'div',
      { class: 'v-root' },
      el(
        'header',
        { class: 'v-top' },
        badge(),
        el('h2', { id: 'cv-title' }, name),
        el('span', { class: 'v-board' }, 'Compare versions'),
        iconButton('close', 'Close', () => dialog.close()),
      ),
      bar,
      body,
    ),
  );
  const quiet = (text, bad = false) => el('p', { class: `v-quiet cv-none${bad ? ' bad' : ''}`, role: 'status' }, text),
    timeOf = (v) => (v.at ? when(v.at) : ''),
    called = (v) => (v.now ? 'Current' : timeOf(v)),
    labelOf = (v) => [v.now ? 'Current' : '', timeOf(v), v.says].filter(Boolean).join(' · ');

  /** A menu with the versions. A note's many saves come after those that stand for a stretch of writing. */
  function menu(label, chosen) {
    const option = (v) => el('option', { value: v.key }, labelOf(v)),
      minor = all.versions.filter((v) => v.minor),
      major = all.versions.filter((v) => !v.minor).map(option),
      pick = el(
        'select',
        { onchange: show },
        minor.length
          ? [el('optgroup', { label: 'Versions' }, major), el('optgroup', { label: 'Other saves' }, minor.map(option))]
          : major,
      );
    pick.value = chosen.key;
    return { pick, node: el('label', {}, el('span', {}, label), pick) };
  }
  let from, to;
  const of = (m) => all.versions.find((v) => v.key === m.pick.value),
    partsOf = (v) => {
      if (!read.has(v.key))
        read.set(
          v.key,
          all.read(v).catch((e) => {
            read.delete(v.key);
            throw e;
          }),
        );
      return read.get(v.key);
    };

  async function show() {
    const mine = ++turn,
      [a, b] = [of(from), of(to)];
    if (a === b) return fill(body, quiet('Choose two different versions.'));
    body.setAttribute('aria-busy', 'true');
    let found;
    try {
      const [was, now] = await Promise.all([partsOf(a), partsOf(b)]),
        names = [called(a), called(b)];
      found = await Promise.all(
        pairUp(was, now).map(async (x) => ({
          ...x,
          seen: await VIEWS[x.is](desk, x.was, x.now, { names, code: x.code }),
        })),
      );
    } catch (e) {
      found = saysOf(e);
    }
    if (mine !== turn || !dialog.isConnected) return;
    body.removeAttribute('aria-busy');
    body.scrollTop = 0;
    if (typeof found === 'string') return fill(body, quiet(found, true));
    const other = found.filter((x) => x.seen),
      same = found.filter((x) => !x.seen).map((x) => x.name);
    fill(
      body,
      other.length
        ? other.map(({ name: part, seen }) =>
            el('section', { class: 'cv-part' }, el('h3', {}, el('span', {}, part), seen.line, seen.sum), seen.node),
          )
        : quiet('No differences. Both versions have the same content.'),
      other.length && same.length ? el('p', { class: 'v-quiet cv-same' }, `Unchanged: ${same.join(', ')}`) : null,
    );
  }

  let pressed = null;
  dialog.addEventListener('pointerdown', (e) => {
    pressed = e.target;
  });
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog && pressed === dialog) dialog.close();
  });
  dialog.addEventListener('keydown', (e) => e.stopPropagation());
  dialog.addEventListener('close', () => {
    turn++;
    fadeAway(dialog);
    if (restore?.isConnected) restore.focus({ preventScroll: true });
  });
  fill(body, quiet('Loading…'));
  document.body.append(dialog);
  showWindow(dialog);
  versionsOf(p, desk).then(
    (got) => {
      if (!dialog.isConnected) return;
      all = got;
      if (all.versions.length < 2) return fill(body, quiet('There’s only one version so far. A comparison needs two.'));
      const two = firstPair(all.versions);
      from = menu('From', two.from);
      to = menu('To', two.to);
      fill(bar, from.node, to.node);
      bar.hidden = false;
      show();
    },
    (e) => dialog.isConnected && fill(body, quiet(saysOf(e), true)),
  );
  return dialog;
}
