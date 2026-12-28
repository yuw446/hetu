// The parts of the custom cards' file (custom/made-*.js) and of the AI cards' (agents/ai-*.js), each used on a desk in a real browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const text = (name, label = name) => ({ name, type: 'text', label });
const SHOUT = `<main class="card-root"><p id="out"></p><p id="kept"></p><p id="said"></p>
<button id="save">Keep it</button><button id="ask">Ask a site</button></main><script>
  const at = (id) => document.getElementById(id);
  hetu.ready.then((kept) => { at('kept').textContent = kept ? 'kept ' + kept.words : 'nothing kept'; });
  hetu.on('text', (t) => { at('out').textContent = t.toUpperCase(); hetu.send('loud', t.toUpperCase()); });
  at('save').onclick = () => { hetu.name('Shouted'); hetu.save({ words: at('out').textContent }); };
  at('ask').onclick = () => hetu.fetch('https://example.com/').then((r) => { at('said').textContent = 'got ' + r.status; }, (e) => { at('said').textContent = e.message; });
</script>`;
const ECHO = `<main class="card-root"><p id="in"></p></main><script>hetu.on('text', (t) => { document.getElementById('in').textContent = t; });</script>`;

/** Two custom cards that an agent made, the first plugged into the second. */
async function two(t, before) {
  const got = await openDesk(t, [['own', 'Own', { panes: [{ id: 'in', app: 'enter', x: 0, y: 0, w: 432, h: 408 }] }]], {
      ai: true,
    }),
    { agent, page } = got;
  const one = await agent('artifact_make', {
    reasons: { 'example.com': 'Asks it for the figures' },
    board: 'own',
    name: 'Shout',
    about: 'Capitals',
    code: SHOUT,
    hosts: ['example.com'],
    inlets: [text('text')],
    cords: [{ from: 'in', out: 'text', to: 'this', in: 'text' }],
    outlets: [text('loud')],
  });
  assert.ok(one.card, JSON.stringify(one));
  const other = await agent('artifact_make', {
    board: 'own',
    name: 'Echo',
    about: 'Says it again',
    code: ECHO,
    inlets: [text('text')],
    cords: [{ from: one.card, out: 'loud', to: 'this', in: 'text' }],
  });
  assert.ok(other.card, JSON.stringify(other));
  if (before) await before(page);
  await page.reload();
  await tab(page, 'own').click();
  await card(page, one.card).waitFor();
  const inside = (id) => card(page, id).frameLocator('iframe');
  const say = async (words) => {
    await card(page, 'in').getByLabel('Text to try the chain with').fill(words);
    await card(page, 'in').getByRole('button', { name: 'Try it' }).click();
  };
  return { ...got, one: one.card, other: other.card, inside, say };
}

test('custom cards open, hear each other, and keep what they save (made-opening.js, -port, -hearing, -coming, -saved)', async (t) => {
  const { page, errors, one, other, inside, say } = await two(t);
  await inside(one).getByText('nothing kept').waitFor();
  await say('a cup of tea');
  await inside(one).getByText('A CUP OF TEA').waitFor();
  await inside(other).getByText('A CUP OF TEA').waitFor();
  await inside(one).getByRole('button', { name: 'Keep it' }).click();
  await until(
    'its name is the one its code gave it',
    () => card(page, one).locator('.pane-bar .title').first().textContent(),
    (x) => x.includes('Shouted'),
  );
  await page.waitForTimeout(3000); // it's sent two seconds after the last change
  await page.reload();
  await inside(one).getByText('kept A CUP OF TEA').waitFor();
  assert.deepEqual(errors, []);
});

