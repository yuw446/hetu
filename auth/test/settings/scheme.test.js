import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { frameName, makeScheme, readName, underScheme } from '../../desk/settings/scheme.js';
import { framePage } from '../../src/custom/made.js';
import { STYLES } from '../../src/system/styles.js';
import { deskText, flatCss } from '../source.js';

const DARK = '(prefers-color-scheme: dark)',
  LIGHT = '(prefers-color-scheme: light)';
/** A browser on a device that's dark or light. */
function device(dark) {
  const lists = new Set();
  const answers = (q) =>
    q.split(/\s+and\s+/).every((x) => (x === DARK ? dark : x === LIGHT ? !dark : x === '(min-width: 0px)'));
  return {
    matchMedia: (q) => {
      const l = Object.assign(new EventTarget(), { media: q });
      Object.defineProperty(l, 'matches', { get: () => answers(q) });
      lists.add(l);
      return l;
    },
    turn(to) {
      dark = to;
      for (const l of lists) l.dispatchEvent(new Event('change'));
    },
  };
}

test('a chosen theme answers in place of the device', () => {
  assert.equal(underScheme(`screen and (PREFERS-COLOR-SCHEME:dark)`, 'dark'), 'screen and (min-width: 0px)');
  assert.equal(underScheme(LIGHT, 'dark'), '(max-width: 0px)');
  assert.equal(underScheme(DARK, ''), DARK);

  const win = device(false),
    scheme = makeScheme(win),
    night = scheme.matchMedia(DARK),
    heard = [];
  night.addEventListener('change', (e) => heard.push(e.matches));
  night.onchange = (e) => heard.push(`on ${e.matches}`);
  assert.equal(night.matches, false);
  scheme.set('dark');
  assert.equal(night.matches, true);
  assert.equal(night.media, DARK);
  assert.equal(scheme.matchMedia(LIGHT).matches, false);
  assert.deepEqual(heard.splice(0), [true, 'on true']);
  win.turn(true);
  win.turn(false);
  assert.deepEqual(heard, [], 'the device changes nothing now');
  scheme.set('');
  assert.deepEqual(heard.splice(0), [false, 'on false']);
  win.turn(true);
  assert.deepEqual(heard, [true, 'on true'], 'and again once it’s System');
  assert.equal(scheme.matchMedia(DARK), night, 'asked in every frame, it’s made once');
  scheme.set('blue');
  assert.equal(scheme.now, '');
});

test('a card’s frame gets the theme with what the card saved', () => {
  for (const state of [null, { a: 'dark:1' }, 'dark:{}'])
    for (const scheme of ['', 'light', 'dark']) {
      const r = readName(frameName(state, scheme));
      assert.equal(r.scheme, scheme);
      assert.deepEqual(JSON.parse(r.state), state);
    }
  assert.deepEqual(readName(''), { scheme: '', state: '' });
  for (const f of ['made.js', 'mods.js', 'tryout.js'])
    assert.doesNotMatch(deskText(f), /\bname(?::| =) JSON\.stringify/, `${f}: name a card’s frame with frameName`);
  for (const kind of ['part', 'page', 'react']) assert.match(framePage('x', kind), /const SCHEME = \(\(\) =>/);
});

test('the desk’s own styles follow the theme, not only the device', () => {
  const read = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8');
  const card = flatCss(read('../../desk/guide/card.css')),
    [, device] =
      /@media \(prefers-color-scheme: dark\) \{\n:root:where\(:not\(\[data-scheme="light"\]\)\) (\{[^}]*\})/.exec(card),
    [, chosen] = /^:root:where\(\[data-scheme="dark"\]\) (\{ --[^}]*\})/m.exec(card);
  assert.equal(device, chosen);
  for (const f of [
    ...STYLES.map((f) => `../../desk/${f}`),
    '../../desk/open.css',
    '../../src/system/loading.js',
    '../../src/people/core.js',
  ])
    assert.ok(!read(f).includes('prefers-color-scheme'), `${f}: write it with light-dark()`);
});
