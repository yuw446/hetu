// The fifth round of parts taken out of desk.js, each used on a desk in a real browser: the icons and colours of boards, stacks, choosing cards,
// the order cards run in, the phone's column, files, sounds, wishes and loading. The rounds before are in the files beside this one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, drag, middle, tab, until } from './use.js';

const slider = (id, x, y) => ({ id, app: 'slider', value: 0.2, x, y, w: 288, h: 168 });
const MAIN = ['first', 'First', { panes: [slider('one', 0, 0), slider('two', 0, 240)] }];
const OTHER = ['other', 'Other', { panes: [slider('there', 0, 0)] }];
const title = (page, id) => card(page, id).locator('.pane-bar .title').first();
async function opened(t, boards = [MAIN, OTHER], more = {}) {
  const got = await openDesk(t, boards, more);
  await tab(got.page, boards[0][0]).click();
  await card(got.page, boards[0][2].panes[0].id).waitFor();
  await got.page.waitForTimeout(500); // the board has come in
  return { ...got, layout: async () => (await got.saved(boards[0][0])).layout };
}
async function pick(page, at, ...lines) {
  await at.click({ button: 'right', force: true });
  for (const name of lines) await page.locator('.ctx [role^="menuitem"]').filter({ hasText: name }).last().click();
}

/** Answer the desk's own request for its state with something added, and open the desk again. */
async function withState(page, more) {
  await page.route('**/desk/api/state*', async (route) => {
    const r = await route.fetch(),
      state = await r.json();
    await route.fulfill({ response: r, json: { ...state, ...more(state) } });
  });
  await page.reload();
}

test('a board gets a colour, which goes for the whole page (boards/dressing.js)', async (t) => {
  const { page, errors, layout } = await opened(t);
  await pick(page, tab(page, 'first'), 'Settings', 'Icon and colour…');
  await page.locator('.dress').getByRole('radio', { name: 'Teal', exact: true }).click();
  await page.locator('.dress').getByRole('radio', { name: 'Robot', exact: true }).click();
  const kept = await until('it’s kept', layout, (l) => l.icon && l.colour);
  assert.equal(kept.colour, 'teal');
  await until(
    'and the page has it',
    () => page.evaluate(() => document.documentElement.style.getPropertyValue('--theme')),
    (x) => x.startsWith('#'),
  );
  assert.deepEqual(errors, []);
});

test('cards are chosen with a box drawn across them, and let go (boards/selecting.js)', async (t) => {
  const { page, errors } = await opened(t);
  const a = await card(page, 'one').boundingBox(),
    b = await card(page, 'two').boundingBox();
  await page.keyboard.down('Shift');
  await drag(page, { x: b.x + b.width + 60, y: b.y + b.height + 60 }, { x: a.x + 20, y: a.y + 20 });
  await page.keyboard.up('Shift');
  const chosen = () => page.locator('.pane.chosen').count();
  await until('both are chosen', chosen, (n) => n === 2);
  assert.match(await page.locator('.picked-fold').first().locator('..').textContent(), /2 cards/);
  await page.getByRole('button', { name: 'Choose none' }).click();
  await until('and none', chosen, (n) => n === 0);
  assert.deepEqual(errors, []);
});