const LOTS = `<main class="card-root"><p id="kept"></p><button id="save">Keep lots</button><button id="over">Too much</button></main><script>
  const at = (id) => document.getElementById(id), noise = (n) => { let s = ''; while (s.length < n) s += Math.random().toString(36).slice(2); return s.slice(0, n); };
  const say = (t) => { at('kept').textContent = t ? t.length + ' ' + t.slice(0, 8) + t.slice(-8) : 'nothing kept'; if (t) hetu.send('all', t); };
  hetu.ready.then(say);
  at('save').onclick = () => { const t = noise(199_000); say(t); hetu.save(t); };
  at('over').onclick = () => hetu.save(noise(200_001));
</script>`;
const COUNTS = `<main class="card-root"><p id="in"></p></main><script>hetu.on('text', (t) => { document.getElementById('in').textContent = t.length + ' came'; });</script>`;
test('a card saves and sends 200,000 characters, in requests of under 64 KB (made-saved.js, made-parts.js)', async (t) => {
  const { page, agent, errors } = await openDesk(t, [['own', 'Own', { panes: [] }]], { ai: true });
  const one = await agent('artifact_make', {
      about: 'Lots',
      board: 'own',
      name: 'Lots',
      code: LOTS,
      outlets: [text('all')],
    }),
    other = await agent('artifact_make', {
      about: 'Counts',
      board: 'own',
      name: 'Counts',
      code: COUNTS,
      inlets: [text('text')],
      cords: [{ from: one.card, out: 'all', to: 'this', in: 'text' }],
    });
  assert.ok(other.card, JSON.stringify(other));
  const sent = [];
  page.on('request', (r) => {
    if (r.method() === 'PUT' && r.url().includes(`/cards/${one.card}`))
      sent.push([r.url(), r.postDataBuffer()?.length || 0]);
  });
  await page.reload();
  await tab(page, 'own').click();
  const inside = (id) => card(page, id).frameLocator('iframe');
  await inside(one.card).getByText('nothing kept').waitFor();
  await inside(one.card).getByRole('button', { name: 'Keep lots' }).click();
  await inside(other.card).getByText('199000 came').waitFor();
  const said = await inside(one.card).locator('#kept').textContent();
  await page.waitForTimeout(3000); // it's sent two seconds after the last change
  assert.ok(sent.filter(([u]) => u.includes('/parts/')).length > 1, 'it went in parts');
  assert.ok(
    sent.every(([, n]) => n < 64 * 1024),
    'none is more than nginx lets through',
  );
  await page.reload();
  await inside(one.card).getByText(said).waitFor();
  await inside(other.card).getByText('199000 came').waitFor();
  await inside(one.card).getByRole('button', { name: 'Too much' }).click();
  await card(page, one.card).getByText('a card can save 200000 characters').waitFor();
  assert.deepEqual(errors, []);
});

test('a custom card asks a site only after a yes (made-needs.js, -asking)', async (t) => {
  const { page, errors, one, inside } = await two(t);
  await inside(one).getByRole('button', { name: 'Ask a site' }).click();
  await page.waitForTimeout(1000); // a question takes no press just after one in the card
  assert.equal(await inside(one).locator('#said').textContent(), '', 'nothing is asked before the yes');
  await card(page, one).getByRole('button', { name: 'Allow', exact: true }).click();
  // There's no way out from here, so it's the server's refusal or the site's answer: either way the question went on.
  await until(
    'it was asked',
    () => inside(one).locator('#said').textContent(),
    (x) => x !== '',
    12_000,
  );
  assert.equal(await card(page, one).getByRole('button', { name: 'Allow', exact: true }).count(), 0);
  assert.deepEqual(errors, []);
});

test('in safe mode a custom card waits for a press (made-question.js, -yes, -reach)', async (t) => {
  const { page, errors, one, inside } = await two(t, (page) =>
    page.evaluate(() => localStorage.setItem('hetu-safe', '1')),
  );
  const go = card(page, one).getByRole('button', { name: 'Let it run' });
  await go.waitFor();
  assert.equal(await card(page, one).locator('iframe').count(), 0, 'its code isn’t there yet');
  await page.waitForTimeout(1000); // a new question takes no press for a moment
  await go.click();
  await inside(one).getByText('nothing kept').waitFor();
  assert.deepEqual(errors, []);
});

