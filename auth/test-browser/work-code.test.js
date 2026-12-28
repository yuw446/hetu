// Claude Code in a Work chat looks into Hetu's own code: from the chat's line through the desk's service to the graph, which has the code packed.
// With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeCode } from '../../src/code/read.js';
import { createApp } from '../../src/server.js';
import { openWithMac } from './mac.js';
import { card, tab } from './use.js';

test('the chat says what it reads of Hetu’s code', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'work-code-')),
    file = 'auth/desk/cords/patch.js';
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'files', path.dirname(file)), { recursive: true });
  fs.writeFileSync(path.join(dir, 'files', file), 'export function plug() {}\n');
  fs.writeFileSync(
    path.join(dir, 'list.json'),
    JSON.stringify({ commit: 'a'.repeat(40), files: [{ file, lines: 1 }] }),
  );
  const graph = createApp(null, { deskToken: 'a'.repeat(40), code: makeCode(dir) });
  await new Promise((r) => {
    graph.listen(0, '127.0.0.1', r);
  });
  t.after(() => graph.close());
  const d = await openWithMac(t, [['first', 'First', { panes: [] }]], {
    scale: 2,
    env: () => ({ GRAPH_URL: `http://127.0.0.1:${graph.address().port}` }),
  });
  const made = await d.agent('artifact_make', {
    name: 'Breath',
    code: '<p>one</p>',
    about: 'It breathes.',
    board: 'first',
  });
  await d.page.reload();
  await tab(d.page, 'first').click();
  await card(d.page, made.card).locator('[data-act="talk"]').click();
  const chat = d.page.locator('.leaf.talk:not(.leaving)'),
    field = chat.locator('.talk-write .chat-field'),
    live = chat.locator('.talk-live');
  await field.fill('Why does Hetu draw my cord like that?');
  await field.press('Enter');
  const job = await d.next(0);
  await d.say(job, { took: true }, { text: 'I’ll look at how Hetu draws cords.', new: true });
  const read = async (ask) => JSON.parse((await d.use(job, 'card_read', { hetu_code: ask })).result.content[0].text);
  assert.deepEqual((await read({ find: 'plug' })).found, [`${file}:1: export function plug() {}`]);
  assert.match((await read({ file })).code, /plug/);
  assert.match((await read({ file: 'auth/.env' })).problem, /no file/);
  await live.locator('.talk-roll > button').first().click();
  await live.locator('li.done').getByText('Read Hetu’s code, “plug”').waitFor();
  await live.locator('li.done').getByText('Read Hetu’s code, cords/patch.js').waitFor();
  await live.locator('li.no').first().waitFor();
  if (process.env.PICTURES) await chat.screenshot({ path: path.join(process.env.PICTURES, 'work-code.png') });
  assert.deepEqual(d.errors, []);
});
