// Notes in what's shown to a friend (src/friends/notes.js, reading.js): they read them as they change, and a card the notes are plugged into gets each one's words. SHOTS=folder makes pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ME, openDesk } from './open.js';
import { card, tab, until } from './use.js';
import { makePieces } from '../test/pieces.js';

/** Reads the first block of code of each note by itself, so two notes joined into one would lose the second. SCENE=file tries another card with the same inlet. */
const SCENE = `<main class="card-root"><div class="card-look"><p id="n">nothing</p></div></main><script>
  hetu.on('script', (text, parts) => {
    document.getElementById('n').textContent = parts.map((x) => (/\`\`\`\\n([^]*?)\`\`\`/.exec(x.text)?.[1] || x.text).trim()).join(' | ') || 'nothing';
  });
</script>`;
const CODE = process.env.SCENE ? fs.readFileSync(process.env.SCENE, 'utf8').replace(/<link[^>]*>/g, '') : SCENE;
const texts = process.env.SCENE_NOTES?.split(',').map((x) => fs.readFileSync(x, 'utf8')) || [
  '**Alicia:** Is the kitchen open?\n\n[Their portrait](/desk/api/files/1)\n\n```\nbell rings\n```\n\n- [x] rain\n- [ ] soup',
  'Before\n\n```\ndoor shuts\n```',
];

test('a friend reads the notes that are ticked, live, and the card they lead to works', async (t) => {
  const pieces = makePieces(),
    [one, two, other] = [...texts.map((x, i) => `# Script ${i + 1}\n\n${x}`), '# Diary\n\nNot for friends'].map(
      (text) => pieces.store.createNote(ME, { text, by: 'Fran' }),
    );
  let mails;
  const note = (id, piece, title, x) => ({ id, app: 'note', piece: piece.id, title, x, y: 0, w: 360, h: 408 });
  const { page, errors, agent, browser } = await openDesk(
    t,
    [
      [
        'b',
        'Story',
        {
          camera: { x: 20, y: 70, scale: 0.5 },
          panes: [
            note('scriptone1', one, 'Script 1', 816),
            note('scripttwo2', two, 'Script 2', 1216),
            note('diarydiary', other, 'Diary', 1616),
          ],
          cables: [],
        },
      ],
    ],
    {
      ai: true,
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
  const shot = async (p, name) => {
    if (!process.env.SHOTS) return;
    for (const look of ['light', 'dark']) {
      await p.emulateMedia({ colorScheme: look });
      await p.waitForTimeout(700);
      await p.screenshot({ path: `${process.env.SHOTS}/${name}-${look}.png` });
    }
    await p.emulateMedia({ colorScheme: 'light' });
  };
  const made = await agent('artifact_make', {
    ...{ board: 'b', name: 'Scene', about: 'Plays a script', code: CODE, width: 648, height: 456 },
    inlets: [{ name: 'script', type: 'text', label: 'Script', takes: 'many' }],
    cords: ['scriptone1', 'scripttwo2'].map((from) => ({ from, out: 'text', to: 'this', in: 'script' })),
  });
  assert.ok(made.card, JSON.stringify(made));
  await tab(page, 'b').click();
  const scene = card(page, made.card);
  await scene.locator('iframe').waitFor();
  if (!process.env.SCENE) await scene.frameLocator('iframe').getByText('bell rings | door shuts').waitFor();
  await page.waitForTimeout(1500); // Hetu hears that its code ran
  await scene.locator('.pane-bar').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Share live…' }).click();
  const win = page.locator('dialog.show-look');
  await win.getByLabel('Friends', { exact: true }).fill('mira@example.com');
  await win.getByRole('button', { name: 'Add' }).click();
  await win.getByLabel('Your name').fill('Fran');
  await win.getByText('Shown as new: Note').waitFor(); // the notes aren't shown yet
  for (const n of ['Script 1', 'Script 2']) {
    const tick = win.getByRole('checkbox', { name: n });
    assert.equal(await tick.isChecked(), false);
    await tick.check();
  }
  await win.getByText('Live, with what it saved').waitFor(); // and nothing holds the card back any more
  await win.getByText('Live, only to read').first().click();
  await win.getByText('What they read').first().click();
  assert.ok(!(await win.getByLabel('The words of Script 1').textContent()).includes('/desk/'));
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
    await browser.newContext({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 2 })
  ).newPage();
  friend.setDefaultTimeout(8000);
  friend.on('pageerror', (e) => errors.push(`friend: ${e.stack || e}`));
  let got = '';
  friend.on('response', async (r) => {
    if (/board\.js/.test(r.url())) got += await r.text().catch(() => '');
  });
  await friend.goto(/http\S+#\S+/.exec(await mail(1))[0]);
  await friend.getByText('Hetu sent a code').waitFor();
  await friend.getByLabel('Code').fill(/code is (\d{6})/.exec(await mail(2))[1]);
  await friend.getByRole('button', { name: 'Open' }).click();
  const paper = friend.locator('.paper').first(),
    inside = friend.frameLocator('iframe').locator('#n');
  await paper.waitFor();
  if (process.env.SCENE) {
    await friend.waitForTimeout(4000);
    await shot(friend, 'scene-follow');
    await friend.getByRole('button', { name: 'Try it yourself' }).click();
    await friend.waitForTimeout(3000);
    await friend.frameLocator('iframe').locator('#next').click();
    await friend.waitForTimeout(2500);
    await shot(friend, 'scene-alone');
    return;
  }
  await friend.getByText('Is the kitchen open?').first().waitFor();
  assert.equal(await paper.locator('strong').first().textContent(), 'Alicia:');
  await until(
    'the card has each note',
    () => inside.textContent(),
    (x) => x === 'bell rings | door shuts',
  );
  assert.ok(
    !/Not for friends|Diary|Script 1|desk\/api\/files/.test(got),
    'only what was ticked, without its title or private links',
  );
  await shot(friend, 'friend');
  // What's written in it now reaches both.
  const now = pieces.store.get(ME, one.id);
  pieces.store.saveNote(ME, one.id, { text: now.content.replace('bell rings', 'cat sings'), by: 'Fran' });
  await paper.getByText('cat sings').waitFor();
  await page.reload();
  await page.getByRole('button', { name: /Show mine|Live/ }).click();
  await until(
    'the card hears it',
    () => inside.textContent(),
    (x) => x === 'cat sings | door shuts',
  );
  // In a copy of their own the note is theirs to change, and only there.
  await friend.getByRole('button', { name: 'Try it yourself' }).click();
  await friend.locator('section textarea').first().fill('```\nmine\n```');
  await until(
    'their card hears it',
    () => inside.textContent(),
    (x) => x === 'mine | door shuts',
  );
  assert.ok(pieces.store.get(ME, one.id).content.includes('cat sings'));
  await friend.getByRole('button', { name: 'Follow Fran' }).click();
  await paper.getByText('cat sings').waitFor();
  await friend.setViewportSize({ width: 390, height: 760 });
  await shot(friend, 'friend-phone');
  assert.deepEqual(errors, []);
});
