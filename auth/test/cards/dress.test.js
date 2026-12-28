import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CARD_ICONS, COLOURS, dressOf, foundBy, isIcon, typeIcon, TYPE_ICONS } from '../../desk/cards/dress.js';
import { LOOK_COLOURS } from '../../desk/custom/looks.js';
import { deskText } from '../source.js';
import { ICONS } from '../../desk/shared/icons.js';
import { ICON_GROUPS } from '../../desk/shared/icon-names.js';
import { ICON_WORDS, MORE_ICONS } from '../../desk/shared/more-icons.js';
import { keepLook, LAYOUT_VERSION, migrate } from '../../desk/boards/layout.js';
import { BOARD_TOOLS } from '../../../src/boards.js';

const light = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [x, y] = [light(a), light(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

test('every icon a card can have is drawn, and each type of card has its own', () => {
  for (const n of CARD_ICONS) assert.ok(!!ICONS[n] !== !!MORE_ICONS[n], `${n} has one drawing`);
  assert.equal(new Set(CARD_ICONS).size, CARD_ICONS.length);
  assert.deepEqual(
    Object.keys(MORE_ICONS).filter((n) => !isIcon(n)),
    [],
  );
  for (const n of Object.values(TYPE_ICONS)) assert.ok(isIcon(n), `${n}: add it to libs/icons/list.txt`);
  const desk = deskText('kinds.js');
  const types = [...desk.match(/const LABELS = \{([^}]*)\}/)[1].matchAll(/(\w+):/g)]
    .map((m) => m[1])
    .filter((t) => t !== 'hetu');
  const icons = types.map(typeIcon);
  assert.ok(types.length > 25);
  assert.equal(new Set(icons).size, icons.length, icons.filter((x, i) => icons.indexOf(x) !== i).join());
  assert.ok(!icons.includes('board'), types.filter((t) => typeIcon(t) === 'board').join());
  assert.equal(typeIcon('invento_staging'), typeIcon('invento'));
});
test('every colour stands out in light and in dark, and marks drawn on it do too', () => {
  for (const [name, [day, night]] of Object.entries(COLOURS)) {
    assert.ok(contrast(day, '#ffffff') >= 4.5, `${name}, light: ${contrast(day, '#ffffff')}`);
    assert.ok(contrast(night, '#1b1a16') >= 4.5, `${name}, dark: ${contrast(night, '#1b1a16')}`);
  }
});
test('a board keeps an icon and a colour from the sets, and nothing else', () => {
  const [a, b] = migrate({
    v: 10,
    panes: [
      { id: 'a', app: 'mic', icon: 'star', colour: 'teal' },
      { id: 'b', app: 'mic', icon: 'unicorn', colour: '#f00' },
    ],
  }).panes;
  assert.deepEqual([a.icon, a.colour], ['star', 'teal']);
  assert.ok(!('icon' in b) && !('colour' in b));
  assert.deepEqual(dressOf({ colour: 'constructor' }), {});
});
test('an icon is found by its name, its group and what else people call it', () => {
  const find = (typed) =>
    Object.entries(ICON_GROUPS).flatMap(([g, l]) => l.filter((n) => foundBy(typed, n, g, ICON_WORDS[n])));
  assert.ok(find('lamp').includes('desk-lamp'));
  assert.ok(find('Desk la').includes('desk-lamp'));
  assert.ok(find('plant').includes('leaf'));
  assert.ok(find('bicycle').includes('bike'));
  assert.deepEqual(
    find('animals'),
    ICON_GROUPS.Animals.filter((n) => find('animals').includes(n)),
  );
  assert.ok(find('animals').length >= ICON_GROUPS.Animals.length);
  assert.deepEqual(find('zzzz'), []);
  assert.equal(find(' ').length, Object.values(ICON_GROUPS).flat().length);
});
test('a page from before the many icons doesn’t take one off a card or a board', () => {
  const card = (icon) => ({ id: 'a', app: 'mic', x: 0, y: 0, w: 312, h: 312, ...(icon ? { icon } : {}) }),
    stored = migrate({ v: LAYOUT_VERSION, icon: 'rocket', panes: [card('leaf')] });
  const after = (v, board, icon) => {
    const l = migrate(keepLook({ v, ...(board ? { icon: board } : {}), panes: [card(icon)] }, stored));
    return [l.icon, l.panes[0].icon];
  };
  assert.deepEqual(after(53), ['rocket', 'leaf']);
  assert.deepEqual(after(53, 'star', 'heart'), ['star', 'heart'], 'one chosen there counts');
  assert.deepEqual(after(20), ['rocket', 'leaf']);
  assert.deepEqual(after(LAYOUT_VERSION), [undefined, undefined], 'this one can take it off');
});
test('agents are offered the same colours', () => {
  const { colour } = BOARD_TOOLS.find((t) => t.name === 'board_card_look').inputSchema.properties;
  assert.deepEqual(colour.enum, ['default', ...Object.keys(COLOURS)]);
});

test('what’s on a main button can be read in every board colour, light and dark', () => {
  const css = fs.readFileSync(new URL('../../desk/guide/card.css', import.meta.url), 'utf8'),
    surface = [...new Set([...css.matchAll(/--surface: (#[0-9a-f]{6})/g)].map((m) => m[1]))];
  const light = (hex) => {
    const [r, g, b] = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  assert.equal(surface.length, 2);
  for (const [name, both] of Object.entries(COLOURS))
    both.forEach((c, i) => {
      const [a, b] = [light(c), light(surface[i])].sort((x, y) => y - x);
      assert.ok((a + 0.05) / (b + 0.05) >= 4.5, `${name}, ${i ? 'dark' : 'light'}`);
    });
});
test('a page from before boards had a look keeps the one the board has', () => {
  const stored = migrate({ icon: 'star', colour: 'teal' }),
    look = (l) => [l.icon, l.colour];
  assert.deepEqual(
    look(migrate(keepLook({ v: 12, panes: [] }, stored))),
    ['star', 'teal'],
    'an older page doesn’t send it',
  );
  assert.deepEqual(
    look(migrate(keepLook({ v: 13, colour: 'pink' }, stored))),
    [undefined, 'pink'],
    'a newer one can take it off',
  );
  assert.deepEqual(look(migrate(keepLook({ v: 12 }, undefined))), [undefined, undefined], 'a new board has none');
  const card = { id: 'a', app: 'ai', x: 0, y: 0, w: 360, h: 408 },
    set = { v: 13, panes: [{ ...card, who: 'openai', model: 'gpt-6-luna' }] },
    whose = (l) => [l.panes[0].who, l.panes[0].model];
  assert.deepEqual(
    whose(migrate(keepLook({ v: 12, panes: [card] }, set))),
    ['openai', 'gpt-6-luna'],
    'an older page doesn’t send a card’s words to another AI',
  );
  assert.deepEqual(
    whose(migrate(keepLook({ v: 13, panes: [card] }, set))),
    [undefined, undefined],
    'a newer one can go back to Claude',
  );
});
test('without a colour of its own a board has the orange cards can have, wherever that is written', () => {
  const read = (f) => fs.readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8'),
    [day, night] = COLOURS.orange;
  assert.deepEqual(LOOK_COLOURS['--theme'], [day, night]);
  for (const [f, times] of [
    ['desk/guide/card.css', [day, night, night]],
    ['src/people/terms.js', [day, night]],
  ])
    assert.deepEqual(
      [...read(f).matchAll(/--theme: ?(#[0-9a-f]{6})/g)].map((m) => m[1]),
      times,
      f,
    );
});
