// Showing cards of a board to a friend (src/friends/, desk/friends/): the window that starts it, the friend's way in, following, and trying a copy. SHOTS=folder makes pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { passes, previewOf, setUp } from './showing.js';
import { card, tab, until } from './use.js';

/** A small game: D runs to the right. It keeps nothing of a run but how many there were. */
const GAME = `<main class="card-root"><div class="card-look"><canvas id="c" width="320" height="60" tabindex="0" aria-label="Runner"></canvas></div>
<div class="card-rows"><p id="at">0</p><p id="runs">0</p></div></main><script>
  const at = (id) => document.getElementById(id), c = at('c').getContext('2d');
  let x = 0, runs = 0, held = false, theirs = null;
  function draw(state) { at('at').textContent = Math.round(state.x) + ' ' + state.pose; c.clearRect(0, 0, 320, 60); c.fillStyle = 'tomato'; c.fillRect(state.x % 320, 20, 16, 24); }
  function step() {
    if (theirs) return;
    if (held) x += 3;
    const state = { x, pose: held ? 'runs' : 'stands' };
    draw(state);
    hetu.live(state);
    if (held) requestAnimationFrame(step);
  }
  at('c').onkeydown = (e) => { if (e.key === 'd' && !e.repeat) { held = true; step(); } };
  at('c').onkeyup = (e) => { if (e.key === 'd') { held = false; at('runs').textContent = ++runs; hetu.save({ runs }); } };
  at('c').onpointerdown = () => at('c').focus();
  hetu.follow((state) => { theirs = state; draw(state); });
  hetu.ready.then((s) => { runs = s?.runs || 0; at('runs').textContent = runs; step(); });
</script>`;