test('far away a box chooses shapes too, and Shift and a press chooses one (boards/selecting.js, boards/far.js)', async (t) => {
  // So wide that its groups show before the other boards do.
  const filter = { id: 'three', app: 'filter', filter: { kind: 'hue', amount: 0.4 }, x: 5000, y: 0, w: 336, h: 288 };
  const panes = [slider('one', 0, 0), slider('two', 0, 2400), filter],
    cables = [{ from: 'one', out: 'level', to: 'three', in: 'amount' }];
  const { page, errors } = await opened(t, [['first', 'First', { panes, cables }], OTHER]);
  const shape = (id) => page.locator(`.far-shapes [data-far="${id}"]`),
    chosen = () =>
      page.locator('.pane.chosen').evaluateAll((all) =>
        all
          .map((n) => n.dataset.id)
          .sort()
          .join(),
      ),
    camera = () => page.locator('.far').evaluate((n) => n.style.transform),
    boxes = () => page.locator('.far-picks rect').count();
  const zoomOut = async (level) => {
    const at = () => page.locator('.far').getAttribute('data-level');
    for (let i = 0; i < 12 && (await at()) !== level; i++) {
      await page.keyboard.press('-');
      await page.waitForTimeout(150);
    }
    await until(`level ${level}`, at, (x) => x === level);
    await page.waitForTimeout(500); // it glides there
  };
  /** From on the shape of Two to beyond the one of One. */
  const across = async () => {
    const a = await shape('one').boundingBox(),
      b = await middle(shape('two'));
    return [b, { x: a.x - 15, y: a.y - 15 }];
  };
  await page.locator('.zoom [aria-label="Show everything"]').evaluate((n) => n.click());
  await zoomOut('1');
  const was = await camera();
  await page.keyboard.down('Shift');
  await drag(page, ...(await across()));
  await until('the two it touches', chosen, (x) => x === 'one,two');
  assert.equal(await camera(), was, 'the view stays');
  assert.equal(await page.locator('.select-box:not(.fading)').count(), 0);
  assert.equal(await page.locator('.far-card.chosen').count(), 2);
  await shape('one').click();
  await until('one is let go', chosen, (x) => x === 'two');
  await shape('one').click();
  await until('and chosen again', chosen, (x) => x === 'one,two');
  await page.keyboard.up('Shift');
  await shape('one').click({ button: 'right' });
  await page.locator('.ctx [role^="menuitem"]').filter({ hasText: 'Stack these 2' }).waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await chosen(), 'one,two');

  await zoomOut('2');
  assert.equal(await boxes(), 2, 'boxes on the groups');
  await page.getByRole('button', { name: 'Choose none' }).click();
  await until('none', chosen, (x) => x === '');
  assert.equal(await boxes(), 0);
  await page.keyboard.down('Shift');
  await drag(page, ...(await across()));
  await until('the cards in the box, not all of a group', chosen, (x) => x === 'one,two');
  const three = await middle(shape('three'));
  await page.mouse.click(three.x, three.y);
  await until('a press takes the whole group', chosen, (x) => x === 'one,three,two');
  await page.mouse.click(three.x, three.y);
  await until('and lets go of it', chosen, (x) => x === 'two');
  await page.keyboard.up('Shift');

  const now = await camera();
  await drag(page, { x: three.x, y: three.y + 120 }, { x: three.x - 60, y: three.y + 160 });
  assert.equal(await chosen(), '', 'a plain drag chooses none');
  assert.notEqual(await camera(), now, 'and moves the view');
  assert.deepEqual(errors, []);
});

test('a stack says what’s in it, and shows on its front what’s chosen (boards/stacking.js)', async (t) => {
  const stack = { id: 'pile', app: 'folder', name: 'Pile', x: 480, y: 0, w: 360, h: 288 };
  const panes = [stack, ...MAIN[2].panes.map((p) => ({ ...p, folder: 'pile' }))];
  const { page, errors, layout } = await opened(t, [['piles', 'Piles', { panes }]]);
  const pile = card(page, 'pile');
  assert.equal(await pile.locator('.host').first().textContent(), '2 cards');
  assert.equal(await pile.locator('.folder-list li').count(), 2);
  await pick(page, title(page, 'pile'), 'View', 'Choose what shows…');
  await page.locator('.front-panel').getByRole('checkbox', { name: 'Slider', exact: true }).last().click();
  const { front } = await until(
    'it’s kept',
    async () => (await layout()).panes.find((p) => p.id === 'pile'),
    (p) => p.front,
  );
  assert.deepEqual(
    front.flatMap((row) => row.pieces.map((x) => x.card)),
    ['one', 'two'],
  );
  assert.deepEqual(errors, []);
});

test('cards that run say in which order (boards/running.js)', async (t) => {
  const ask = (id, x) => ({ id, app: 'ai', x, y: 0, w: 360, h: 408 });
  const layout = {
    panes: [{ id: 'go', app: 'button', x: 0, y: 0, w: 360, h: 192 }, ask('a', 480), ask('b', 960)],
    cables: [
      { from: 'go', out: 'bang', to: 'a', in: 'bang' },
      { from: 'a', out: 'text', to: 'b', in: 'text' },
    ],
  };
  const { page, errors } = await opened(t, [['chain', 'Chain', layout]]);
  const step = (id) => card(page, id).locator('.step-no').textContent();
  assert.equal(await step('a'), '1');
  assert.equal(await step('b'), '2');
  assert.deepEqual(errors, []);
});

