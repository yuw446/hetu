// X-ray on a website's page (desk/agents/xray-page.js): what's pressed on a Website card lights the cards behind it and names the one where it's changed.
// With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openWithMac } from './mac.js';
import { openDesk } from './open.js';
import { card, until } from './use.js';

const V = { name: 'video', type: 'video', label: 'Video' },
  T = (name, label) => ({ name, type: 'text', label });
const VIEW = '<canvas id="view" width="320" height="180" style="width:100%;height:100%"></canvas>';
const draws = (color, on) =>
  `${VIEW}<script>const c = document.getElementById('view'), p = c.getContext('2d'); ${on ? `hetu.on('video', (v) => { p.drawImage(v, 0, 0, 320, 180); p.fillStyle = '${color}'; p.fillRect(120, 70, 80, 40); hetu.send('video', c); });` : `setInterval(() => { p.fillStyle = '${color}'; p.fillRect(0, 0, 320, 180); hetu.send('video', c); }, 100);`}</script>`;
/** A project's screen: its name and link in fields, kept once they're changed. */
const screen = (name, url) =>
  `<input id="name" aria-label="Name"><p id="said"></p><script>let kept = { name: '${name}', url: '${url}' }; const box = document.getElementById('name');
  const tell = () => { box.value = kept.name; document.getElementById('said').textContent = kept.url; hetu.send('screen', JSON.stringify({ kind: 'screen', line: 'A line about it.', ...kept })); };
  box.addEventListener('input', () => { kept.name = box.value; hetu.save(kept); tell(); }); hetu.ready.then((old) => { kept = old || kept; tell(); });</script>`;
const FOOT = `<p>by fran</p><script>hetu.send('page', JSON.stringify({ kind: 'page', label: 'by fran', links: [] }));</script>`;
/** All of them into one page, as a card on Fran's board does it. shout: the words go out otherwise than they came. */
const channels = (shout = '') =>
  `${VIEW}<script>const c = document.getElementById('view'), p = c.getContext('2d'); let all = [], foot = '';
  const tell = () => { let label = ''; try { label = JSON.parse(foot).label; } catch {} hetu.send('page', JSON.stringify({ kind: 'page', label, links: all.map((s) => ({ text: s.name${shout}, url: s.url })) })); };
  hetu.on('screens', (t, from, texts) => { all = String(t).split(/\\n+/).flatMap((x) => { try { return [JSON.parse(x)]; } catch { return []; } }); tell(); });
  hetu.on('foot', (t) => { foot = t; tell(); }); hetu.on('video', (v) => { p.drawImage(v, 0, 0, 320, 180); hetu.send('video', c); });</script>`;