test('a friend follows the owner live, asks them to look, tries a copy, and is out when it stops', async (t) => {
  const { page, base, errors, saved, bar, mail, got, shot, visit } = await setUp(t);
  await tab(page, 'b').click();
  const mine = card(page, bar).frameLocator('iframe').locator('#n');
  await until(
    'it runs',
    () => mine.textContent(),
    (x) => x.startsWith('0.70'),
  );
  await until(
    'Hetu knows that it ran',
    async () => {
      const { made } = await saved('b').then((b) => b.layout.panes.find((p) => p.id === bar));
      return (await page.request.get(`${base}/desk/api/made/${made}`)).json();
    },
    (x) => x && !JSON.stringify(x).includes('"untried"'),
  );
  await card(page, bar).locator('.pane-bar, header').first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Share live…' }).click();
  const win = page.locator('dialog.show-look');
  await win.getByText('Cards they see').waitFor();
  await win.getByLabel('Friends', { exact: true }).fill('mira@example.com');
  await win.getByRole('button', { name: 'Add' }).click();
  await win.getByLabel('Your name').fill('Fran');
  await win.getByRole('checkbox', { name: 'Fade' }).waitFor();
  await until('it may start', () => win.getByRole('button', { name: 'Show live' }).isEnabled(), Boolean);
  await shot(page, 'window');
  await win.getByRole('button', { name: 'Show live' }).click();
  await passes(page);
  await win.getByText('Nobody is watching yet').waitFor();
  await shot(page, 'window-on');
  const link = /http\S+#\S+/.exec((await mail(1)).text)[0];
  // The same link is in the window, with its QR code as a picture to save.
  assert.equal(await win.getByRole('textbox', { name: 'Link for mira@example.com' }).inputValue(), link);
  assert.equal(await win.getByRole('img', { name: 'QR code of the link for mira@example.com' }).count(), 1);
  assert.equal(
    await page.evaluate(() => document.activeElement?.matches('.site-goes')),
    false,
    'no frame round half the window',
  );
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await win.getByRole('button', { name: 'Copy the link' }).click();
  await win.getByRole('button', { name: 'Copied' }).waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), link);
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    win.getByRole('link', { name: 'Save picture' }).click(),
  ]);
  assert.equal(file.suggestedFilename(), 'Hetu live QR code.png');
  await win.getByRole('button', { name: 'Close' }).click();

  const friend = await visit(link);
  await friend.getByText('Hetu sent a code').waitFor();
  await shot(friend, 'friend-code');
  await friend.getByLabel('Code').fill('000000');
  const code = /code is (\d{6})/.exec((await mail(2)).text)[1];
  await friend.getByLabel('Code').fill(code);
  await friend.getByRole('button', { name: 'Open' }).click();
  const theirs = friend.frameLocator('iframe[title="Light bar"]:not(.coming)').locator('#n');
  await until(
    'it shows the same',
    () => theirs.textContent(),
    (x) => x === '0.70 warm 0',
  );
  await shot(friend, 'friend-follows');

  const fade = card(page, 'from').locator('input[type="range"]').first();
  await fade.focus();
  for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowLeft');
  const now = await until(
    'hers moved all the way',
    () => mine.textContent(),
    (x) => x.startsWith('0.60'),
  );
  await until(
    'the friend’s too',
    () => theirs.textContent(),
    (x) => x === now,
  );
  await card(page, bar).frameLocator('iframe').locator('#more').click();
  await until(
    'what it saved follows',
    () => theirs.textContent(),
    (x) => x.endsWith('warm 1'),
  );
  await page.locator('.show-pill', { hasText: 'Live · 1' }).waitFor();
  await shot(page, 'owner');

  // The privacy notice can be pressed wherever they are, on a phone too, and lies on none of the buttons.
  const free = () =>
    friend.evaluate(() => {
      const a = document.querySelector('.privacy').getBoundingClientRect(),
        z = document.querySelector('.zoom').getBoundingClientRect();
      return (
        a.width > 0 &&
        (a.right <= z.left || a.bottom <= z.top) &&
        !!document.elementFromPoint(a.x + a.width / 2, a.y + a.height / 2).closest('.privacy')
      );
    });
  await friend.setViewportSize({ width: 390, height: 844 });
  assert.ok(await free(), 'beside the bar for asking, on a phone');
  await shot(friend, 'friend-follows-phone');
  await friend.setViewportSize({ width: 1100, height: 800 });

  // They ask them to look at a card: one press, a few words, and they go there from another board.
  await tab(page, 'desk').click();
  await friend.getByRole('button', { name: 'Ask Fran to look' }).click();
  await shot(friend, 'friend-points');
  await friend.getByRole('button', { name: 'Light bar' }).click();
  await friend.getByLabel('Why Fran should look at Light bar').fill('It looks too warm at the left');
  await shot(friend, 'friend-asks');
  await friend.setViewportSize({ width: 390, height: 844 });
  await shot(friend, 'friend-asks-phone');
  await friend.setViewportSize({ width: 1100, height: 800 });
  await friend.getByRole('button', { name: 'Ask', exact: true }).click();
  await friend.getByText('Fran was asked to look at “Light bar”').waitFor();
  const asks = page.locator('.tour.look');
  await asks.getByText('mira@example.com asks you to look at “Light bar”').waitFor({ timeout: 15_000 });
  await page.waitForTimeout(700); // it takes no press right after it appears
  await shot(page, 'owner-asked');
  await asks.getByRole('button', { name: 'Go' }).click();
  await friend.getByText('Fran went to look').waitFor();
  await page.locator(`.pane[data-id="${bar}"].toured`).waitFor();
  await shot(page, 'owner-there');
  await asks.getByRole('button', { name: 'Close' }).click();
  await friend.getByRole('button', { name: 'Try it yourself' }).click();
  await until(
    'it starts as hers is',
    () => theirs.textContent(),
    (x) => x.endsWith('warm 1'),
  );
  await friend.frameLocator('iframe[title="Light bar"]:not(.coming)').locator('#more').click();
  await until(
    'it’s the friend’s own',
    () => theirs.textContent(),
    (x) => x.endsWith('warm 2'),
  );
  await friend.locator('input[type="range"]').first().fill('0.2');
  await until(
    'its slider too',
    () => theirs.textContent(),
    (x) => x.startsWith('0.20'),
  );
  await shot(friend, 'friend-tries');
  assert.ok(await free());
  await friend.setViewportSize({ width: 390, height: 844 });
  assert.ok(await free(), 'on a phone');
  await shot(friend, 'friend-tries-phone');
  await friend.emulateMedia({ colorScheme: 'dark' });
  await shot(friend, 'friend-tries-phone-dark');
  await friend.emulateMedia({ colorScheme: 'light' });
  await friend.setViewportSize({ width: 1100, height: 800 });
  assert.match(await mine.textContent(), /warm 1$/, 'nothing of it reaches them');
  await friend.getByRole('button', { name: 'Follow Fran' }).click();
  await until(
    'back to hers',
    () => theirs.textContent(),
    (x) => x === `${now.split(' ')[0]} warm 1`,
  );

  // The pill lies under nothing at the top, whatever the window's width, also with as many icons as there can be.
  for (const [width, height] of [
    [1440, 900],
    [1024, 768],
    [820, 1180],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await page.locator('.who').evaluate((n, w) => (n.style.minWidth = w), width > 720 ? '13.5rem' : '');
    await until(
      `room for the pill at ${width}`,
      () =>
        page.evaluate(() => {
          const pill = document.querySelector('.show-pill'),
            a = pill.getBoundingClientRect(),
            who = document.querySelector('.who').getBoundingClientRect(),
            apart = !who.width || a.right <= who.left || a.top >= who.bottom;
          const on = [a.left + 6, a.right - 6].every(
            (x) => document.elementFromPoint(x, a.top + a.height / 2)?.closest('.show-pill') === pill,
          );
          const under = [...document.querySelectorAll('button')].filter((n) => {
            const b = n.getBoundingClientRect();
            return (
              n !== pill &&
              !n.closest('.pane') &&
              b.width &&
              b.left < a.right &&
              b.right > a.left &&
              b.top < a.bottom &&
              b.bottom > a.top
            );
          });
          return { apart, on, under: under.map((n) => n.className || n.ariaLabel) };
        }),
      (x) => x.apart && x.on && !x.under.length,
    );
    await shot(page, `pill-${width}`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.locator('.show-pill').click();
  await win.getByRole('button', { name: 'Stop showing' }).click();
  await friend.getByText('It has ended.').waitFor();
  await page.locator('.show-pill').waitFor({ state: 'detached' });
  assert.equal(got().length, 2);
  assert.deepEqual(errors, []);
});

test('anyone with the link gets in by its key, or by typing it, and is out when the tick goes', async (t) => {
  const { page, base, errors, saved, bar, got, shot, visit } = await setUp(t);
  await tab(page, 'b').click();
  await until(
    'Hetu knows that it ran',
    async () => {
      const { made } = await saved('b').then((b) => b.layout.panes.find((p) => p.id === bar));
      return (await page.request.get(`${base}/desk/api/made/${made}`)).json();
    },
    (x) => x && !JSON.stringify(x).includes('"untried"'),
  );
  await card(page, bar).locator('.pane-bar, header').first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Share live…' }).click();
  const win = page.locator('dialog.show-look'),
    anyone = win.getByRole('checkbox', { name: 'Anyone with the link' }),
    start = win.getByRole('button', { name: 'Show live' });
  await win.getByRole('checkbox', { name: 'Fade' }).waitFor();
  await shot(page, 'key-off');
  assert.equal(await start.isEnabled(), false, 'nobody could watch yet');
  await anyone.check();
  await until('it may start', () => start.isEnabled(), Boolean);
  await shot(page, 'key-ticked');
  await start.click();
  await passes(page);
  await win.getByText('Nobody is watching yet').waitFor();
  assert.equal(got().length, 0, 'no email');
  const link = await win.getByRole('textbox', { name: 'Link for anyone' }).inputValue(),
    [, key] = /#key=([\w-]{14})$/.exec(link);
  await shot(page, 'key-on');
  const about = win.getByRole('button', { name: 'About the key' });
  await about.click();
  await win.getByText('a friend you took off too').waitFor();
  await shot(page, 'key-about');
  await about.click();

  // A friend who's taken off while the key is on isn't out, and the window says so in the open.
  const still = win.getByText('mira@example.com can still come in with the key');
  await win.getByLabel('Friends', { exact: true }).fill('mira@example.com');
  await win.getByRole('button', { name: 'Add' }).click();
  await until('it may be updated', () => win.getByRole('button', { name: 'Update' }).isEnabled(), Boolean);
  await win.getByRole('button', { name: 'Update' }).click();
  await passes(page);
  await until(
    'the email',
    async () => got().length,
    (n) => n === 1,
  );
  await until(
    'mira is in',
    () => win.getByText('gets in after Update').count(),
    (n) => !n,
  );
  assert.equal(await still.count(), 0);
  await win.getByRole('button', { name: 'Take mira@example.com off' }).click();
  await still.waitFor();
  await shot(page, 'key-still');

  // The desk hears that somebody came before the window's own look does: the window has to show it all the same.
  const asks = (url) => url.pathname === '/desk/api/friends';
  await page.route(asks, (r) => r.abort());
  const heard = page.waitForResponse(
    async (r) =>
      r.url().includes('/desk/api/') &&
      !asks(new URL(r.url())) &&
      /"key":\{"watching":1\}/.test(await r.text().catch(() => '')),
    { timeout: 40_000 },
  );
  const friend = await visit(link);
  const theirs = friend.frameLocator('iframe[title="Light bar"]:not(.coming)').locator('#n');
  await until(
    'it shows the same',
    () => theirs.textContent(),
    (x) => x === '0.70 warm 0',
  );
  await heard;
  await page.unroute(asks);
  await win.getByText('1 watching', { exact: true }).waitFor();
  assert.ok(!friend.url().includes('key'), 'the key isn’t left in the address');
  await friend.reload();
  await until(
    'the page loaded again is still in',
    () => theirs.textContent(),
    (x) => x === '0.70 warm 0',
  );
  await win.getByText('1 watching', { exact: true }).waitFor();
  await win.getByText('1 watching. It ends at').waitFor();
  const typed = await visit(link.split('#')[0], { viewport: { width: 390, height: 844 }, hasTouch: true });
  await typed.getByLabel('Key').fill('0000 0000 0000');
  await shot(typed, 'key-field');
  errors.splice(0, errors.length, ...errors.filter((x) => !x.includes('ERR_FAILED')));
  await typed.getByRole('button', { name: 'Open' }).click();
  await typed.getByText('This key doesn’t open anything now').waitFor();
  await shot(typed, 'key-wrong');
  errors.splice(0, errors.length, ...errors.filter((x) => !x.includes('404')));
  await typed.getByLabel('Key').fill(key.toLowerCase());
  await typed.getByRole('button', { name: 'Open' }).click();
  await typed.locator('body:not(.waiting)').waitFor();
  await shot(typed, 'key-phone');

  // Beside it, a friend by email has a link of their own.
  await win.getByLabel('Friends', { exact: true }).fill('mira@example.com');
  await win.getByRole('button', { name: 'Add' }).click();
  await until('it may be updated', () => win.getByRole('button', { name: 'Update' }).isEnabled(), Boolean);
  await win.getByRole('button', { name: 'Update' }).click();
  await passes(page);
  await until('their email', got, (x) => x.length === 1);
  await win.getByRole('button', { name: 'Show the link for mira@example.com' }).click();
  await win.getByRole('textbox', { name: 'Link for mira@example.com' }).waitFor();
  await shot(page, 'key-both');
  await win.getByRole('button', { name: 'Show the link for anyone' }).click();
  assert.equal(await win.getByRole('textbox', { name: 'Link for anyone' }).inputValue(), link, 'it stays the same');

  await anyone.uncheck();
  await friend.getByText('It has ended.').waitFor();
  await typed.getByText('It has ended.').waitFor();
  await win.getByRole('textbox', { name: 'Link for mira@example.com' }).waitFor();
  assert.deepEqual(errors, []);
});

test('a friend sees a card being played as it goes, and a copy of their own plays by their own keys', async (t) => {
  const w = await setUp(t),
    { page, errors, shot } = w;
  const game = await w.make('Runner', GAME, [], [], { width: 400, height: 288 });
  await tab(page, 'b').click();
  const mine = card(page, game).frameLocator('iframe');
  await until(
    'it runs',
    () => mine.locator('#at').textContent(),
    (x) => x === '0 stands',
  );
  await page.waitForTimeout(1500); // Hetu hears that the card ran
  const friend = await previewOf(w, ['from', w.bar, game]),
    theirs = friend.frameLocator('iframe[title="Runner"]:not(.coming)');
  await until(
    'it stands there too',
    () => theirs.locator('#at').textContent(),
    (x) => x === '0 stands',
  );
  // Every place the friend's card shows, as it's drawn. A new page of the card starts a new list.
  const frames = () => friend.frames().filter((f) => f.parentFrame());
  for (const f of frames())
    await f.evaluate(() => {
      const p = document.getElementById('at');
      if (!p) return;
      globalThis.places = [];
      new MutationObserver(() => globalThis.places.push(parseInt(p.textContent, 10))).observe(p, { childList: true });
    });
  const places = async () =>
    (await Promise.all(frames().map((f) => f.evaluate(() => globalThis.places || []).catch(() => [])))).flat();
  await mine.locator('#c').click();
  await page.keyboard.down('d');
  await page.waitForTimeout(1500);
  await shot(friend, 'friend-sees-play');
  const seen = await places();
  await page.keyboard.up('d');
  const end = await until(
    'hers stopped',
    () => mine.locator('#at').textContent(),
    (x) => x.endsWith('stands'),
  );
  assert.ok(seen.length > 30, `${seen.length} pictures of a run, not a few jumps`);
  assert.ok(
    seen.every((x, i) => !i || x >= seen[i - 1]),
    'never back',
  );
  await until(
    'it stops where hers did',
    () => theirs.locator('#at').textContent(),
    (x) => x === end,
  );
  // What the run saved comes a moment later, and its card starts anew without showing another place.
  await until(
    'what it saved',
    () => theirs.locator('#runs').textContent(),
    (x) => x === '1',
  );
  assert.equal(await theirs.locator('#at').textContent(), end);

  // Pressed just while a card starts anew: it's there, and it's the friend's own.
  await mine.locator('#c').press('d');
  await friend.locator('iframe.coming').waitFor({ state: 'attached' });
  await friend.getByRole('button', { name: 'Try it yourself' }).click();
  assert.equal(await friend.locator('iframe.coming').count(), 0, 'no card stays out of sight');
  await until(
    'the copy',
    () => theirs.locator('#at').textContent(),
    (x) => x === '0 stands',
  );
  await theirs.locator('#c').click();
  await friend.keyboard.down('d');
  await until(
    'their keys',
    () => theirs.locator('#at').textContent(),
    (x) => parseInt(x, 10) > 30,
  );
  await friend.keyboard.up('d');
  await shot(friend, 'friend-plays-alone');
  await friend.getByRole('button', { name: 'Follow Fran' }).click();
  const back = await mine.locator('#at').textContent();
  await until(
    'back at hers',
    () => theirs.locator('#at').textContent(),
    (x) => x === back,
  );
  assert.deepEqual(errors, []);
});

test('a preview on a phone, and which of their own pages is shown', async (t) => {
  const { page, errors, bar, got, shot, visit } = await setUp(t);
  await tab(page, 'b').click();
  await until(
    'it runs',
    () => card(page, bar).frameLocator('iframe').locator('#n').textContent(),
    (x) => x.startsWith('0.70'),
  );
  await page.waitForTimeout(1500); // Hetu hears that the card ran
  await card(page, bar).locator('.pane-bar, header').first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Share live…' }).click();
  const win = page.locator('dialog.show-look');
  await win.getByLabel('Your name').fill('Fran');
  await until('it may be looked at', () => win.getByRole('button', { name: 'Preview' }).isEnabled(), Boolean);
  const asked = page.waitForResponse((r) => r.url().endsWith('/friends/preview')),
    opened = page.context().waitForEvent('page');
  await win.getByRole('button', { name: 'Preview' }).click();
  await asked;
  const look = await opened;
  await look.getByText('You see what Fran does, live').waitFor();
  await look.close();
  await win.getByRole('button', { name: 'Close' }).click();
  await page.locator('.show-pill', { hasText: 'Preview' }).waitFor();

  // Another page of theirs, such as on their iPad, takes over.
  const other = await page.context().newPage();
  other.setDefaultTimeout(8000);
  other.on('pageerror', (e) => errors.push(`other: ${e.stack || e}`));
  await other.goto(page.url());
  await tab(other, 'b').click();
  const mine = other.locator('.show-pill', { hasText: 'Show mine' });
  await mine.waitFor({ timeout: 15_000 });
  await mine.click();
  await other.locator('.show-pill', { hasText: 'Preview' }).waitFor();
  await page.locator('.show-pill', { hasText: 'Show mine' }).waitFor({ timeout: 15_000 });

  const link = await other.evaluate(
    async (cards) => {
      const r = await fetch('/desk/api/friends/preview', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ what: { board: 'b', cards, by: 'Fran' } }),
      });
      return (await r.json()).link;
    },
    ['from', bar],
  );
  const phone = await visit(link, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const theirs = phone.frameLocator('iframe[title="Light bar"]:not(.coming)').locator('#n');
  const fade = card(other, 'from').locator('input[type="range"]').first();
  await fade.focus();
  for (let i = 0; i < 20; i++) await other.keyboard.press('ArrowLeft');
  await until(
    'the phone shows the page that took over',
    () => theirs.textContent(),
    (x) => x.startsWith('0.50'),
  );
  const wide = await phone.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(wide <= 390, `${wide} wide`);
  await shot(phone, 'phone-follows');
  await phone.getByRole('button', { name: 'Try it yourself' }).tap();
  await phone.locator('input[type="range"]').first().fill('0.9');
  await until(
    'a copy on a phone',
    () => theirs.textContent(),
    (x) => x.startsWith('0.90'),
  );
  await shot(phone, 'phone-tries');
  assert.equal(got().length, 0, 'a preview emails nobody');
  assert.deepEqual(errors, []);
});

