// A friend leaves a request on a card they're shown, and its owner accepts it (desk/friends/visitor-wishes.js). SHOTS=folder makes pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openWithMac } from './mac.js';
import { ADMIN_TOKEN } from './open.js';
import { passes, setUp } from './showing.js';
import { card, tab, until } from './use.js';

/** Show the light bar to Mira, who opens it. */
async function shown(t, open) {
  const its = await setUp(t, open),
    { page, base, saved, bar, mail, visit } = its;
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
  const win = page.locator('dialog.show-look');
  await win.getByLabel('Friends', { exact: true }).fill('mira@example.com');
  await win.getByRole('button', { name: 'Add' }).click();
  await win.getByLabel('Your name').fill('Fran');
  await win.getByRole('checkbox', { name: 'Fade' }).waitFor();
  await until('it may start', () => win.getByRole('button', { name: 'Show live' }).isEnabled(), Boolean);
  await win.getByRole('button', { name: 'Show live' }).click();
  await passes(page);
  await win.getByText('Nobody is watching yet').waitFor();
  const link = /http\S+#\S+/.exec((await mail(1)).text)[0];
  await win.getByRole('button', { name: 'Close' }).click();
  const friend = await visit(link);
  await friend.getByLabel('Code').fill(/code is (\d{6})/.exec((await mail(2)).text)[1]);
  await friend.getByRole('button', { name: 'Open' }).click();
  await friend.getByText('You see what Fran does, live').waitFor();
  return { ...its, win, friend };
}

