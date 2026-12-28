// Picture and Style cards that an invited person's own AI puts on their board (src/agents/own.js). It can't make the picture: that waits for the person.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { POLICY_ENV, bootAuth } from '../helpers.js';
import { makeAi } from '../../src/agents/ai.js';
import { makeStyles } from '../../src/cards/styles.js';

const OWNER = 'fran@example.com',
  ANA = 'ana@example.com';

test('it adds a style and a picture that follows it, and nothing is made or sent before a press', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'own-pictures-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let styles = null;
  const asked = [],
    w = await bootAuth(t, {
      env: { ...POLICY_ENV, OWNER_EMAILS: OWNER, SIGNIN_EMAILS: `${OWNER},${ANA}`, OWN_BOARDS: '1' },
      dev: ANA,
      styled: (x) => (styles = makeStyles({ ...x, dir })),
      chained: (x) =>
        makeAi({ ...x, keyFor: () => 'k', readNote: async () => null, fetchImpl: async (url) => asked.push(url) }),
    }),
    at = `${w.base}/boards/mcp`,
    { refresh, client } = w.auth._testGrant(ANA, 'own-boards', at),
    form = { grant_type: 'refresh_token', refresh_token: refresh, client_id: client },
    { access_token: token } = await (await w.call('/oauth/token', { method: 'POST', form })).json();
  const use = async (name, args) => {
    const r = await fetch(at, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    });
    const { result } = await r.json();
    return result.isError ? { no: result.content[0].text } : result.structuredContent;
  };
  const made = await use('board_make', {
    name: 'Album',
    cards: [
      { key: 's', kind: 'style', look: 'Loose ink lines', never: 'Text' },
      { key: 'one', kind: 'picture', prompt: 'A lamp', shape: 'wide' },
      { key: 'two', kind: 'picture', prompt: 'The lamp at night' },
    ],
    cords: [
      { from: 's', out: 'style', to: 'one', in: 'style' },
      { from: 'one', out: 'image', to: 'two', in: 'image', as: 'Lamp' },
    ],
  });
  assert.ok(made.board_id, JSON.stringify(made));
  assert.doesNotMatch(JSON.stringify(made), /Fran/);
  const { layout } = w.desk.list(ANA).find((b) => b.id === made.board_id),
    pane = (k) => layout.panes.find((p) => p.id === made.cards[k]);
  assert.deepEqual([pane('one').app, pane('one').frame, pane('one').wait], ['paint', 'wide', true]);
  assert.equal(layout.cables.find((c) => c.in === 'image').as, 'Lamp');
  const its = styles.state(ANA, made.cards.s);
  assert.deepEqual([its.look, its.never], ['Loose ink lines', 'Text']);
  assert.equal(styles.state(OWNER, made.cards.s).status, 404, 'it is hers alone');
  const now = await use('board_set_card', {
    board: 'Album',
    card: made.cards.one,
    prompt: 'A tall lamp',
    shape: 'tall',
  });
  assert.equal(now.prompt_before, 'A lamp', JSON.stringify(now));
  assert.deepEqual(asked, []);
});