test('a friend looks around by themselves while following, and goes back to the owner', async (t) => {
  const w = await setUp(t),
    { page, errors, bar, shot } = w;
  await tab(page, 'b').click();
  await until(
    'it runs',
    () => card(page, bar).frameLocator('iframe').locator('#n').textContent(),
    (x) => x.startsWith('0.70'),
  );
  await page.waitForTimeout(1500); // Hetu hears that the card ran
  const friend = await previewOf(w, ['from', bar]),
    back = friend.getByRole('button', { name: 'Back to Fran' }),
    view = () => friend.locator('#world').evaluate((n) => n.style.transform),
    settled = async (what) => {
      let was = '';
      return until(what, view, (x) => x === was || ((was = x), false));
    };
  await friend.getByText('You see what Fran does, live').waitFor();
  await friend.waitForTimeout(800);
  const hers = await settled('at hers');
  assert.equal(await back.isVisible(), false);
  assert.ok(Number(/scale\((.+)\)/.exec(hers)[1]) <= 1, 'no larger than on the desk');

  // The wheel, over a card: it zooms in many small steps, as on the desk.
  const at = await friend.locator('section', { hasText: 'Light bar' }).boundingBox(),
    x = at.x + at.width / 2,
    y = at.y + at.height / 2;
  await friend.evaluate(() => {
    globalThis.views = 0;
    new MutationObserver(() => globalThis.views++).observe(document.getElementById('world'), {
      attributeFilter: ['style'],
    });
  });
  await friend.mouse.move(x, y);
  await friend.mouse.wheel(0, 120);
  await back.waitFor();
  assert.notEqual(await settled('zoomed'), hers);
  assert.ok((await friend.evaluate(() => globalThis.views)) > 3, 'not in one jump');
  const zoomed = await view();
  await friend.mouse.down();
  await friend.mouse.move(x - 150, y - 90, { steps: 6 });
  await friend.mouse.up();
  const away = await settled('moved');
  assert.notEqual(away, zoomed);
  await shot(friend, 'friend-looks-around');

  // What the owner does goes on, without taking the friend along.
  const theirs = friend.frameLocator('iframe[title="Light bar"]:not(.coming)').locator('#n'),
    fade = card(page, 'from').locator('input[type="range"]').first();
  await fade.focus();
  for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowLeft');
  await until(
    'still live',
    () => theirs.textContent(),
    (s) => s.startsWith('0.60'),
  );
  assert.equal(await view(), away);
  assert.equal(await friend.locator('input[type="range"]').first().inputValue(), '0.6');
  await friend.locator('section', { hasText: 'Fade' }).click({ force: true });
  assert.equal(await friend.locator('input[type="range"]').first().inputValue(), '0.6', 'nothing on a card is pressed');

  await back.click();
  await back.waitFor({ state: 'hidden' });
  await until('back at hers', view, (v) => v === hers);
  assert.deepEqual(errors, []);
});