test('a friend leaves a request, the owner accepts it, and says that it’s done', async (t) => {
  const { page, base, errors, bar, shot, friend, win, say, next } = await shown(t, openWithMac),
    WISH = 'Could it breathe slowly when nobody is touching it, like it’s asleep?';
  /** The same on a phone, and dark. */
  const looks = async (p, name, wide) => {
    if (!process.env.SHOTS) return;
    await shot(p, name);
    await p.setViewportSize({ width: 390, height: 760 });
    await shot(p, `${name}-phone`);
    await p.setViewportSize(wide);
    await p.emulateMedia({ colorScheme: 'dark' });
    await shot(p, `${name}-dark`);
    await p.emulateMedia({ colorScheme: 'light' });
  };
  const theirs = { width: 1100, height: 800 };
  await looks(friend, 'wish-1-rest', theirs);
  // On a phone nothing at the bottom lies over the rest, also with Start over among the zoom buttons.
  const apart = () =>
    friend.evaluate(() => {
      const at = ['#point', '.zoom', '.privacy'].map((x) => document.querySelector(x).getBoundingClientRect());
      return at.every((a, i) =>
        at.every((b, j) => i === j || a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top),
      );
    });
  await friend.setViewportSize({ width: 360, height: 700 });
  assert.ok(await apart());
  await friend.getByRole('button', { name: 'Try it yourself' }).click();
  await friend.getByRole('button', { name: 'Start over' }).waitFor();
  assert.ok(await apart());
  await shot(friend, 'wish-1-own-phone');
  await friend.getByRole('button', { name: 'Follow Fran' }).click();
  await friend.setViewportSize(theirs);
  await friend.getByRole('button', { name: 'Leave a request' }).click();
  await shot(friend, 'wish-2-choose');
  await friend.getByRole('button', { name: 'Light bar' }).click();
  await friend.getByLabel('Your request for Light bar').fill(WISH);
  await looks(friend, 'wish-3-write', theirs);
  await friend.getByRole('button', { name: 'Send' }).click();
  await friend.getByText('Fran has your request').waitFor();
  await shot(friend, 'wish-4-left');

  const tag = card(page, bar).getByRole('button', { name: /^A visitor’s request/ });
  await tag.waitFor({ timeout: 15_000 });
  await shot(page, 'wish-5-tag');
  await tag.click();
  await page.waitForTimeout(700); // its buttons take no press right away
  const panel = page.getByRole('dialog', { name: 'A visitor’s request for Light bar' });
  await panel.getByText(WISH).waitFor();
  await panel.getByText('mira@example.com').waitFor();
  await shot(page, 'wish-6-panel');
  if (process.env.SHOTS) {
    await page.emulateMedia({ colorScheme: 'dark' });
    await shot(page, 'wish-6-panel-dark');
    await page.emulateMedia({ colorScheme: 'light' });
    const wide = page.viewportSize();
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 390, height: 760 });
    await shot(page, 'wish-5-tag-phone');
    await tag.click();
    await shot(page, 'wish-6-panel-phone');
    await page.keyboard.press('Escape');
    await page.setViewportSize(wide);
    await page.waitForTimeout(500);
    await tag.click();
    await page.waitForTimeout(700);
  }
  // The owner comments first, and the friend answers. Nothing is accepted by that.
  const field = panel.getByLabel('Add a comment');
  await field.fill('Only when the lamp is on?');
  await panel.getByRole('button', { name: 'Accept' }).click();
  await panel.getByText('Not sent to mira. Press Accept again').waitFor(); // it isn't accepted by that
  await shot(page, 'wish-7-own');
  await panel.getByRole('button', { name: 'Send the comment' }).click();
  await panel.locator('li', { hasText: 'Only when the lamp is on?' }).waitFor();
  assert.equal(await field.inputValue(), '');
  await friend.getByText('Fran commented on your request').waitFor();
  await looks(friend, 'talk-1-notice', theirs);
  await friend.getByRole('button', { name: 'Comments on your requests, with a new one' }).waitFor({ timeout: 20_000 });
  await looks(friend, 'talk-2-rest', theirs);
  await friend.setViewportSize({ width: 360, height: 700 });
  assert.ok(await apart());
  await friend.setViewportSize(theirs);
  await friend.getByRole('button', { name: 'Comments on your requests' }).click();
  await friend.getByLabel('Reply to Fran').fill('Yes, and very slowly. Like something that sleeps.');
  await looks(friend, 'talk-3-panel', theirs);
  await friend.getByRole('button', { name: 'Send' }).click();
  await friend.locator('li', { hasText: 'Yes, and very slowly' }).waitFor();
  await panel.locator('li', { hasText: 'Yes, and very slowly' }).waitFor({ timeout: 15_000 });
  await shot(page, 'talk-4-owner');
  if (process.env.SHOTS) {
    const wide = page.viewportSize();
    await page.emulateMedia({ colorScheme: 'dark' });
    await shot(page, 'talk-4-owner-dark');
    await page.emulateMedia({ colorScheme: 'light' });
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 390, height: 760 });
    await tag.click();
    await shot(page, 'talk-4-owner-phone');
    await page.keyboard.press('Escape');
    await page.setViewportSize(wide);
    await page.waitForTimeout(500);
    await shot(page, 'talk-5-tag');
    await tag.click();
    await page.waitForTimeout(700);
  }
  await field.fill('Keep it below half');
  await panel.getByRole('button', { name: 'Accept' }).click();
  await panel.getByText('Press Accept again to give it to Claude Code as your instructions').waitFor();
  await page.waitForTimeout(700);
  await panel.getByRole('button', { name: 'Accept' }).click();
  await friend.getByText('Fran accepted your request').waitFor();
  await shot(friend, 'wish-8-taken');
  await tag.waitFor({ state: 'detached' });
  const said = page.locator('.talk-came');
  await said.getByText(WISH).waitFor();
  await said.getByText('mira@example.com').waitFor();
  await said.getByText('Only when the lamp is on?').waitFor();
  await page.getByText('Keep it below half').first().waitFor();
  await shot(page, 'wish-9-chat');

  // Claude Code on the owner's computer makes it, and the owner says so.
  const job = await next(0);
  await say(job, { took: true });
  assert.match(job.request.words, /"visitor_wrote":\{"words":"Could it breathe/);
  assert.doesNotMatch(job.request.words, /mira/, 'nor whose it is');
  await say(job, { text: 'It breathes slowly now, while the lamp is on.', new: true }, { done: true });
  const grant = page.getByRole('button', { name: 'Tell the visitor it’s done' });
  await grant.waitFor({ timeout: 15_000 });
  await shot(page, 'wish-9b-done');
  await grant.click();
  await friend.getByText('Your request is done').waitFor();
  await shot(friend, 'wish-9c-granted');
  await grant.waitFor({ state: 'detached' });

  // Switched off, the friend's button goes at once.
  await page.keyboard.press('Escape');
  await page.locator('.show-pill').click();
  await win.getByLabel('They may leave requests').waitFor();
  await until('it’s filled in', () => win.getByRole('button', { name: 'Update' }).isEnabled(), Boolean);
  await shot(page, 'wish-10-window');
  await win.getByLabel('They may leave requests').uncheck();
  await friend.getByRole('button', { name: 'Leave a request' }).waitFor({ state: 'detached' });

  // Cut off from Hetu, the friend is out at once, and as the only one that ends it.
  const cut = await fetch(`${base}/admin/cutoff`, {
    method: 'POST',
    headers: { authorization: `Bearer ${ADMIN_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'mira@example.com' }),
  });
  assert.equal(cut.status, 200, await cut.text());
  await friend.getByText('It has ended.').waitFor();
  await page.locator('.show-pill').waitFor({ state: 'hidden' });
  assert.deepEqual(errors, []);
});
