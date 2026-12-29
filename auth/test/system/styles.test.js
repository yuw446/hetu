// The desk's styles, written in many files and sent as one (src/system/styles.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { STYLES, joinStyles } from '../../src/system/styles.js';
import { DESK_FILES } from '../../src/system/desk-files.js';
import { bootAuth } from '../helpers.js';

const DESK = new URL('../../desk/', import.meta.url);

test('every style file of the desk is in the list, once, but one that a script asks for when it opens', () => {
  const asked = (dir, f) =>
    fs
      .readdirSync(new URL(`${dir}/`, DESK))
      .some((x) => x.endsWith('.js') && fs.readFileSync(new URL(`${dir}/${x}`, DESK), 'utf8').includes(`'./${f}'`));
  const folders = new Set(STYLES.map((f) => f.split('/')[0])),
    there = [...folders].flatMap(
      (dir) =>
        fs
          .readdirSync(new URL(`${dir}/`, DESK))
          .filter((f) => f.endsWith('.css') && !asked(dir, f))
          .map((f) => `${dir}/${f}`)
          .filter((f) => !['guide/card.css', 'guide/shape.css'].includes(f)), // the page asks for the first by itself, before these, and the second is only for a custom card's page
    );
  assert.deepEqual([...STYLES].sort(), there.sort());
});

test('each is whole by itself, so none changes what the next one says', () => {
  for (const f of STYLES) {
    const css = fs.readFileSync(new URL(f, DESK), 'utf8'),
      bare = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/"[^"\n]*"|'[^'\n]*'/g, '');
    assert.ok(css.endsWith('\n'), f);
    assert.doesNotMatch(bare, /\/\*/, `${f}: a comment isn't closed`);
    let open = 0;
    for (const c of bare) {
      open += (c === '{') - (c === '}');
      assert.ok(open >= 0, f);
    }
    assert.equal(open, 0, f);
  }
});

test('the page gets them as one file, and not one by one', async (t) => {
  const { call } = await bootAuth(t),
    r = await call('/desk/desk.css');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /^text\/css/);
  assert.equal(await r.text(), joinStyles());
  assert.deepEqual(
    STYLES.filter((f) => DESK_FILES[`/desk/${f}`]),
    [],
  );
});

// These go by the window: a mod's canvas, what's hung on something by a script, a visitor's page, a menu.
const BY_WINDOW = [
  '.mod-marks',
  '.hero',
  '.menu',
  '.confirm',
  '.ctx',
  '.dress',
  '.front-panel',
  '.port-note',
  '.wish-panel',
  '.of-spot',
];
test('what floats over the board goes by the board\u2019s room and not by the window (boards/room.css)', () => {
  for (const f of STYLES) {
    const css = fs.readFileSync(new URL(f, DESK), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [, name, rule] of css.matchAll(/([^{}]+)\{([^{}]*position: fixed[^{}]*)\}/g))
      if (!BY_WINDOW.some((x) => name.includes(x)))
        assert.doesNotMatch(
          rule,
          /(left|right|inset):[^;]*50%|100vw/,
          `${f}: ${name.trim()} (var(--board-mid) and var(--board-wide))`,
        );
  }
});
