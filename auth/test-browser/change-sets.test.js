// New code of two cards that an AI on Hetu's MCP says goes together (src/agents/change-sets.js), in a real browser: under the cards, in the bar, and with a cord.
// With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openWithMac } from './mac.js';
import { card, tab } from './use.js';

const main = '<main class="card-root"><p id="s"></p></main>',
  says = (words) => `${main}<script>document.getElementById("s").textContent = "${words}"</script>`,
  wave = [{ name: 'wave', type: 'text' }];

for (const size of ['wide', 'phone'])
  test(`an AI’s change to two cards is one offer, used and undone as one (${size})`, async (t) => {
    const d = await openWithMac(t, [['first', 'Neotype Lab', { panes: [], cables: [] }]], { scale: 2 }),
      { page } = d,
      errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const shot = async (name) => {
      if (!process.env.PICTURES) return;
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(process.env.PICTURES, `sets-${size}-${name}.png`) });
    };
    const make = (name, x) =>
      d.agent('artifact_make', {
        ...{ about: name, name, board: 'first', code: says(`${name}, old`), at: { x, y: 0 } },
      });
    const one = await make('Channels', 0),
      two = await make('Lamplight screen', 480);
    await page.reload();
    await tab(page, 'first').click();
    await page.evaluate(async () => {
      const { api } = await import(
        document.querySelector('script[src*="desk.js"]').src.replace('desk.js', 'shared/api.js')
      );
      await api('/desk/api/ais/boards', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ on: true }) }); // prettier-ignore
    });
    const shows = (x, words) => card(page, x.card).frameLocator('iframe').getByText(words).waitFor(),
      asks = (x) => card(page, x.card).locator('.made-asks'),
      send = async (x, other, words, more = {}) => {
        const r = await d.agent('artifact_update', {
          ...{ artifact: x.artifact, from_version: more.from ?? 1, code: says(words), goes_with: [other.artifact] },
          ...{ kind: 'new', changes: words },
          ...more.args,
        });
        assert.equal(r.suggested, true, JSON.stringify(r));
        return r;
      };
    await shows(one, 'Channels, old');
    await shows(two, 'Lamplight screen, old');
    if (size === 'phone') {
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.setViewportSize({ width: 390, height: 780 });
    }

    await send(one, two, 'Channels, new', { args: { outlets: wave } });
    await asks(one).getByText('It goes with “Lamplight screen”, where Claude is still at work.').waitFor();
    await shot('1-half');
    await send(two, one, 'Lamplight screen, new', { args: { inlets: wave } });
    const use = asks(one).getByRole('button', { name: 'Use both' }),
      bar = page.locator('.gate');
    await use.waitFor();
    await bar.getByText(/suggested 2 changes/).waitFor();
    await shot('2-both');
    await page.waitForTimeout(700);
    if (size === 'phone') await bar.getByRole('button', { name: 'Apply' }).click();
    else await use.click();
    await shows(one, 'Channels, new');
    await shows(two, 'Lamplight screen, new');
    await shot('3-used');
    await page.waitForTimeout(700); // the bar takes no press right after it changed its size
    if (size === 'phone') await bar.getByRole('button', { name: 'Undo' }).click();
    else await page.locator('.toast').getByRole('button', { name: /^Undo/ }).click();
    await shows(one, 'Channels, old');
    await shows(two, 'Lamplight screen, old');

    // With a cord, the card leads to the bar, where all of it is listed.
    const from = 3;
    await send(one, two, 'Channels, third', { from, args: { outlets: wave } });
    await send(two, one, 'Lamplight screen, third', {
      from,
      args: { inlets: wave, cords: [{ from: one.card, out: 'wave', to: two.card, in: 'wave' }] },
    });
    await bar.getByText(/suggested 3 changes/).waitFor();
    await page.waitForTimeout(700);
    await bar.getByRole('button', { name: 'Put it away for now' }).click();
    await asks(one).getByRole('button', { name: 'See all of it' }).click();
    await bar.getByRole('button', { name: 'Apply' }).waitFor();
    await shot('4-cord');
    await page.waitForTimeout(700);
    await bar.getByRole('button', { name: 'Apply' }).click();
    await shows(two, 'Lamplight screen, third');
    const { boards } = await (await page.request.get(`${d.base}/desk/api/state`)).json();
    assert.equal(boards.find((b) => b.id === 'first').layout.cables.length, 1);

    // A new site is asked for on its own card, and the bar says so.
    await page.waitForTimeout(700);
    await bar.getByRole('button', { name: 'Close' }).click();
    await send(one, two, 'Channels, fourth', {
      from: 4,
      args: { hosts: ['example.com'], reasons: { 'example.com': 'The tides.' } },
    });
    await send(two, one, 'Lamplight screen, fourth', { from: 4 });
    await bar.getByText('Use the new code of “Channels” on the card first').waitFor();
    assert.equal(await bar.getByRole('button', { name: 'Apply' }).count(), 0);
    if (size === 'phone') await bar.getByRole('button', { name: 'Put it away for now' }).click();
    await shot('5-site');
    if (size === 'wide') {
      // In the list of all that waits it says the same.
      await page.locator('.bar-waits').click();
      const win = page.locator('dialog[open]');
      await win
        .getByRole('button', { name: /Neotype Lab/ })
        .first()
        .click();
      await win.getByText('Use the new code of “Channels” on the card first').waitFor();
      await shot('5-window');
      await page.keyboard.press('Escape');
      await win.waitFor({ state: 'detached' });
    }
    if (size === 'phone') await bar.getByRole('button', { name: 'Look at them' }).click();
    await asks(one).getByRole('button', { name: 'See all of it' }).waitFor();
    await page.waitForTimeout(700);
    await asks(one).getByRole('button', { name: 'Use this first' }).click();
    const rest = bar.getByRole('button', { name: 'Apply' });
    await rest.waitFor();
    await asks(two).getByText('Its other part, in “Channels”, is in use already.').waitFor();
    await shot('6-rest');
    await page.waitForTimeout(700);
    await rest.click();
    await shows(two, 'Lamplight screen, fourth');
    assert.deepEqual(errors, []);
  });