test('text goes through a chain without an AI: In, If and Out (ai-chain.js, ai-ways.js)', async (t) => {
  const at = (i) => ({ x: i * 480, y: 0, w: 432, h: 408 }),
    panes = [
      { id: 'in', app: 'enter', ...at(0) },
      { id: 'if', app: 'route', ways: ['tea'], ...at(1) },
      { id: 'out', app: 'leave', ...at(2) },
    ],
    cables = [
      { from: 'in', out: 'text', to: 'if', in: 'text' },
      { from: 'in', out: 'trigger', to: 'if', in: 'trigger' },
      { from: 'if', out: 'r1', to: 'out', in: 'text' },
    ];
  const { page, errors } = await openDesk(t, [['k', 'K', { panes, cables }]]);
  await tab(page, 'k').click();
  await card(page, 'in').getByLabel('Text to try the chain with').fill('a cup of tea');
  await card(page, 'in').getByRole('button', { name: 'Try it' }).click();
  await card(page, 'if').getByText(/^Yes/).first().waitFor();
  await card(page, 'out').getByText('a cup of tea').waitFor();
  assert.deepEqual(errors, []);
});

test('a timer turns on and off, a webhook turns on, and who can answer is listed (ai-starters.js, -chain, -mind, -semantic)', async (t) => {
  const kinds = ['timer', 'hook', 'button', 'arrival', 'ask', 'ai'],
    panes = kinds.map((app, i) => ({ id: app, app, x: (i % 3) * 480, y: Math.floor(i / 3) * 456, w: 432, h: 408 }));
  const { page, errors, saved } = await openDesk(t, [['k', 'K', { panes }]]);
  await tab(page, 'k').click();
  const pane = async (id) => (await saved('k')).layout.panes.find((p) => p.id === id);
  await card(page, 'timer').getByLabel('How often').selectOption('60');
  await card(page, 'timer').getByRole('button', { name: 'Turn on' }).click();
  await until(
    'it’s on',
    () => pane('timer'),
    (p) => p.on && p.every === 60,
  );
  await card(page, 'timer').getByRole('button', { name: 'Turn off' }).click();
  await until(
    'it’s off',
    () => pane('timer'),
    (p) => !p.on,
  );
  await card(page, 'button').getByRole('button', { name: 'More settings' }).click();
  await card(page, 'button').getByLabel('If it’s still running').selectOption('skip');
  await until(
    'it’s kept',
    () => pane('button'),
    (p) => p.busy === 'skip',
  );
  await card(page, 'ai')
    .getByTitle(/^Who answers:/)
    .click();
  const who = card(page, 'ai').getByRole('combobox', { name: 'Who answers' }).first(),
    others = await who.locator('option').evaluateAll((x) => x.map((o) => o.value));
  assert.deepEqual(others, ['claude', 'openai', 'gemini', 'more']);
  await card(page, 'hook').getByRole('button', { name: 'Turn on' }).click();
  await until(
    'it’s on',
    () => pane('hook'),
    (p) => p.on,
  ); // its address comes after a check that it's them, which isn't for here
  assert.deepEqual(errors, []);
});

