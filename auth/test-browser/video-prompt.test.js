// What they write on a Video card stays there while the server is slow (cards/shot.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const id = 'p-aaaaaaaaaaaa',
  rest = (ms) =>
    new Promise((r) => {
      setTimeout(r, ms);
    });

test('a changed prompt stays when an older answer comes late, or when it can’t be saved', async (t) => {
  const { page, errors } = await openDesk(t, [
      ['own', 'Own', { panes: [{ id, app: 'shot', x: 0, y: 0, w: 800, h: 600 }] }],
    ]),
    slow = { get: 0, put: 0, fails: false },
    seen = { gets: 0, puts: 0, saved: 0 };
  await page.route(`**/desk/api/shots/cards/${id}`, async (r) => {
    const { get, put, fails } = slow;
    if (r.request().method() === 'PUT') {
      seen.puts++;
      if (fails) await r.fulfill({ status: 500, json: { error: 'Try again.' } });
      else {
        await rest(put);
        await r.continue();
      }
      seen.saved++;
      return;
    }
    const said = await r.fetch(),
      run = { id: 'r', at: Date.now(), state: 'working', about: 0.1 };
    seen.gets++;
    await rest(get);
    await r.fulfill({ response: said, json: { ...(await said.json()), runs: [run] } });
  });
  await tab(page, 'own').click();
  const ask = card(page, id).getByLabel('What to show'),
    write = async (text) => {
      const n = seen.saved;
      await ask.fill(text);
      await ask.evaluate((x) => x.blur());
      return () =>
        until(
          'saved',
          () => seen.saved,
          (x) => x > n,
        );
    },
    // While a clip is made the card is asked for every 3 seconds.
    askedAgain = async () => {
      const n = seen.gets;
      await until(
        'asked again',
        () => seen.gets,
        (x) => x > n,
      );
    },
    stays = async (text, ms) => {
      for (const end = Date.now() + ms; Date.now() < end; await rest(50)) assert.equal(await ask.inputValue(), text);
    };
  await (
    await write('the first words')
  )();
  await rest(500);

  // Asked before the change, answered after it was saved.
  slow.get = 2500;
  await askedAgain();
  slow.get = 0;
  await (
    await write('the second words')
  )();
  await stays('the second words', 4000);

  // Asked and answered while the save is on its way.
  slow.put = 5000;
  const n = seen.puts,
    saved = await write('the third words');
  await until(
    'being saved',
    () => seen.puts,
    (x) => x > n,
  );
  await askedAgain();
  await stays('the third words', 1000);
  await saved();
  await stays('the third words', 1500);

  // Asked while the save is on its way, answered only after it.
  Object.assign(slow, { put: 1500, get: 4000 });
  const puts = seen.puts,
    kept = await write('words in between');
  await until(
    'being saved again',
    () => seen.puts,
    (x) => x > puts,
  );
  await askedAgain();
  await kept();
  await stays('words in between', 5000);
  slow.get = 0;

  // Not saved: the words stay, and the card says so.
  slow.fails = true;
  await (
    await write('the fourth words')
  )();
  await askedAgain();
  await stays('the fourth words', 1000);
  await card(page, id).getByText('Not saved').waitFor();
  assert.deepEqual(errors, []);
});