/** The board: two screens and the page's label into Channels, a picture through a filter into it, and the website after it. */
async function setUp(d, { shout } = {}) {
  const { agent, page, saved, base } = d,
    make = async (name, code, inlets, outlets, cords = []) => {
      const r = await agent('artifact_make', {
        board: 'b',
        name,
        about: name,
        code,
        inlets,
        outlets,
        cords,
      });
      assert.ok(r.card, JSON.stringify(r));
      return r.card;
    };
  const ids = {};
  ids.join = await make(
    'Channels',
    channels(shout),
    [V, T('screens', 'Screens'), T('foot', 'Foot')],
    [V, T('page', 'Page')],
    [
      { from: 'this', out: 'video', to: 'web', in: 'video' },
      { from: 'this', out: 'page', to: 'web', in: 'page' },
    ],
  );
  const into = (out, inlet, to = ids.join) => [{ from: 'this', out, to, in: inlet }];
  ids.hetu = await make(
    'Hetu screen',
    screen('Hetu', 'https://hetu.example.org'),
    [],
    [T('screen', 'Screen')],
    into('screen', 'screens'),
  );
  ids.tree = await make(
    'Blessing screen',
    screen('The blessing tree', 'https://tree.example.org'),
    [],
    [T('screen', 'Screen')],
    into('screen', 'screens'),
  );
  ids.foot = await make('Page label', FOOT, [], [T('page', 'Page')], into('page', 'foot'));
  ids.filter = await make('Filter', draws('#e8b04a', true), [V], [V], into('video', 'video'));
  ids.words = await make('Pixel words', draws('#2c6e66'), [], [V], into('video', 'video', ids.filter));
  // Hetu finds places of its own for what an agent makes. Here all of it is in view, beside the panel.
  const at = { join: [560, 60], hetu: [0, 0], tree: [0, 280], foot: [0, 560], filter: [560, 460], words: [560, 760] };
  const b = await saved('b'),
    panes = b.layout.panes.map((p) => {
      const [, spot] = Object.entries(at).find(([k]) => ids[k] === p.id) || [];
      return spot ? { ...p, x: spot[0], y: spot[1], w: 320, h: 230 } : p;
    });
  const r = await page.request.put(`${base}/desk/api/boards/b`, {
    headers: { origin: base },
    data: { ...b, layout: { ...b.layout, camera: { x: 24, y: 90, scale: 0.55 }, panes } },
  });
  assert.ok(r.ok(), await r.text());
  await page.reload();
  const own = page.locator('.tab[data-board="b"]');
  if (await own.first().isVisible()) await own.first().click();
  await until(
    'the page has its links',
    () => page.locator('.site-card [data-part]').allTextContents(),
    (x) => x.includes('Hetu') && x.includes('by fran'),
    15000,
  );
  return ids;
}
const BOARDS = [
  [
    'b',
    'Projects',
    {
      camera: { x: 24, y: 90, scale: 0.5 },
      panes: [{ id: 'web', app: 'site', name: 'Website', x: 980, y: 60, w: 480, h: 380 }],
      cables: [],
    },
  ],
];
const HOW = { ai: true, scale: 2, env: () => ({ SITES_HOST: 'hetu.example.com' }) };
const shooter = (page, of) => async (name) => {
  if (!process.env.PICTURES) return;
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(process.env.PICTURES, `${of}-${name}.png`) });
};
const steps = (page) =>
  page
    .locator('.xpage-way li')
    .evaluateAll((all) =>
      all.map((n) => [n.querySelector('.xmap-go').textContent, n.querySelector('span')?.textContent || '']),
    );
const numbers = (page) =>
  page.locator('.xray-marks:not(.leaving) .xray-n, .pane-bar > .xray-n:not(.leaving)').allTextContents();
const part = (page, name) => page.locator('.site-card [data-part]', { hasText: name });