test('in its versions window a card runs with what’s plugged in now, and nothing it does there counts (card-versions.js, made-port.js)', async (t) => {
  // A still picture: it's drawn once, so a look that begins later has to be handed it.
  const LAMP = `<canvas id="c" width="64" height="48"></canvas><script>const c = document.getElementById('c'), x = c.getContext('2d'); x.fillStyle = '#00c000'; x.fillRect(0, 0, 64, 48); setTimeout(() => hetu.send('video', c), 300);</script>`;
  const look = (
    v,
  ) => `<main class="card-root"><p id="v">code ${v}</p><p id="kept"></p><p id="in"></p><p id="see"></p><p id="no"></p><button id="b">Count</button></main><script>
    const at = (id) => document.getElementById(id); let n = 0;
    const show = () => { at('kept').textContent = 'kept ' + n; };
    hetu.ready.then((k) => { n = k?.n || 0; show(); if (n === 1) { hetu.save({ n: 99 }); hetu.send('says', 'said ' + Math.random()); hetu.fetch('https://example.com/').catch((e) => { at('no').textContent = e.message; }); } });
    hetu.on('text', (t) => { at('in').textContent = t; });
    hetu.on('video', (p) => { const c = new OffscreenCanvas(1, 1), x = c.getContext('2d'); x.drawImage(p, 0, 0, 1, 1); at('see').textContent = [...x.getImageData(0, 0, 1, 1).data].slice(0, 3).join(' '); });
    at('b').onclick = () => { n++; show(); hetu.save({ n }); };
  </script>`;
  const { page, errors, agent } = await openDesk(
    t,
    [['own', 'Own', { panes: [{ id: 'in', app: 'enter', x: 1000, y: 0, w: 432, h: 408 }] }]],
    { ai: true, viewport: { width: 2400, height: 1500 } },
  );
  const lamp = await agent('artifact_make', {
    board: 'own',
    name: 'Lamp',
    about: 'Green',
    code: LAMP,
    inlets: [],
    outlets: [{ name: 'video', type: 'video', label: 'Video' }],
  });
  assert.ok(lamp.card, JSON.stringify(lamp));
  const it = await agent('artifact_make', {
    reasons: { 'example.com': 'Asks it for the figures' },
    board: 'own',
    name: 'Looker',
    about: 'Shows what comes in',
    code: look(1),
    hosts: ['example.com'],
    inlets: [text('text'), { name: 'video', type: 'video', label: 'Video' }],
    outlets: [text('says')],
    cords: [
      { from: 'in', out: 'text', to: 'this', in: 'text' },
      { from: lamp.card, out: 'video', to: 'this', in: 'video' },
    ],
  });
  assert.ok(it.card, JSON.stringify(it));
  const other = await agent('artifact_make', {
    board: 'own',
    name: 'Echo',
    about: 'Says it again',
    code: ECHO,
    inlets: [text('text')],
    cords: [{ from: it.card, out: 'says', to: 'this', in: 'text' }],
  });
  assert.ok(other.card, JSON.stringify(other));
  await page.reload();
  await tab(page, 'own').click();
  const own = card(page, it.card).frameLocator('iframe'),
    say = async (words) => {
      await card(page, 'in').getByLabel('Text to try the chain with').fill(words);
      await card(page, 'in').getByRole('button', { name: 'Try it' }).click();
    };
  await own.getByText('0 192 0').waitFor();
  await say('first words');
  await own.getByText('first words').waitFor();
  await own.getByRole('button', { name: 'Count' }).click();
  await page.waitForTimeout(3000); // it's sent two seconds after the last change
  const { version } = await agent('artifact_get', { artifact: it.artifact, for: 'look' });
  const next = await agent('artifact_update', { artifact: it.artifact, from_version: version, code: look(2) });
  assert.ok(next.version, JSON.stringify(next));
  await page.reload();
  await own.getByText('code 2').waitFor();
  await own.getByText('first words').waitFor();
  await own.getByRole('button', { name: 'Count' }).click();
  await page.waitForTimeout(3000);

  await card(page, it.card).locator('.pane-bar .title').first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Content version history…' }).click();
  const echo = card(page, other.card).frameLocator('iframe').locator('#in'),
    said = await echo.textContent();
  assert.match(said, /^said /);
  await page.locator('.of-card .v-item').last().click();
  const seen = page.frameLocator('.of-card .v-look iframe');
  await seen.getByText('kept 1').waitFor();
  await seen.getByText('code 2').waitFor();
  await seen.getByText('first words').waitFor();
  await seen.getByText('0 192 0').waitFor();
  await seen.getByText('only looked at').waitFor();
  // What comes in later arrives too. The window lies over the board, so the text is put in without a press.
  await page.evaluate(() => {
    const at = document.querySelector('.pane[data-id="in"]'),
      field = at.querySelector('textarea, input');
    field.value = 'second words';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    at.querySelector('button[aria-label="Try it"]').click();
  });
  await seen.getByText('second words').waitFor();
  // By the code that saved it, with the same cords.
  // Seen without a comma, read out with one.
  assert.equal(await page.getByRole('button', { name: 'Version 2, now', exact: true }).innerText(), 'Version 2\nnow');
  await page.getByRole('button', { name: 'Version 1', exact: true }).click();
  await seen.getByText('code 1').waitFor();
  await seen.getByText('second words').waitFor();
  await seen.getByText('0 192 0').waitFor();
  await page.waitForTimeout(2500);
  await page.keyboard.press('Escape');
  assert.equal(await echo.textContent(), said, 'it gave nothing out');
  await page.reload();
  await own.getByText('kept 2').waitFor();
  assert.deepEqual(errors, []);
});