test('the window and the pill say which board is live, and that showing another ends it', async (t) => {
  const { page, errors, saved, bar, shot, visit, base } = await setUp(t);
  await tab(page, 'b').click();
  await until(
    'Hetu knows that it ran',
    async () => {
      const { made } = await saved('b').then((b) => b.layout.panes.find((p) => p.id === bar));
      return (await page.request.get(`${base}/desk/api/made/${made}`)).json();
    },
    (x) => x && !JSON.stringify(x).includes('"untried"'),
  );
  const win = page.locator('dialog.show-look:not(.fading)'),
    note = win.locator('.show-which'),
    pill = page.locator('.show-pill');
  const start = async (id, label) => {
    await card(page, id).locator('.pane-bar, header').first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Share live…' }).click();
    await win.getByRole('checkbox', { name: 'Anyone with the link' }).check();
    const go = win.getByRole('button', { name: label, exact: true });
    await until('it may start', () => go.isEnabled(), Boolean);
    return go;
  };
  const first = await start(bar, 'Show live');
  assert.equal(await win.locator('.v-board').textContent(), 'Room');
  assert.equal(await note.isVisible(), false);
  await first.click();
  await passes(page);
  await win.getByText('Nobody is watching yet').waitFor();
  const link = await win.getByRole('textbox', { name: 'Link for anyone' }).inputValue();
  await shot(page, 'which-same');
  await win.getByRole('button', { name: 'Close' }).click();
  const friend = await visit(link);
  await friend.frameLocator('iframe[title="Light bar"]:not(.coming)').locator('#n').waitFor();
  await pill.getByText('Live · 1', { exact: true }).waitFor();

  await tab(page, 'c').click();
  await pill.getByText('Live: Room', { exact: true }).waitFor();
  await shot(page, 'which-pill');
  await pill.click();
  await note.getByText('Friends see “Room”.').waitFor();
  assert.equal(await win.locator('.v-board').textContent(), 'Room');
  await shot(page, 'which-away');
  await note.getByRole('button', { name: 'Go to that board' }).click();
  await pill.getByText('Live · 1', { exact: true }).waitFor();

  await tab(page, 'c').click();
  await start('other', 'Show this instead');
  await note.getByText('“Room” is live now, with 1 watching.').waitFor();
  assert.equal(await win.getByRole('button', { name: 'Preview' }).isVisible(), false);
  await shot(page, 'which-second');
  if (process.env.SHOTS) {
    await page.emulateMedia({ colorScheme: 'dark' });
    await shot(page, 'which-second-dark');
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize({ width: 820, height: 1180 });
    await shot(page, 'which-second-ipad');
    await page.setViewportSize({ width: 390, height: 844 });
    await shot(page, 'which-second-phone');
    await page.setViewportSize({ width: 1440, height: 900 });
  }
  await note.getByRole('button', { name: 'Open what’s live' }).click();
  await win.getByText('1 watching. It ends at').waitFor();
  assert.equal(await win.locator('.v-board').textContent(), 'Room');
  assert.equal(await note.isVisible(), false);
  await win.getByRole('button', { name: 'Close' }).click();

  await tab(page, 'c').click();
  await (await start('other', 'Show this instead')).click();
  await passes(page);
  await friend.getByText('It has ended.').waitFor();
  await win.getByText('Nobody is watching yet').waitFor();
  assert.equal(await note.isVisible(), false);
  await win.getByRole('button', { name: 'Close' }).click();
  await pill.getByText('Live', { exact: true }).waitFor();
  assert.deepEqual(errors, []);
});
