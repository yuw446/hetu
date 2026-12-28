// A friend writes in a note during a live show (src/friends/writing.js, desk/friends/wrote.js): the two ticks, their page, taking over, what changed, and going back. SHOTS=folder makes pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ME, openDesk } from './open.js';
import { card, tab, until } from './use.js';
import { makePieces } from '../test/pieces.js';

const BODY =
  'The bell rings. Alicia comes in, wet from the rain.\n\n**Alicia:** Is the kitchen still open?\n\n[Their portrait](/desk/api/files/1)\n\n**Pip:** For you, always.\n\n- [x] rain\n- [ ] soup';

const WAITS = { notes: {}, stopped: { polishing1: 'alicianote' } };
const WIDE = Number(process.env.WIDE) || 480; // the note's width, to look at a narrow one

test('a friend writes in a note they may write in, the owner takes over, sees what changed and goes back', async (t) => {
  const pieces = makePieces(),
    note = pieces.store.createNote(ME, { text: `# Alicia, day 1\n\n${BODY}`, by: 'Fran' }),
    text = () => pieces.store.get(ME, note.id).content;
  let mails;
  const { page, base, errors, browser } = await openDesk(
    t,
    [
      [
        'b',
        'Story',
        {
          camera: { x: 60, y: 90, scale: 1 },
          panes: [
            { id: 'alicianote', app: 'note', piece: note.id, title: 'Alicia, day 1', x: 0, y: 0, w: WIDE, h: 480 },
            { id: 'polishing1', app: 'ai', title: 'Polish the lines', name: 'Polish', x: 600, y: 0, w: 360, h: 408 },
          ],
          cables: [{ from: 'alicianote', out: 'text', to: 'polishing1', in: 'text' }],
        },
      ],
    ],
    {
      passkey: true,
      scale: 2,
      pieces: await pieces.listen(t),
      env: (at, dir) => {
        mails = path.join(dir, 'mails.jsonl');
        return {
          FRIENDS_HOST: `${at}/friends`,
          SITES_HOST: 'hetu.example.com',
          SMTP2GO_API_KEY: 'api-0123456789abcdef',
          ANTHROPIC_API_KEY: 'sk-ant-none',
          NODE_OPTIONS: `--import data:text/javascript,${encodeURIComponent(`import fs from 'node:fs';const f=globalThis.fetch;globalThis.fetch=async(u,o)=>{if(!String(u).includes('smtp2go'))return f(u,o);const b=JSON.parse(o.body);fs.appendFileSync(${JSON.stringify(mails)},JSON.stringify({text:b.text_body})+'\\n');return new Response(JSON.stringify({data:{succeeded:1,email_id:'x'}}),{status:200,headers:{'content-type':'application/json'}});};`)}`,
        };
      },
    },
  );
  const mail = async (n) => {
    const got = () => (fs.existsSync(mails) ? fs.readFileSync(mails, 'utf8').trim().split('\n').map(JSON.parse) : []);
    await until('the email', got, (x) => x.length >= n);
    return got()[n - 1].text;
  };
  const shot = async (p, name) => {
    if (!process.env.SHOTS) return;
    await p.waitForTimeout(500);
    const wide = p.viewportSize();
    for (const look of ['light', 'dark']) {
      await p.emulateMedia({ colorScheme: look });
      await p.waitForTimeout(200);
      await p.screenshot({ path: `${process.env.SHOTS}/${name}-${look}.png` });
    }
    if (p !== page) {
      await p.setViewportSize({ width: 390, height: 760 });
      await p.waitForTimeout(300);
      await p.screenshot({ path: `${process.env.SHOTS}/${name}-phone.png` });
      await p.setViewportSize(wide);
    }
    await p.emulateMedia({ colorScheme: 'light' });
  };
  await tab(page, 'b').click();
  const mine = card(page, 'alicianote');
  await mine.getByText('Is the kitchen still open?').waitFor();
  // The card grows into its place as the board opens. A click before that has Playwright scroll the board, which closes the menu.
  let was = '';
  await until(
    'the card stands still',
    async () => JSON.stringify(await mine.boundingBox()),
    (x) => x === was || ((was = x), false),
  );
  await mine.locator('.pane-bar').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Share live…' }).click();
  const win = page.locator('dialog.show-look');
  await win.getByLabel('Friends', { exact: true }).fill('mira@example.com');
  await win.getByRole('button', { name: 'Add' }).click();
  await win.getByLabel('Your name').fill('Fran');
  // Neither is ticked by itself.
  const shown = win.getByRole('checkbox', { name: 'Alicia, day 1' });
  assert.equal(await shown.isChecked(), false);
  await shown.check();
  await win.getByText('Live, only to read').click();
  const may = win.getByRole('checkbox', { name: /Friends may write in it/ });
  assert.equal(await may.isChecked(), false);
  await may.check();
  await win.getByText('Live, and friends may write in it').waitFor();
  await win.getByText('What they read').click();
  assert.ok(!(await win.getByLabel('The words of Alicia, day 1').textContent()).includes('/desk/'));
  await until('it may start', () => win.getByRole('button', { name: 'Show live' }).isEnabled(), Boolean);
  await shot(page, 'window');
  await win.getByRole('button', { name: 'Show live' }).click();
  await page
    .locator('dialog.sure')
    .getByRole('button', { name: /Touch ID|passkey|Windows Hello|Face ID/ })
    .click();
  await win.getByText('Nobody is watching yet').waitFor();
  await win.getByRole('button', { name: 'Close' }).click();

  const friend = await (
    await browser.newContext({ viewport: { width: 1000, height: 760 }, deviceScaleFactor: 2 })
  ).newPage();
  friend.setDefaultTimeout(8000);
  friend.on('pageerror', (e) => errors.push(`friend: ${e.stack || e}`));
  await friend.goto(/http\S+#\S+/.exec(await mail(1))[0]);
  await friend.getByText('Hetu sent a code').waitFor();
  await friend.getByLabel('Code').fill(/code is (\d{6})/.exec(await mail(2))[1]);
  await friend.getByRole('button', { name: 'Open' }).click();
  const theirs = friend.locator('section').first();
  await theirs.getByText('Is the kitchen still open?').waitFor();
  assert.equal(await theirs.locator('strong').first().textContent(), 'Alicia:');
  await shot(friend, 'friend-reads');
  await theirs.getByRole('button', { name: 'Write' }).click();
  await theirs.getByText('Their portrait').waitFor(); // fixed: its link is only the owner's
  const field = theirs.locator('textarea:visible').last();
  await field.press('End');
  await friend.keyboard.type('\n\n**Pip:** Pumpkin soup. It never asks questions.');
  await until('it’s in the note', text, (x) => x.includes('Pumpkin soup'));
  assert.ok(text().includes('[Their portrait](/desk/api/files/1)'));
  await theirs.getByText('Saved', { exact: true }).waitFor();
  await shot(friend, 'friend-writes');
  // The owner sees the words and who writes, and can't type over them.
  await mine.getByText('It never asks questions.').waitFor({ timeout: 10_000 });
  await mine.getByText('mira is writing').waitFor();
  await mine.locator('.holds.here', { hasText: 'mira' }).waitFor();
  assert.equal(await theirs.locator('.holds.here').count(), 0, 'not round their own');
  // Their caret stands behind the last word.
  await until(
    'the caret',
    () =>
      mine.locator('.notes').evaluate((root) => {
        const c = root.querySelector('.caret-of.here')?.getBoundingClientRect(),
          last = [...root.querySelectorAll('.notes-view > p')].find((p) => p.textContent.includes('never asks')),
          r = document.createRange();
        r.selectNodeContents(last);
        const b = [...r.getClientRects()].at(-1);
        return c ? Math.abs(c.left + 1 - b.right) + Math.abs(c.top - b.top) : 999;
      }),
    (n) => n < 5,
  );
  await shot(page, 'owner-while');
  await mine.locator('.notes-view').click();
  assert.equal(await mine.locator('.notes.writing').count(), 0);
  // Taking over: what the friend typed last still arrives.
  await friend.keyboard.type(' Last words.');
  await mine.getByRole('button', { name: 'Take over' }).click();
  await mine.locator('.notes.writing').waitFor();
  await until('the last words arrived', text, (x) => x.includes('Last words.'));
  await theirs.getByText('Fran is writing').waitFor();
  await theirs.locator('.holds.here', { hasText: 'Fran' }).waitFor();
  await until(
    'hers is gone from the owner’s board',
    () => mine.locator('.holds.here').count(),
    (n) => n === 0,
  );
  await shot(friend, 'friend-waits');
  await page.locator('.stage').click({ position: { x: 20, y: 700 } });
  await mine.getByText('mira wrote here').waitFor({ timeout: 10_000 });
  await theirs.getByRole('button', { name: 'Write' }).waitFor({ timeout: 10_000 });
  await shot(page, 'owner-after');
  await mine.getByRole('button', { name: 'Changes' }).click();
  const seen = page.locator('dialog.wrote-look');
  await seen.locator('ins').first().waitFor();
  assert.match(await seen.textContent(), /Pumpkin soup/);
  await shot(page, 'what-changed');
  await seen.getByRole('button', { name: 'Close' }).click();
  // A card that their words would have started waits for the owner. What stops it is the server's (test/friends/writing.test.js); here it's only the line.
  // The desk hears it anew every few seconds, so that has to say the same.
  let waits = true;
  await page.route('**/desk/api/changes*', async (r) => {
    const got = await r.fetch();
    return got.ok()
      ? r.fulfill({ response: got, json: { ...(await got.json()), ...(waits && { wrote: WAITS }) } })
      : r.fulfill({ response: got });
  });
  await page.route('**/desk/api/friends/wrote', (r) =>
    r.fulfill({ json: { ok: true, wrote: JSON.parse(r.request().postData()).do === 'let' ? null : WAITS } }),
  );
  await mine.getByRole('button', { name: 'Keep it and put this away' }).click();
  const polish = card(page, 'polishing1');
  await polish.getByText('Waits: a friend wrote in').waitFor();
  await shot(page, 'waits');
  waits = false;
  await polish.getByRole('button', { name: 'Let it go on' }).click();
  await polish.locator('.wrote-line').waitFor({ state: 'detached' });
  await page.unroute('**/desk/api/friends/wrote');
  await page.unroute('**/desk/api/changes*');
  // The line is the server's: it's there again on a page that's opened anew.
  await page.reload();
  await mine.getByRole('button', { name: 'Go back' }).click();
  await until('it’s as before', text, (x) => !x.includes('Pumpkin soup'));
  await mine.locator('.wrote-line').waitFor({ state: 'detached' });
  await until(
    'the friend sees that too',
    () => theirs.locator('.paper').textContent(),
    (x) => !x.includes('Pumpkin'),
  );
  assert.deepEqual(errors, []);
  assert.ok(base);
});