const video = [{ name: 'video', type: 'video', label: 'Picture' }];
const DRAWS = `<main class="card-root"><canvas id="c" width="160" height="90"></canvas></main><script>
  window.drawn = 0;
  const c = document.getElementById('c'), x = c.getContext('2d');
  (function frame() { drawn++; x.fillStyle = 'hsl(' + (drawn * 7) % 360 + ' 80% 50%)'; x.fillRect(0, 0, 160, 90); hetu.send('video', c); requestAnimationFrame(frame); })();
</script>`;
const PASSES = `<main class="card-root"><canvas id="c" width="160" height="90"></canvas></main><script>
  window.drawn = 0;
  const c = document.getElementById('c'), x = c.getContext('2d');
  let asked = 0;
  hetu.on('video', (picture) => { x.drawImage(picture, 0, 0, 160, 90); asked ||= requestAnimationFrame(() => { asked = 0; drawn++; hetu.send('video', c); }); });
</script>`;

/** A card that draws, two that its video goes through, and one that draws with nothing after it. */
async function drawing(t) {
  const got = await openDesk(
      t,
      [['own', 'Own', { panes: [{ id: 'in', app: 'enter', x: 0, y: 1600, w: 432, h: 408 }] }]],
      { ai: true },
    ),
    { agent, page, base, saved } = got,
    ids = {};
  for (const [name, code, from] of [
    ['source', DRAWS],
    ['middle', PASSES, 'source'],
    ['last', PASSES, 'middle'],
    ['alone', DRAWS],
  ]) {
    const r = await agent('artifact_make', {
      board: 'own',
      name,
      about: name,
      code,
      inlets: from ? video : [],
      outlets: video,
      cords: from ? [{ from: ids[from], out: 'video', to: 'this', in: 'video' }] : [],
    });
    assert.ok(r.card, JSON.stringify(r));
    ids[name] = r.card;
  }
  /** Put the cards where at says, by name, and open the board anew. */
  const put = async (at) => {
    await page.goto(`${base}/healthz`); // so the desk doesn't save over it
    const b = await saved('own');
    b.layout.camera = { x: 300, y: 120, scale: 1 };
    b.layout.panes = b.layout.panes.filter((p) => p.app !== 'folder');
    for (const [name, id] of Object.entries(ids)) {
      const p = b.layout.panes.find((q) => q.id === id);
      delete p.folder;
      Object.assign(p, { w: 320, h: 288, collapsed: false }, at[name]);
      if (p.folder) b.layout.panes.push({ id: p.folder, app: 'folder', title: 'Stack', x: 0, y: 360, w: 320, h: 240 });
    }
    const r = await page.request.put(`${base}/desk/api/boards/own`, {
      headers: { origin: base },
      data: { name: b.name, version: b.version, layout: b.layout },
    });
    assert.ok(r.ok(), await r.text());
    await page.goto(base);
    await tab(page, 'own').click();
    await page.waitForTimeout(2500);
  };
  const drawn = async (name) =>
    (await (await card(page, ids[name]).locator('iframe').first().elementHandle()).contentFrame()).evaluate(
      () => window.drawn,
    );
  /** How often a card draws in a second now. */
  const pace = async (name) => {
    const was = await drawn(name),
      from = Date.now();
    await page.waitForTimeout(1500);
    return ((await drawn(name)) - was) / ((Date.now() - from) / 1000);
  };
  return { ...got, ids, put, pace };
}
const FAR = { x: -4000, y: 0 };

test('a card in view gets video from cards that are out of view, one after another (video.js, made.js)', async (t) => {
  const { errors, put, pace } = await drawing(t);
  const last = { x: 400, y: 0 };
  for (const [what, at] of [
    ['only the source is away', { source: FAR, middle: { x: 0, y: 0 }, last }],
    ['both before it are away', { source: FAR, middle: { x: -4000, y: 400 }, last }],
    ['the source is a hair outside', { source: { x: -340 - 300, y: 0 }, middle: { x: 0, y: 0 }, last }],
    ['the source is only its bar', { source: { x: 0, y: 400, collapsed: true }, middle: { x: 0, y: 0 }, last }],
  ]) {
    await put({ ...at, alone: { x: 4000, y: 0 } });
    const n = await pace('last');
    assert.ok(n > 5, `${what}: ${n} a second`);
  }
  assert.deepEqual(errors, []);
});