test('a link names the screen it comes from, past the card that joins them, and so do the label and the picture', async (t) => {
  const d = await openDesk(t, BOARDS, HOW),
    { page, errors } = d,
    shot = shooter(page, 'xray');
  const ids = await setUp(d);
  await page.locator('.board-xray').click();
  await page.locator('.xray').waitFor();
  await part(page, 'The blessing tree').hover();
  await shot('hover');
  await part(page, 'The blessing tree').click();
  await until(
    'the way',
    () => steps(page),
    (x) => x.length === 2,
  );
  const [first, second] = await steps(page);
  assert.match(first[0], /Blessing/);
  assert.match(first[1], /^Change it here/);
  assert.match(second[0], /Channels/);
  assert.equal(second[1], 'Passes it on');
  await until(
    'numbered on the board',
    () => numbers(page),
    (x) => x.slice().sort().join() === '1,2',
  );
  assert.ok(
    await card(page, ids.tree).evaluate((n) => n.classList.contains('xray-now')),
    'the one to change is ringed',
  );
  await shot('link');

  // On X-ray's map the same cards are lit.
  await page.locator('.xray [data-act="map"]').click();
  await until(
    'numbered on the map',
    () => page.locator('.xmap-card .xray-n').allTextContents(),
    (x) => x.slice().sort().join() === '1,2',
  );
  await shot('map');
  await page.locator('.xray [data-act="map"]').click();
  await page.locator('.xmap:not(.fading)').waitFor({ state: 'detached' });

  await part(page, 'by fran').click();
  await until(
    'the label',
    () => steps(page),
    (x) => /label/i.test(x[0]?.[0] || ''),
  );
  await shot('label');

  // The picture goes through all of them, and pressing it works nothing.
  await page.locator('.site-card .video-screen').click();
  await until(
    'the picture',
    () => steps(page).then((x) => x.map((s) => s[0]).join()),
    (x) => /words.*Filter.*Channels/i.test(x),
  );
  await until(
    'three numbers',
    () => numbers(page),
    (x) => x.slice().sort().join() === '1,2,3',
  );
  const far = async (n, id) => {
    const mark = await page.locator('.xray-marks:not(.leaving) .xray-n', { hasText: n }).boundingBox(),
      box = await card(page, id).boundingBox();
    return Math.hypot(mark.x + mark.width / 2 - box.x, mark.y + mark.height / 2 - box.y);
  };
  for (const [n, id] of [
    ['1', ids.words],
    ['2', ids.filter],
    ['3', ids.join],
  ])
    assert.ok((await far(n, id)) < 6, `${n} stands on its own card, also when another had that number before`);
  await shot('picture');

  // By the keyboard, from the panel's own list. Escape takes one step back: the part, and not X-ray.
  const row = page.locator('.xpage-row', { hasText: 'Hetu' });
  await row.focus();
  await page.keyboard.press('Enter');
  await until(
    'Hetu',
    () => steps(page),
    (x) => /Hetu/.test(x[0]?.[0] || ''),
  );
  // Asked in one go: the row is drawn anew once the server has answered, and the one found a moment before is gone then.
  assert.match(
    await page.evaluate(() => document.activeElement.closest('.xpage-row')?.textContent || ''),
    /Hetu/,
    'the keyboard stays on it',
  );
  await page.keyboard.press('Escape');
  await until(
    'nothing is picked',
    () => page.locator('.xpage-way').count(),
    (n) => n === 0,
  );
  assert.equal(await page.locator('.xray').count(), 1);

  // A name brings its card into view.
  await row.click();
  await page.locator('.xpage-way .xmap-go').first().click();
  await page.waitForTimeout(900);
  const seen = await card(page, ids.hetu).boundingBox();
  assert.ok(seen.x >= 0 && seen.y >= 0, JSON.stringify(seen));
  assert.deepEqual(errors, []);
});

test('it doesn’t guess: a card that changes the words is where the way is lost', async (t) => {
  const d = await openDesk(t, BOARDS, HOW),
    { page, errors } = d,
    shot = shooter(page, 'unsure');
  await setUp(d, { shout: " + (s.name === 'Hetu' ? '' : '!')" });
  await page.locator('.board-xray').click();
  await part(page, 'The blessing tree!').click();
  await page.locator('.xpage-way').waitFor();
  await until(
    'it says so',
    () => page.locator('.xpage-way').textContent(),
    (x) => /put together in Channels/.test(x),
  );
  await shot('changed');
  assert.equal(await page.locator('.xray-now').count(), 0, 'no card is named as the one');
  assert.deepEqual(errors, []);
});

test('beside the board’s chat too, where the rest of the board fades back while a part is picked', async (t) => {
  const d = await openWithMac(t, BOARDS, { ...HOW, passkey: true }),
    { page } = d,
    shot = shooter(page, 'panel');
  await setUp(d);
  await page.locator('.board-talk').click();
  await page.locator('.board-panel [data-act="aim"]').click();
  await part(page, 'Hetu').click();
  await until(
    'the way',
    () => steps(page),
    (x) => x.length === 2 && /Hetu/.test(x[0][0]),
  );
  await until(
    'numbers',
    () => numbers(page),
    (x) => x.slice().sort().join() === '1,2',
  );
  await shot('link');
  await page.locator('.board-panel [role="tab"]', { hasText: 'Chat' }).click();
  await until(
    'the talk has no numbers of it',
    () => numbers(page),
    (x) => !x.length,
  );
});

test('on a phone and in the dark', async (t) => {
  const d = await openDesk(t, BOARDS, { ...HOW }),
    { page, errors } = d,
    shot = shooter(page, 'phone');
  await page.emulateMedia({ colorScheme: 'dark' });
  await setUp(d);
  await page.locator('.board-xray').click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(600);
  await part(page, 'Hetu').click();
  await until(
    'the way',
    () => steps(page),
    (x) => x.length === 2,
  );
  await shot('link');
  assert.deepEqual(errors, []);
});
