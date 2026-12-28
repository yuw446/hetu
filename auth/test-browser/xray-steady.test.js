// An answer in X-ray while it's being written (agents/xray.js, shared/settle.js), on a desk in a real browser: what's there already stays as it is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const LAYOUT = {
  panes: [
    { id: 'speed', app: 'slider', name: 'Speed', value: 0.2, x: 0, y: 0, w: 288, h: 168 },
    { id: 'wave', app: 'wave', name: 'Wave', x: 400, y: 0, w: 288, h: 168 },
  ],
  cables: [{ from: 'speed', out: 'level', to: 'wave', in: 'speed' }],
};

test('an answer that’s being written doesn’t blink, and scrolling, selected text and the keyboard stay', async (t) => {
  const { page, errors } = await openDesk(t, [['first', 'First', LAYOUT]]);
  // The page's own fetch, so that the answer can come a piece at a time.
  await page.addInitScript(() => {
    const real = window.fetch,
      minds = [{ who: 'claude', name: 'Claude', model: 'claude-opus-5-6', way: 'metered', ready: true }];
    window.fetch = (url, o = {}) => {
      if (!/\/desk\/api\/xray(\?|$)/.test(String(url))) return real(url, o);
      if ((o.method || 'GET') === 'GET')
        return Promise.resolve(Response.json({ minds, first: minds[0], closed: [], strange: [], opens: [] }));
      return Promise.resolve(
        new Response(
          new ReadableStream({
            start: (c) => {
              window.say = (x) => c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(x)}\n\n`));
              window.end = () => c.close();
            },
          }),
        ),
      );
    };
  });
  await page.reload();
  await tab(page, 'first').click();
  await card(page, 'wave').waitFor();
  await page.locator('.board-xray').click();
  const field = page.locator('.xray-line .chat-field'),
    ask = async (words) => {
      await field.fill(words);
      await until('it can be asked', () => page.locator('.xray [aria-label="Ask"]').isEnabled(), Boolean);
      await field.press('Enter');
      await page.waitForFunction(() => window.say);
      await page.evaluate(() =>
        window.say({ names: { cards: { k1: 'speed', k2: 'wave' }, cords: {}, parts: [], inside: {} } }),
      );
    };
  const settled = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await ask('Why?');
  await page.evaluate(() =>
    window.say({ text: `[[k1]] is first.\n\n${'A line of the answer.\n\n'.repeat(40)}The last` }),
  );
  await settled();
  await page.waitForTimeout(600); // the answer itself fades in once
  await page.evaluate(() => {
    const log = document.querySelector('.xray-log'),
      name = log.querySelector('.xray-name'),
      p = log.querySelectorAll('.chat-text p'),
      last = p[p.length - 1].firstChild;
    window.had = { name, p: p[3], last };
    log.scrollTop = 200;
    name.focus({ preventScroll: true });
    getSelection().setBaseAndExtent(last, 0, last, 8);
    window.least = 1;
    window.look = () => {
      for (const n of log.children) window.least = Math.min(window.least, Number(getComputedStyle(n).opacity));
      requestAnimationFrame(window.look);
    };
    window.look();
  });
  for (const text of [' words', ' come', '.\n\nAnd [[k2]]', ' too.']) {
    await page.evaluate((x) => window.say({ text: x }), text);
    await settled();
  }
  const now = () =>
    page.evaluate(() => {
      const log = document.querySelector('.xray-log');
      return {
        least: window.least,
        top: log.scrollTop,
        same: window.had.name.isConnected && window.had.p.isConnected && window.had.last.isConnected,
        focus: document.activeElement === window.had.name,
        chosen: String(getSelection()),
        end: log.querySelector('.chat-text').textContent.slice(-34),
      };
    });
  const stays = { least: 1, top: 200, same: true, focus: true, chosen: 'The last' };
  const { end, ...first } = await now();
  assert.deepEqual(first, stays);
  assert.match(end, /The last words come\.\s*And 2\s*Wave too\.$/);
  // Another answer after it leaves the first one alone, and a name that takes another's place is pressed as itself.
  await page.evaluate(() => {
    window.say({ done: true, cost: 0.01 });
    window.end();
    delete window.say;
  });
  await page.locator('.xray-wish').waitFor();
  await ask('And now?');
  await page.evaluate(() => window.say({ text: '[[k1]] is it.' }));
  await settled();
  await page.evaluate(() => window.say({ new: true, text: '[[k2]] is it.' }));
  await settled();
  const name = page.locator('.xray-log .chat-answer').last().locator('.xray-name');
  assert.equal(await name.getAttribute('data-key'), 'k2');
  assert.equal(await page.evaluate(() => window.had.p.isConnected), true);
  assert.deepEqual(errors, []);
});