test('a card nothing is plugged in after rests out of view, unless it’s told to keep running (made.js, menus.js)', async (t) => {
  const { page, errors, ids, saved, put, pace } = await drawing(t);
  const rest = { source: { x: 4000, y: 0 }, middle: { x: 4400, y: 0 }, last: { x: 4800, y: 0 } },
    kept = async () => (await saved('own')).layout.panes.find((p) => p.id === ids.alone).keeps;
  await put({ ...rest, alone: FAR });
  assert.ok((await pace('alone')) < 1, 'it rests');
  await put({ ...rest, alone: { x: 0, y: 0 } });
  const bar = card(page, ids.alone).locator('.pane-bar'),
    button = bar.locator('[data-act="keeps"]');
  assert.equal(await button.isVisible(), false);
  await bar.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'View' }).click();
  const turn = page.getByRole('menuitemcheckbox', { name: 'Run out of view' });
  assert.equal(await turn.getAttribute('aria-checked'), 'false');
  await turn.click();
  assert.equal(await turn.getAttribute('aria-checked'), 'true', 'the menu stays, and says so');
  await page.keyboard.press('Escape');
  await button.waitFor();
  await until('it’s saved', kept, (x) => x === true);
  if (process.env.PICTURES) await page.screenshot({ path: `${process.env.PICTURES}/on.png` });
  for (const [what, at] of [
    ['far away', FAR],
    ['only its bar', { x: 0, y: 0, collapsed: true }],
    ['in a closed stack', { x: 0, y: 360, folder: 'st' }],
  ]) {
    await put({ ...rest, alone: at });
    const n = await pace('alone');
    assert.ok(n > 5, `${what}: ${n} a second`);
  }
  await put({ ...rest, alone: { x: 0, y: 0, collapsed: true } });
  await button.click();
  await until('it rests again', kept, (x) => x === undefined);
  assert.ok((await pace('alone')) < 1, 'and draws nothing');
  assert.deepEqual(errors, []);
});

test('a card says when something else than before comes in, and a version what may not fit (made-fits.js, card-versions.js)', async (t) => {
  const GIVES = (o) =>
      `<p>gives</p><script>setTimeout(() => hetu.send('out', ${JSON.stringify(JSON.stringify(o))}), 100);</script>`,
    TAKES = (stack, breaks = '') =>
      `<main class="card-root"><p id="k">waiting</p><button id="b">Save</button></main><script>hetu.on('layers', () => {}); hetu.ready.then(() => { document.getElementById('k').textContent = 'here'; }); document.getElementById('b').onclick = () => { hetu.save({ bloom: 1, stack: ${stack} }); ${breaks} };</script>`;
  const { page, errors, agent } = await openDesk(t, [['own', 'Own', { panes: [] }]], {
    ai: true,
    viewport: { width: 1800, height: 1200 },
  });
  const stroke = await agent('artifact_make', {
    board: 'own',
    name: 'Stroke',
    about: 'A line',
    code: GIVES({ kind: 'layer', width: 3 }),
    inlets: [],
    outlets: [text('out')],
  });
  const cam = await agent('artifact_make', {
    board: 'own',
    name: 'Camera',
    about: 'Stacks',
    code: TAKES("'x'"),
    inlets: [text('layers', 'Layers')],
    outlets: [],
    cords: [{ from: stroke.card, out: 'out', to: 'this', in: 'layers' }],
  });
  assert.ok(cam.card, JSON.stringify(cam));
  await page.reload();
  await tab(page, 'own').click();
  const its = card(page, cam.card),
    save = async () => {
      await its.frameLocator('iframe').getByText('here').waitFor();
      await its.frameLocator('iframe').getByRole('button', { name: 'Save' }).click();
      await page.waitForTimeout(3000);
    };
  await save();
  const update = async (a, code) => {
    const { version } = await agent('artifact_get', { artifact: a.artifact, for: 'look' }),
      r = await agent('artifact_update', { artifact: a.artifact, from_version: version, code });
    assert.ok(r.version, JSON.stringify(r));
  };
  assert.equal(await its.getByText('something else than before').count(), 0);

  await update(stroke, GIVES({ kind: 'layer', size: 3 }));
  await page.reload();
  await its.getByText('Layers gets something else than before.').waitFor();
  await its.getByText('From Stroke: “width” is gone, “size” is new.').waitFor();
  await its.getByText('It came with version 2 of Stroke.').waitFor();
  await its.getByRole('button', { name: 'It’s fine' }).click();
  await its.getByText('something else than before').waitFor({ state: 'detached' });
  await update(cam, TAKES("'y'")); // at once, before the page has told the server
  await page.waitForTimeout(6000);
  assert.equal(
    await its.getByText('something else than before').count(),
    0,
    'the card opened anew, and it’s still fine',
  );
  await page.waitForTimeout(3000);
  await page.reload();
  await its.frameLocator('iframe').getByText('here').waitFor();
  await page.waitForTimeout(5000);
  assert.equal(await its.getByText('something else than before').count(), 0, 'it was fine');

  // New code that saves something of another kind, and then breaks.
  await update(cam, TAKES('[1]', "throw new Error('Oh no')"));
  await page.reload();
  await save();
  await its.getByText('“stack” is a list, and was text.').waitFor();
  await its.getByRole('button', { name: 'Data from before…' }).click();
  await page.locator('.of-card .v-item').last().click();
  const fit = page.locator('.of-card .v-fit');
  await fit.getByText('May not fit version 3 of the code').waitFor();
  await fit.getByText('“stack” is text here. This code saves a list.').waitFor();
  await page.getByRole('button', { name: 'Version 1', exact: true }).click();
  await fit.waitFor({ state: 'detached' });
  assert.deepEqual(
    errors.filter((e) => !e.includes('Oh no')),
    [],
  );
});

