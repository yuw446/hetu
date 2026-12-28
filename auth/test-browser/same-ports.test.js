// Typing on a card leaves its sockets alone (cords/same-ports.js), on a desk in a real browser: none is made anew, fades or loses the keyboard.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const at = (id, app, x, y, more = {}) => ({ id, app, x, y, w: 384, h: 336, ...more }),
  cord = (from, out, to, name) => ({ from, out, to, in: name });

test('a key typed in a Switch or a prompt makes no socket flash', async (t) => {
  const { page, errors, saved } = await openDesk(
    t,
    [
      [
        'own',
        'Own',
        {
          panes: [
            at('ask', 'ai', 0, 0),
            at('way', 'route', 480, 0, { ways: ['book', 'film'], by: 'claude' }),
            at('one', 'ai', 0, 480),
            at('two', 'ai', 480, 480),
            at('else', 'ai', 960, 480),
          ],
          cables: [
            cord('ask', 'text', 'way', 'text'),
            cord('way', 'r1', 'one', 'text'),
            cord('way', 'r2', 'two', 'text'),
            cord('way', 'else', 'else', 'text'),
          ],
        },
      ],
    ],
    { ai: true },
  );
  await tab(page, 'own').click();
  const way = card(page, 'way'),
    ask = card(page, 'ask'),
    ports = (of) => of.locator(':scope > .port').evaluateAll((all) => all.map((x) => x.dataset.port));
  await way.locator('.ai-way input').first().waitFor();
  await until(
    'every cord is plugged in',
    () => page.locator('.port.plugged').count(),
    (n) => n === 8,
  );
  await page.waitForTimeout(600);
  await page.evaluate(() => {
    window.seen = [];
    const port = (n) => n.matches?.('.port, .port-row');
    new MutationObserver((all) => {
      for (const m of all)
        for (const n of [...m.removedNodes, ...m.addedNodes])
          if (port(n)) window.seen.push(`${n.isConnected ? 'came' : 'went'} ${n.className}`);
    }).observe(document.querySelector('.stage'), { subtree: true, childList: true });
    document.addEventListener('transitionrun', (e) => {
      if (e.target.closest('.port') && /color|opacity/.test(e.propertyName))
        window.seen.push(`${e.propertyName} ${e.target.closest('.port').className}`);
    });
  });
  const seen = () => page.evaluate(() => window.seen.splice(0));

  await way.locator('.ai-way input').first().click();
  await page.waitForTimeout(300);
  await seen();
  await page.keyboard.type('Jumbo juice', { delay: 40 });
  await page.waitForTimeout(300);
  assert.deepEqual(await seen(), [], 'typing in an option');
  assert.match(await way.locator('.port[data-port="r1"]').getAttribute('aria-label'), /Jumbo juice/);

  // One more way out: only its own socket is new, and it's in its place.
  await way.getByRole('button', { name: 'Add a way out' }).click();
  await until(
    'the third way has a socket',
    () => ports(way),
    (all) => all.includes('r3'),
  );
  assert.deepEqual(await ports(way), ['text', 'run', 'key-in', 'r1', 'r2', 'r3', 'else', 'choice']);
  await page.waitForTimeout(300);
  assert.deepEqual(
    (await seen()).filter((x) => !x.startsWith('came')),
    [],
  );
  const lefts = await way
    .locator(':scope > .port.out')
    .evaluateAll((all) => all.map((x) => x.getBoundingClientRect().x));
  assert.deepEqual(
    lefts,
    lefts.toSorted((a, b) => a - b),
  );
  // The first way goes: its cord too, and the second moves up.
  await way.getByRole('button', { name: 'Remove way 1' }).click();
  await until(
    'the cords after it moved up',
    async () => (await saved('own')).layout.cables.filter((c) => c.from === 'way').map((c) => `${c.out} ${c.to}`),
    (all) => all.join() === 'r1 two,else else',
  );
  assert.deepEqual(
    await way.locator(':scope > .port.out.plugged').evaluateAll((all) => all.map((x) => x.dataset.port)),
    ['r1', 'else'],
  );

  // A placeholder in a prompt is a socket of its own; what's typed after it changes its name and no socket.
  const words = ask.locator('textarea').first();
  await words.click();
  await page.waitForTimeout(300);
  await seen();
  await page.keyboard.type('Hello {{name}} and more', { delay: 30 });
  await until(
    'the placeholder has a socket',
    () => ports(ask),
    (all) => all.includes('b1'),
  );
  await page.waitForTimeout(300);
  const made = await seen();
  assert.equal(
    made.filter((x) => x.startsWith('came port ') && !x.startsWith('came port-row')).length,
    1,
    made.join('\n'),
  );
  assert.equal(made.filter((x) => !x.startsWith('came')).length, 0, made.join('\n'));
  assert.deepEqual(errors, []);
});
