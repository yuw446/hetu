// Code in a card's field, coloured (desk/shared/tint.js), in a real browser: the copy says what the field says, breaks its lines where it does and scrolls along.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const CODE = `<main class="card-root"><div class="card-look text"><textarea class="card-fill-in" id="script" aria-label="Script"></textarea></div></main>
<script>
  const field = document.getElementById('script');
  hetu.code(field, { comment: '#' });
  field.value = '# A plate\\nplate = box(40, "a")\\n';
</script>`;

test('a card’s script has colours, and its field stays a field (hetu.code)', async (t) => {
  const { page, base, errors, agent } = await openDesk(t, [['own', 'Own', { panes: [] }]], { ai: true });
  const made = await agent('artifact_make', {
    board: 'own',
    name: 'Script',
    about: 'A script',
    code: CODE,
    inlets: [],
    outlets: [],
  });
  assert.ok(made.card, JSON.stringify(made));
  await page.goto(base);
  await tab(page, 'own').click();
  const inside = await (await card(page, made.card).locator('iframe').first().elementHandle()).contentFrame(),
    look = () =>
      inside.evaluate(() => {
        const f = document.getElementById('script'),
          over = document.querySelector('.card-code');
        if (!over) return {};
        const paints = {};
        for (const [name, h] of CSS.highlights) if (h.size) paints[name] = [...h].map(String);
        return {
          same: over.textContent === `${f.value}\n`,
          tall: [f.scrollHeight, over.scrollHeight],
          at: [f.scrollTop, over.scrollTop],
          hidden: over.hidden,
          plain: !f.classList.contains('coded'),
          paints: Object.keys(paints).sort().join(' '),
        };
      });
  const first = await until('the text the card put in has colours', look, (x) => x.same);
  assert.equal(first.paints, 'code-call code-comment code-number code-text');

  const field = inside.locator('#script');
  await field.click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type('two = cut(plate, 3)');
  const typed = await look();
  assert.ok(typed.same);
  assert.match(await field.inputValue(), /two = cut\(plate, 3\)$/);
  await page.keyboard.press('ControlOrMeta+z');
  assert.ok((await look()).same, 'undo changes both');

  await field.fill('plug = pipe(8.8 - gap, 8.8 - gap - wall, length + 0.4, segs=96) | align(z, min)\n'.repeat(40));
  await field.evaluate((f) => {
    f.scrollTop = 1e6;
  });
  const long = await until('it scrolls along', look, (x) => x.at[0] > 100 && x.at[0] === x.at[1]);
  assert.equal(long.tall[0], long.tall[1], 'its lines break at the same words');

  await field.fill('');
  assert.equal((await look()).plain, true, 'an empty field shows its own placeholder');
  await field.fill('x'.repeat(40_001));
  assert.equal((await look()).plain, true, 'a very long text is plain');
  assert.deepEqual(errors, []);
});