test('on a phone the cards are in one column, and one of them fills the screen (boards/column.js)', async (t) => {
  const { page, errors } = await opened(t, [MAIN, OTHER]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(700);
  const one = await card(page, 'one').boundingBox(),
    two = await card(page, 'two').boundingBox();
  assert.equal(one.x, two.x);
  assert.ok(two.y >= one.y + one.height, 'one under the other');
  await card(page, 'one').locator('[data-icon="expand"]').first().click({ force: true });
  await until(
    'it fills the screen',
    () => card(page, 'one').boundingBox(),
    (b) => b.width === 390 && b.height === 844,
  );
  assert.deepEqual(errors, []);
});

test('a file let go over the board gets a card (cards/dropping.js)', async (t) => {
  const { page, errors, layout } = await opened(t);
  await withState(page, () => ({ notes: true }));
  await card(page, 'one').waitFor();
  await page.waitForTimeout(500);
  const files = await page.evaluateHandle(() => {
    const d = new DataTransfer();
    d.items.add(new File(['Hello from a file'], 'hello.txt', { type: 'text/plain' }));
    return d;
  });
  const at = { clientX: 900, clientY: 400, dataTransfer: files };
  for (const type of ['dragenter', 'dragover', 'drop']) await page.locator('.stage').dispatchEvent(type, at);
  const { id } = await until(
    'it’s on the board',
    async () => (await layout()).panes.find((p) => p.app === 'file'),
    (p) => p,
  );
  await until(
    'and shows',
    () => card(page, id).textContent(),
    (x) => x.includes('hello.txt'),
  );
  assert.deepEqual(errors, []);
});

test('text goes along a cord from one card to the next (cords/flowing.js)', async (t) => {
  const layout = {
    panes: [
      { id: 'look', app: 'style', x: 0, y: 0, w: 360, h: 480 },
      { id: 'ask', app: 'ai', x: 480, y: 0, w: 480, h: 432 },
    ],
    cables: [{ from: 'look', out: 'text', to: 'ask', in: 'prompt' }],
  };
  const { page, errors } = await opened(t, [['texts', 'Texts', layout]]);
  const area = card(page, 'look').locator('textarea').first();
  await area.fill('Soft watercolour');
  await until(
    'it’s the prompt',
    () => card(page, 'ask').innerText(),
    (x) => x.includes('Soft watercolour'),
  );
  assert.deepEqual(errors, []);
});

test('Desk events rest until developer mode is on, and then hear what’s done (cards/acting.js)', async (t) => {
  const does = { id: 'does', app: 'act', does: 'theme', x: 960, y: 0, w: 300, h: 240 };
  const hears = { id: 'hears', app: 'happen', when: 'close', x: 480, y: 0, w: 300, h: 240 };
  const { page, errors } = await opened(t, [
    [
      'first',
      'First',
      { panes: [slider('one', 0, 0), hears, does], cables: [{ from: 'hears', out: 'trigger', to: 'does', in: 'do' }] },
    ],
  ]);
  await until(
    'it rests',
    () => card(page, 'hears').innerText(),
    (x) => x.includes('Needs Developer mode'),
  );
  await withState(page, (s) => ({ settings: { ...s.settings, dev: true } }));
  await card(page, 'hears').waitFor();
  await until(
    'it’s awake',
    () => card(page, 'hears').innerText(),
    (x) => x.includes('Closing a card') && !x.includes('Needs Developer mode'), // its script is there too, which draws that list
  );
  const theme = () => page.evaluate(() => getComputedStyle(document.documentElement).colorScheme),
    was = await theme();
  await title(page, 'one').click({ force: true });
  await card(page, 'one').locator('[data-act="close"]').first().click({ force: true });
  await until(
    'it heard that',
    async () => {
      await page.keyboard.press('Shift'); // on a busy computer the card closes later than a press counts as by hand (shared/hand.js)
      return card(page, 'hears').innerText();
    },
    (x) => x.includes('Went off'),
  );
  await until('and the theme changes, as the Desk action says', theme, (x) => x !== was);
  assert.deepEqual(errors, []);
});

test('closing a card makes a sound (sound/sounding.js)', async (t) => {
  const { page, errors } = await opened(t);
  await page.evaluate(() => {
    window.started = 0;
    const play = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...a) {
      window.started++;
      return play.apply(this, a);
    };
  });
  await title(page, 'one').click({ force: true });
  await page.waitForTimeout(300);
  const before = await page.evaluate(() => window.started);
  await card(page, 'one').locator('[data-act="close"]').first().click({ force: true });
  await until(
    'it’s heard',
    () => page.evaluate(() => window.started),
    (n) => n > before,
  );
  assert.deepEqual(errors, []);
});

