// Choosing who answers a Semantic card or draws for a Picture card, on a desk in a real browser with a pretend computer. With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openWithMac } from './mac.js';
import { card, tab, until } from './use.js';

const model = (more = {}) => ({ engine: 'model', id: 'llama', name: 'Llama', away: false, plan: false, ...more }),
  maker = (more = {}) => ({ engine: 'picture', id: 'klein', name: 'FLUX klein', away: false, plan: false, ...more });
const shown = (select) => select.evaluate((s) => s.selectedOptions[0]?.textContent ?? '');
const rows = (select) => select.evaluate((s) => [...s.options].map((o) => o.textContent));

for (const [app, field, was, says, offers] of [
  ['ai', 'Who answers', 'Claude (add a key)', 'Llama', [model(), model({ id: 'qwen', name: 'Qwen' })]],
  ['paint', 'Who makes it', 'Gemini (add a key)', 'FLUX klein', [maker(), maker({ id: 'dev', name: 'FLUX dev' })]],
])
  test(`${field}: one pick is enough, and the list follows the computer`, async (t) => {
    const d = await openWithMac(
        t,
        [['b', 'Board', { camera: { x: 40, y: 60, scale: 1 }, panes: [{ id: 'k', app, x: 0, y: 0, w: 640, h: 560 }] }]],
        {},
      ),
      { page } = d,
      k = card(page, 'k'),
      who = k.getByRole('combobox', { name: field }),
      its = k.getByRole('combobox', { name: 'Model' }),
      pane = async () => (await d.saved('b')).layout.panes[0],
      look = async (name) => {
        if (process.env.PICTURES) await k.screenshot({ path: path.join(process.env.PICTURES, `${app}-${name}.png`) });
      };
    await tab(page, 'b').click();
    await k.getByTitle(new RegExp(`^${field}:`)).click();
    await until(
      'it begins as usual',
      () => shown(who),
      (x) => x === was,
    );
    // The computer begins to share models while the choice is open, and has the keyboard.
    await who.focus();
    const mac = await d.back(offers);
    await until(
      'it’s in the list by itself',
      () => rows(who),
      (x) => x.includes('Your computer'),
    );

    await who.focus();
    await who.selectOption('client');
    assert.equal(await shown(who), 'Your computer', 'at once, with the focus still on it');
    assert.equal(await shown(its), `${says} on Fran’s Mac`);
    await until('it’s kept', pane, (p) => p.who === 'client' && /\/(llama|klein)$/.test(p.model));
    await look('picked');

    const second = await its.evaluate((s) => s.options[1].value);
    await its.focus();
    await its.selectOption(second);
    assert.equal(await its.evaluate((s) => s.value), second, 'the model too');
    await until('that’s kept', pane, (p) => p.model === second);

    // One model is switched off there, then the whole computer goes, then it's back.
    await mac.offer({ on: false });
    await until(
      'the list says so',
      () => rows(its),
      (x) => x.every((y) => y.endsWith('(not connected)')),
    );
    assert.ok(
      await k.getByText(/on Fran’s Mac isn’t connected now, so a run waits for it\.$/).isVisible(),
      'in full under the list, which may be too narrow for it',
    );
    await look('off');
    assert.equal(await its.evaluate((s) => s.value), second, 'what was chosen stays');
    await mac.offer();
    await until(
      'and that it’s back',
      () => rows(its),
      (x) => x.every((y) => !y.includes('not connected')),
    );
    mac.leave();
    await until(
      'it’s gone',
      () => shown(who),
      (x) => x === 'Your computer (not connected)',
    );
    assert.deepEqual(d.errors, []);
  });

test('a computer that’s off can still be chosen', async (t) => {
  const d = await openWithMac(t, [
      [
        'b',
        'Board',
        { camera: { x: 40, y: 60, scale: 1 }, panes: [{ id: 'k', app: 'ai', x: 0, y: 0, w: 640, h: 560 }] },
      ],
    ]),
    k = card(d.page, 'k'),
    who = k.getByRole('combobox', { name: 'Who answers' }),
    mac = await d.back([model()]);
  await tab(d.page, 'b').click();
  await k.getByTitle(/^Who answers:/).click();
  mac.leave();
  await until(
    'it’s off',
    () => rows(who),
    (x) => x.includes('Your computer (not connected)'),
  );
  await who.focus();
  await who.selectOption('client');
  assert.equal(await shown(who), 'Your computer (not connected)');
  await until(
    'it’s kept',
    async () => (await d.saved('b')).layout.panes[0],
    (p) => p.who === 'client' && p.model.endsWith('/llama'),
  );
});
