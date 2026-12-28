// The window for packages (src/cards/packages.js): new types of card. What's here, what comes with Hetu, and one opened from a file, each with
// what it adds, what it can use and its code, before it's added.
import { icon } from '../shared/icons.js';
import { colourCss } from './dress.js';
import { save } from '../boards/boardfile.js';
import { choose } from '../boards/file-up.js';
import { portsSaid } from '../cords/patch.js';
import { fadeAway } from '../shared/fading.js';
import { showWindow } from '../shared/typing.js';

const call = async (path = '', method = 'GET', body) => {
  try {
    const r = await fetch(`/desk/api/packages${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    const j = await r.json().catch(() => ({}));
    return { ...j, ok: r.ok, error: r.ok ? '' : j.error || 'That didn’t work. Try again in a moment.' };
  } catch {
    return { ok: false, error: 'You seem to be offline.' };
  }
};
const KIND = { number: 'a number', yes: 'yes or no', text: 'words' };
const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** changed({ packages, made }): one was added or removed. */
export async function openPackages({ el, fill, iconButton, changed, restore }) {
  const first = await call();
  if (!first.ok) return first.error;
  let all = [],
    chosen = '',
    page = null,
    drop = false;
  const mark = (t) => el('span', { class: 'badge', style: { '--accent': colourCss(t.colour) } }, icon(t.icon)),
    quiet = (name) => el('span', { class: 'badge quiet' }, icon(name));
  const list = el('ul', { class: 'share-list' }),
    body = el('div', { class: 'share-page', tabindex: '-1' }),
    said = el('p', { class: 'said', role: 'status' }),
    go = el('button', { type: 'button', class: 'save', onclick: press });
  const say = (t, bad = false) => {
    said.textContent = t;
    said.classList.toggle('bad', bad);
  };
  const from = (p) => (p.ours ? 'Comes with Hetu' : p.file ? 'From a file, not added yet' : 'From a file');
  function took(r) {
    const opened = all.filter((p) => p.file);
    all = [
      ...r.installed.map((p) => ({ ...p, here: true })),
      ...r.ours,
      ...opened.filter((p) => !r.installed.some((x) => x.hash === p.hash)),
    ];
  }
  function rows() {
    fill(
      list,
      all.map((p) =>
        el(
          'li',
          {},
          el(
            'button',
            {
              type: 'button',
              class: 'share-row',
              'aria-current': String(p.hash === chosen),
              onclick: () => show(p.hash),
            },
            quiet(p.here ? 'check' : 'puzzle'),
            el(
              'span',
              { class: 'share-name' },
              el('b', {}, p.name),
              el('small', {}, p.here ? `${from(p)}. Added` : from(p)),
            ),
          ),
        ),
      ),
      el(
        'li',
        {},
        el(
          'button',
          { type: 'button', class: 'share-row', onclick: openFile },
          quiet('folderopen'),
          el('span', { class: 'share-name' }, el('b', {}, 'Open a package from a file…')),
        ),
      ),
    );
  }
  const line = (sign, name, small, right = null) =>
    el(
      'li',
      {},
      sign,
      el('span', { class: 'share-name' }, el('b', {}, name), small ? el('small', {}, small) : null),
      right,
    );
  const section = (name, items, kind = null) =>
    el('section', { class: 'share-set' }, el('h4', {}, name), el('ul', { class: kind }, items));
  const text = (name, t) =>
    el('div', { class: 'share-text' }, el('h4', {}, name), el('pre', { tabindex: '0', 'aria-label': name }, t));
  const fact = (name, value) => (value ? el('div', {}, el('dt', {}, name), el('dd', {}, value)) : null);
  /** One type, whole. */
  function typePage(t) {
    fill(
      body,
      el(
        'header',
        { class: 'share-head' },
        iconButton('back', `Back to ${page.doc.name}`, () => {
          whole();
          body.focus();
        }),
        mark(t),
        el('h3', {}, t.name),
      ),
      el('p', {}, t.about),
      page.hidden.includes(t.id)
        ? el('p', { class: 'share-look bad' }, icon('flag'), el('span', {}, 'Its code has characters you can’t see.'))
        : null,
      el(
        'dl',
        { class: 'share-facts' },
        fact('Takes in', portsSaid(t.inlets)),
        fact('Gives out', portsSaid(t.outlets)),
        fact('Knows about an item', t.item && t.facts.map((f) => `${f.label} (${f.unit || KIND[f.kind]})`).join(', ')),
        fact('Suggested for', t.item && t.fits.length ? `items tagged ${t.fits.join(', ')}` : ''),
      ),
      t.howto ? text('How to use it', t.howto.join('\n')) : null,
      text('Code', t.code.join('\n')),
    );
    body.scrollTop = 0;
  }
  function whole() {
    const { doc, ours, here, same, hidden } = page,
      takes = doc.types.filter((t) => t.item);
    fill(
      body,
      el(
        'header',
        { class: 'share-head' },
        el('h3', {}, doc.name),
        el(
          'small',
          {},
          [
            `Release ${doc.release}`,
            ours ? 'comes with Hetu' : doc.by ? `made by ${doc.by}, it says` : 'it doesn’t say who made it',
          ].join(', '),
        ),
      ),
      doc.about ? el('p', { class: 'share-about' }, doc.about) : null,
      same
        ? el(
            'p',
            { class: 'share-look' },
            icon('flag'),
            el(
              'span',
              {},
              ours
                ? 'You have another package with this name. Its cards stay as they are, so add new ones to get what’s in this one.'
                : 'You have another package that calls itself the same. This one doesn’t replace it, and nothing shows that both have one maker.',
            ),
          )
        : null,
      hidden.length
        ? el(
            'p',
            { class: 'share-look bad' },
            icon('flag'),
            el('span', {}, 'Some of its code has characters you can’t see.'),
          )
        : null,
      section(
        'New types of card',
        doc.types.map((t) =>
          line(
            mark(t),
            t.name,
            t.about,
            iconButton('code', `Read the code of ${t.name}`, () => {
              typePage(t);
              body.focus();
            }),
          ),
        ),
        'share-types',
      ),
      section('What it can use', [
        takes.length
          ? line(
              quiet('box'),
              'One item from Invento for each card',
              'You choose which. From then on, agents can’t read that card.',
            )
          : null,
        line(
          quiet('shield'),
          'No websites and no keys',
          'Its cards can’t ask for any. What they give out goes only where you plug it in.',
        ),
        ours ? null : line(quiet('hand'), 'Someone else’s code', 'Sealed off. Each type asks before it first runs.'),
      ]),
      el(
        'div',
        { class: 'share-set' },
        el(
          'button',
          {
            type: 'button',
            class: 'plain',
            onclick: () =>
              save(
                `${
                  doc.name
                    .toLowerCase()
                    .replace(/[^\p{L}\p{N}]+/gu, '-')
                    .replace(/^-+|-+$/g, '') || 'package'
                }.hetu-package.json`,
                `${JSON.stringify(doc, null, 2)}\n`,
              ),
          },
          icon('download'),
          'Save as a file',
        ),
      ),
    );
    go.hidden = false;
    go.disabled = false;
    go.textContent = here ? 'Remove' : `Add ${count(doc.types.length, 'type')}`;
    go.classList.toggle('quiet', here);
    drop = false;
    body.scrollTop = 0;
  }
  async function show(hash, note = '') {
    chosen = hash;
    rows();
    go.hidden = true;
    const p = all.find((x) => x.hash === hash),
      r = p.whole || (await call(`/${hash}`));
    if (chosen !== hash) return;
    if (!r.ok) return say(r.error, true);
    page = { ...r, here: !!p.here };
    whole();
    say(note || (p.here ? '' : 'It never updates by itself.'));
  }
  async function openFile() {
    say('');
    const f = await choose('a package');
    if (!f) return;
    const r = f.error ? { error: f.error } : await call(`/file/${f.id}`);
    if (!r.ok) return say(r.error, true);
    if (!all.some((p) => p.hash === r.hash))
      all.push({ hash: r.hash, name: r.doc.name, types: r.doc.types, file: f.id, whole: r });
    show(r.hash);
  }
  async function press() {
    const p = all.find((x) => x.hash === chosen);
    if (p.here && !drop) {
      drop = true;
      go.textContent = 'Remove it';
      return say('Its cards stay on your boards, without their items. What you wrote about an item is kept.');
    }
    go.disabled = true;
    say(p.here ? 'Removing it…' : 'Adding it…');
    const r = p.here
      ? await call(`/${p.hash}`, 'DELETE')
      : p.file
        ? await call(`/file/${p.file}`, 'POST', { hash: p.hash })
        : await call(`/${p.hash}`, 'POST');
    go.disabled = false;
    if (!r.ok) return say(r.error, true);
    changed(r);
    const now = await call();
    if (now.ok) took(now);
    if (!dialog.open) return;
    if (!all.some((x) => x.hash === p.hash)) all.push({ ...p, here: false, whole: undefined, file: undefined });
    const note = p.here ? 'Removed.' : `Added. Find ${p.types.length === 1 ? 'it' : 'them'} under +.`;
    if (p.here && !p.ours) {
      all = all.filter((x) => x.hash !== p.hash);
      return all.length ? show(all[0].hash, note) : rows();
    }
    show(p.hash, note);
  }
  const dialog = el(
    'dialog',
    { class: 'connect settings share packages', 'aria-labelledby': 'packages-title' },
    el(
      'div',
      { class: 'share-body' },
      el(
        'header',
        {},
        el('h2', { id: 'packages-title' }, 'Packages of cards'),
        iconButton('close', 'Close', () => dialog.close()),
      ),
      el('div', { class: 'share-main' }, el('div', { class: 'share-side' }, list), body),
      el('footer', {}, said, go),
    ),
  );
  let pressed = null;
  dialog.addEventListener('pointerdown', (e) => {
    pressed = e.target;
  });
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog && pressed === dialog) dialog.close();
  });
  dialog.addEventListener('keydown', (e) => e.stopPropagation()); // the board's own keys stay out of it
  dialog.addEventListener('close', () => {
    fadeAway(dialog);
    if (restore?.isConnected) restore.focus({ preventScroll: true });
  });
  took(first);
  document.body.append(dialog);
  showWindow(dialog);
  if (all.length) await show(all[0].hash);
  else {
    rows();
    go.hidden = true;
  }
  return '';
}