test('older data is converted as the card opens, in its Versions window too', async (t) => {
  const { page, agent, errors } = await openDesk(t, [['own', 'Own', { panes: [] }]], { ai: true });
  const CODE = (type, more) =>
    `<main class="card-root"><p id="kept"></p><button id="save">Save</button></main>
<script type="hetu/saves">${JSON.stringify({ kind: 'plan', schema: { type: 'object', properties: { stack: { type } }, required: ['stack'] } })}</script>
<script>${more}
hetu.ready.then((k) => { document.getElementById('kept').textContent = 'has ' + JSON.stringify(k); });</script>`;
  const a = await agent('artifact_make', {
    board: 'own',
    name: 'Plan',
    about: 'Plans',
    code: CODE('string', `document.getElementById('save').onclick = () => hetu.save({ stack: 'one' });`),
    inlets: [],
    outlets: [],
  });
  assert.ok(a.card, JSON.stringify(a));
  await page.reload();
  await tab(page, 'own').click();
  const its = card(page, a.card),
    inside = its.frameLocator('iframe');
  await inside.getByText('has null').waitFor();
  await inside.getByRole('button', { name: 'Save' }).click();
  await page.waitForTimeout(3000);
  const r = await agent('artifact_update', {
    artifact: a.artifact,
    from_version: 1,
    code: CODE('array', 'hetu.convert((old) => ({ stack: [old.stack] }));'),
  });
  assert.ok(r.version, JSON.stringify(r));
  await page.reload();
  await inside.getByText('has {"stack":["one"]}').waitFor();
  await page.waitForTimeout(3500);
  assert.deepEqual((await agent('artifact_get', { artifact: a.artifact, for: 'look' })).cards[0].state, {
    stack: ['one'],
  });
  await its.click({ button: 'right', position: { x: 60, y: 12 } });
  await page.getByRole('menuitem', { name: 'Content version history…' }).click();
  await page.locator('.of-card .v-item').last().click();
  await page.locator('.of-card').getByText('This data has an older form.').waitFor();
  await page.locator('.of-card .v-look').frameLocator('iframe').getByText('has {"stack":["one"]}').waitFor();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/1-converts.png` });
  await page.locator('.of-card').getByRole('button', { name: 'Version 1', exact: true }).click();
  await page.locator('.of-card .v-look').frameLocator('iframe').getByText('has {"stack":"one"}').waitFor();
  assert.deepEqual(errors, []);
});