test('the menus of a board stay short, on its tab, on its empty space and under the gear, with the rest in the same groups (boards/board-menu.js)', async (t) => {
  const { page, errors } = await opened(t);
  await withState(page, (s) => ({ owner: true, site: 'hetu.example', settings: { ...s.settings, canDev: true } }));
  await tab(page, 'first').click();
  await card(page, 'one').waitFor();
  await page.waitForTimeout(500);
  const lines = (n) =>
      page
        .locator('.ctx:not(.fading)')
        .nth(n)
        .locator('.ctx-item > span:not(.ctx-gap, .ctx-more, .ctx-key)')
        .allInnerTexts(),
    GROUPS = ['Settings', 'Share', 'More'],
    all = {};
  for (const [name, open] of [
    ['tab', () => tab(page, 'first').click({ button: 'right' })],
    ['space', () => page.mouse.click(760, 500, { button: 'right' })],
    ['gear', () => page.getByRole('button', { name: 'Board settings' }).click()],
  ]) {
    await open();
    const top = await lines(0),
      groups = GROUPS.slice(name === 'gear' ? 1 : 0); // the gear's has the settings on its first level
    assert.ok(top.length <= 12, `${name}: ${top.join(', ')}`);
    assert.deepEqual(
      top.filter((x) => GROUPS.includes(x)),
      groups,
      name,
    );
    all[name] = top;
    for (const group of [...groups, ...(name === 'space' ? ['View'] : [])]) {
      await page.locator('.ctx:not(.fading)').first().getByRole('menuitem', { name: group, exact: true }).click();
      all[name] = all[name].concat(await lines(1));
    }
    await page.keyboard.press('Escape');
  }
  const every = ['Rename…', 'Icon and colour…', 'Who runs its AI…', 'Run in background', 'Group'].concat(
    ['Copy the board’s link', 'Open in a new browser tab', 'Export…', 'Put on a website…'],
    ['Play mode', 'Delete board…'],
  );
  for (const name of ['tab', 'space', 'gear'])
    for (const x of every) assert.equal(all[name].filter((y) => y === x).length, 1, `${name}: ${x}`);
  for (const x of ['New board', 'Feedback…', 'Report…']) assert.ok(all.tab.includes(x) && all.space.includes(x), x);
  for (const x of ['Open an app…', 'Tidy up…', 'Show everything', 'Back to 100%', 'Access…', 'Closed cards…'])
    assert.ok(all.space.includes(x), x);
  for (const x of ['Access…', 'Closed cards…', 'Board version history…', 'Performance', 'Settings for all boards…'])
    assert.ok(all.gear.includes(x), x);
  assert.deepEqual(errors, []);
});

test('a wish is left on the board, and is there after a reload (agents/wishing.js)', async (t) => {
  const { page, errors } = await opened(t);
  await page.mouse.click(1000, 600, { button: 'right' });
  await page.locator('.ctx [role^="menuitem"]').filter({ hasText: 'Add a work order here…' }).click();
  await page.getByLabel('What should be done').fill('A clock that shows the moon');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const there = () => page.locator('.world').getByText('A clock that shows the moon').count();
  await until('it’s there', there, (n) => n === 1);
  await page.reload();
  await until('and after a reload', there, (n) => n === 1);
  assert.deepEqual(errors, []);
});

test('an agent hears which card is chosen (agents/serving.js)', async (t) => {
  const { page, errors, agent } = await opened(t, [MAIN, OTHER], { ai: true });
  await title(page, 'two').click({ modifiers: ['Shift'], force: true });
  await until(
    'it’s told',
    async () => JSON.stringify(await agent('board_selected', {})),
    (x) => x.includes('two'),
  );
  assert.deepEqual(errors, []);
});

