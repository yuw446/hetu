// The owner sees where a friend's caret is in a note they both have open (desk/friends/carets.js, my-caret.js), in real pages. SHOTS=folder makes pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ME, openDesk } from './open.js';
import { card, tab, until } from './use.js';
import { makePieces } from '../test/pieces.js';

const BODY = `The bell rings. **Alicia:** Is the kitchen *still* open? They shake the rain from their coat and looks around.

[Portrait](/desk/api/files/1)

- [x] rain
- [ ] soup

## Later

**Pip:** For you, always.`;

test('a friend’s caret stands in the owner’s note at the same letter', async (t) => {
  const pieces = makePieces(),
    note = pieces.store.createNote(ME, { text: `# Day 1\n\n${BODY}`, by: 'Fran' }),
    text = () => pieces.store.get(ME, note.id).content;
  let mails;
  const { page, errors, browser } = await openDesk(
    t,
    [
      [
        'b',
        'Story',
        {
          camera: { x: 80, y: 90, scale: 1 },
          panes: [
            {
              id: 'daynote01',
              app: 'note',
              piece: note.id,
              title: 'Day 1',
              x: 0,
              y: 0,
              w: Number(process.env.WIDE) || 384,
              h: 408,
            },
          ],
          cables: [],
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
  const mine = card(page, 'daynote01'),
    caret = mine.locator('.caret-of.here');
  const shot = async (name) => {
    if (!process.env.SHOTS) return;
    for (const look of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: look });
      await page.waitForTimeout(250);
      await page.screenshot({ path: `${process.env.SHOTS}/${name}-${look}.png` });
    }
  };
  await tab(page, 'b').click();
  await mine.getByText('The bell rings.').waitFor();
  await page.waitForTimeout(600);
  await mine.locator('.pane-bar').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Share live…' }).click();
  const win = page.locator('dialog.show-look');
  await win.getByRole('radio', { name: /Work together/ }).check();
  await win.getByLabel('Friends', { exact: true }).fill('mira@example.com');
  await win.getByRole('button', { name: 'Add' }).click();
  await win.getByLabel('Your name').fill('Fran');
  await win.getByRole('checkbox', { name: 'Day 1' }).check();
  await win.getByText('Live, and friends may write in it').waitFor();
  await until('it may start', () => win.getByRole('button', { name: 'Show live' }).isEnabled(), Boolean);
  await win.getByRole('button', { name: 'Show live' }).click();
  await page
    .locator('dialog.sure')
    .getByRole('button', { name: /Touch ID|passkey|Windows Hello|Face ID/ })
    .click();
  await win.getByText('Nobody is watching yet').waitFor();
  await win.getByRole('button', { name: 'Close' }).click();

  const friend = await (await browser.newContext({ viewport: { width: 1100, height: 760 } })).newPage();
  friend.setDefaultTimeout(8000);
  friend.on('pageerror', (e) => errors.push(`friend: ${e.stack || e}`));
  await friend.goto(/http\S+#\S+/.exec(await mail(1))[0]);
  await friend.getByText('Hetu sent a code').waitFor();
  await friend.getByLabel('Code').fill(/code is (\d{6})/.exec(await mail(2))[1]);
  await friend.getByRole('button', { name: 'Open' }).click();
  const theirs = friend.locator('.pane').first();
  await theirs.getByText('The bell rings.').click();
  const box = theirs.locator('.notes.writing [contenteditable=true]').first();
  await box.waitFor();

  /** Put their caret after these words, with the mouse's own selection. */
  const go = (words) =>
    box.evaluate((root, w) => {
      root.focus();
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n; (n = walk.nextNode());) {
        const i = n.data.indexOf(w);
        if (i >= 0) return getSelection().collapse(n, i + w.length);
      }
      throw new Error(`no ${w}`);
    }, words);
  /** How far the drawn caret is from the end of these words in the owner's note: [x, y]. */
  const off = (words) =>
    mine.locator('.notes').evaluate((root, w) => {
      const walk = document.createTreeWalker(root.querySelector('.notes-view'), NodeFilter.SHOW_TEXT),
        c = root.querySelector('.caret-of.here')?.getBoundingClientRect();
      for (let n; c && (n = walk.nextNode());) {
        const i = n.data.indexOf(w);
        if (i < 0) continue;
        const r = document.createRange();
        r.setStart(n, i + w.length - 1);
        r.setEnd(n, i + w.length);
        const b = r.getBoundingClientRect();
        return [Math.abs(c.left + c.width / 2 - b.right), Math.abs(c.top - b.top)];
      }
      return [999, 999];
    }, words);
  const at = (words) =>
    until(
      `the caret after “${words}”`,
      () => off(words),
      ([x, y]) => x < 3 && y < 3,
    );

  for (const words of ['The bell', 'the kitchen', 'still', 'from their co', 'rain', 'sou', 'Later', 'For you']) {
    await go(words);
    await at(words);
    if (words === 'The bell' || words === 'from their co') await shot(`caret-${words.split(' ').at(-1)}`);
  }
  assert.equal(await caret.locator('span').textContent(), 'mira');

  // What they type comes with the caret behind it.
  await go('For you, always.');
  await friend.keyboard.type(' Soup?');
  await until('it’s in the note', text, (x) => x.includes('always. Soup?'));
  await at('always. Soup?');
  await mine.locator('.holds.here', { hasText: 'mira' }).waitFor();
  assert.equal(await caret.locator('span').isVisible(), false, 'the line round the card says the name');
  await shot('caret-writing');
  await friend.keyboard.press('Enter');
  await until(
    'on the new line',
    () =>
      mine.locator('.notes').evaluate((root) => {
        const c = root.querySelector('.caret-of.here')?.getBoundingClientRect(),
          p = [...root.querySelectorAll('.notes-view > p')].at(-1).getBoundingClientRect();
        return c ? [c.top - p.bottom, Math.abs(c.left - p.left)] : [-99, 99];
      }),
    ([y, x]) => y >= 0 && y < 30 && x < 3,
  );
  await shot('caret-new-line');

  // Zoomed out it's still there, and it goes when they leave the note.
  await go('The bell');
  await page.locator('.stage').hover({ position: { x: 700, y: 600 } });
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, 200);
  await page.keyboard.up('Control');
  await at('The bell');
  // With a line that takes long to read, and a place that changes all the time, the owner's desk has most of its time left.
  const slow = await page.evaluate(async () => {
    const { makeCarets } = await import('/desk/friends/carets.js'),
      pane = document.createElement('div'),
      notes = Object.assign(document.createElement('div'), { className: 'notes' }),
      view = Object.assign(document.createElement('article'), { className: 'notes-view' }),
      p = document.createElement('p'),
      body = '['.repeat(5000);
    p.textContent = body;
    view.append(p);
    notes.append(view);
    pane.append(notes);
    document.body.append(pane);
    const blocks = [p];
    notes.card = { read: () => ({ body, blocks }) };
    const carets = makeCarets({ paneOf: () => pane });
    let most = 0,
      busy = 0;
    const until = performance.now() + 3000;
    const watch = new PerformanceObserver((l) => l.getEntries().forEach((e) => (busy += e.duration)));
    watch.observe({ entryTypes: ['longtask'] });
    for (let i = 0; performance.now() < until; i++) {
      const t0 = performance.now();
      carets.show([1, 2, 3].map((by) => ({ card: 'x', by, name: 'x', at: [0, i + by] })));
      most = Math.max(most, performance.now() - t0);
      await new Promise((go) => setTimeout(go, 50));
    }
    carets.clear();
    pane.remove();
    return { most, busy };
  });
  assert.ok(slow.busy < 1200, JSON.stringify(slow));
  await friend.locator('.stage').click({ position: { x: 800, y: 600 } });
  await until(
    'gone',
    () => caret.count(),
    (n) => n === 0,
  );
  assert.deepEqual(errors, []);
});
