// Every window and popup of Hetu's own has the shared sizes: a <dialog> by the class connect, a popup by its class in shared/rows.css.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const DESK = path.join(import.meta.dirname, '../../desk');
/** Windows with a look of their own, by class. A new one needs a reason. */
const OWN = {
  search: 'quick search, one large field',
  'note-large': 'a picture from a note at its full size',
};

test('a window has the class that gives it the shared sizes', () => {
  const missed = [];
  let seen = 0;
  for (const f of fs
    .readdirSync(DESK, { recursive: true })
    .filter((f) => f.endsWith('.js') && !/(^|\/)libs\//.test(f))) {
    const text = fs.readFileSync(path.join(DESK, f), 'utf8');
    for (const m of text.matchAll(/\bel\(\s*'dialog'|createElement\('dialog'\)/g)) {
      seen++;
      const words = text
        .slice(m.index, m.index + 300)
        .match(/class(?:Name)?\s*[:=]\s*[`'"]([^`'"]*)/)?.[1]
        .split(/\s+/);
      if (!words?.includes('connect') && !words?.some((w) => OWN[w]))
        missed.push(`${f}: ${words?.join(' ') || 'no class'}. Give it the class connect`);
    }
  }
  assert.ok(seen > 10, `found only ${seen} windows, so the look for them is broken`);
  assert.deepEqual(missed, []);
});

/** Popups with sizes of their own, by class. A new one needs a reason. */
const OWN_POPUPS = {
  panel: 'the + panel, dense in library.css',
  leaf: 'Work chats and how-tos, text to read',
  'load-panel': 'Performance, which has rows with a chart',
};
test('a popup that isn’t a <dialog> has a class that gives it the shared sizes', () => {
  const rows = fs.readFileSync(path.join(DESK, 'shared/rows.css'), 'utf8'),
    sized = [...rows.match(/:is\(([^{]*)\) \{\s*--target/)[1].matchAll(/\.([\w-]+)/g)].map((m) => m[1]);
  const missed = [];
  let seen = 0;
  for (const f of fs
    .readdirSync(DESK, { recursive: true })
    .filter((f) => f.endsWith('.js') && !/(^|\/)libs\//.test(f))) {
    const text = fs.readFileSync(path.join(DESK, f), 'utf8');
    for (const m of text.matchAll(/role: '(?:alert)?dialog'/g)) {
      seen++;
      const words =
        [...text.slice(Math.max(0, m.index - 160), m.index).matchAll(/class: [`']([^`']*)/g)]
          .at(-1)?.[1]
          .split(/\s+/) || [];
      if (!words.some((w) => OWN_POPUPS[w] || sized.includes(w)))
        missed.push(`${f}: ${words.join(' ') || 'no class'}. Name it in shared/rows.css`);
    }
  }
  assert.ok(seen > 10, `found only ${seen} popups, so the look for them is broken`);
  assert.deepEqual(missed, []);
});