test('a card being changed says who’s at it and who waits, and so does the list of AIs (agents/at-work.js)', async (t) => {
  const { page, errors, agent } = await opened(t, [MAIN, OTHER], { ai: 2 });
  const it = await agent('artifact_make', { about: 'Dial', name: 'Dial', code: '<p>Dial</p>', board: 'First' }),
    { artifact } = it;
  assert.ok(artifact, JSON.stringify(it));
  await agent('artifact_get', { artifact, for: 'change', doing: 'adding a chart' });
  assert.match((await agent('artifact_get', { artifact, for: 'change' }, 1)).about_mark, /number 1 in line/);
  const tag = page.locator('.agent-tag');
  await until(
    'the ring says so',
    async () => ((await tag.count()) ? tag.innerText() : ''),
    (x) => /adding a chart/.test(x) && /1 waiting/.test(x),
  );
  await page.locator('.who-face.agent').first().click();
  await page.getByRole('button', { name: 'All AIs' }).click();
  const row = page.locator('.at-work li');
  assert.equal(await row.count(), 1);
  assert.match(await row.innerText(), /Dial[^]*“adding a chart”[^]*Next: “Codex”/);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/list.png` });
  await page.locator('.agent-tag button').click();
  await until(
    'the cross ends the turn',
    () => page.locator('.at-work').isHidden(),
    (x) => x,
  );
  assert.doesNotMatch((await agent('artifact_get', { artifact, for: 'change' }, 1)).about_mark || '', /in line/);
  assert.deepEqual(errors, []);
});

test('a piece of work is undone in the list, and everything is stopped until it may go on (agents/done-lately.js, src/agents/halt.js)', async (t) => {
  const { page, errors, agent } = await opened(t, [MAIN, OTHER], { ai: 2 });
  const shot = async (name) => {
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  };
  const outlets = [{ name: 'out', type: 'number' }],
    dial = await agent('artifact_make', { about: 'Dial', name: 'Dial', code: '<p>Dial</p>', board: 'First', outlets }),
    show = await agent('artifact_make', {
      about: 'Show',
      name: 'Show',
      code: '<p>Show</p>',
      board: 'First',
      inlets: [{ name: 'x', type: 'number' }],
      cords: [{ from: dial.card, out: 'out', to: 'this', in: 'x' }],
    });
  assert.ok(show.card, JSON.stringify(show));
  const changed = await agent('artifact_update', {
    artifact: dial.artifact,
    from_version: 1,
    code: '<p>Dial two</p>',
    outlets: [{ name: 'level', type: 'number' }],
  });
  assert.equal(changed.version, 2, JSON.stringify(changed));
  await page.locator('.who-face.agent').first().click();
  await page.getByRole('button', { name: 'All AIs' }).click();
  const lately = page.locator('.done-lately');
  await lately.getByRole('button', { name: 'Undo', exact: true }).click();
  assert.match(await lately.innerText(), /Dial[^]*Back to version 1/);
  await shot('undo');
  await lately.getByRole('button', { name: 'Undo these' }).click();
  await until(
    'it went back, with its cord',
    () => lately.innerText(),
    (x) => /Dial went back\. 1 cord plugged in again\./.test(x) && /Undone/.test(x),
  );
  await page.getByRole('button', { name: 'Stop everything' }).click();
  const held = page.locator('.halt-pill.held');
  await held.waitFor();
  await page.locator('.ai-foot').getByRole('button', { name: 'Let it go on' }).waitFor();
  await shot('stopped');
  await page.reload();
  await held.waitFor();
  await shot('held');
  assert.deepEqual(errors, []);
});

test('of more than three pieces of work the newest three show, and the rest at a press (agents/done-lately.js)', async (t) => {
  const { page, errors, agent } = await opened(t, [MAIN, OTHER], { ai: 2 });
  for (const name of ['One', 'Two', 'Three', 'Four', 'Five']) {
    const { artifact } = await agent('artifact_make', { about: name, name, code: `<p>${name}</p>`, board: 'First' });
    await agent('artifact_update', { artifact, from_version: 1, code: `<p>${name} again</p>` });
  }
  await page.locator('.who-face.agent').first().click();
  await page.getByRole('button', { name: 'All AIs' }).click();
  const lately = page.locator('.done-lately'),
    names = () => lately.locator('li:visible > .name').allInnerTexts(),
    shot = async (name) => {
      if (process.env.SHOTS) await page.waitForTimeout(400);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
    };
  await until('three show', names, (x) => x.join() === 'Five,Four,Three');
  await shot('folded');
  await lately.getByRole('button', { name: '2 more' }).click();
  await until('all show', names, (x) => x.join() === 'Five,Four,Three,Two,One');
  await lately.getByRole('button', { name: 'Undo', exact: true }).last().click();
  await lately.getByRole('button', { name: 'Undo these' }).waitFor();
  await shot('unfolded');
  await lately.getByRole('button', { name: 'Show fewer' }).click();
  await until('three again', names, (x) => x.join() === 'Five,Four,Three');
  assert.equal(await lately.getByRole('button', { name: 'Undo these' }).count(), 0);
  assert.deepEqual(errors, []);
});

test('without the server the desk opens with what this device kept (boards/loading.js)', async (t) => {
  const { page, errors } = await opened(t);
  await page.waitForTimeout(1000);
  await page.route('**/desk/api/**', (route) => route.abort());
  await page.reload();
  await card(page, 'one').waitFor();
  assert.equal(await page.locator('.pane').count(), 2);
  await page.getByText('Offline.').first().waitFor();
  assert.deepEqual(errors, []);
});
