// "Ask before AIs change my boards", for someone else's AI on its own boards (src/agents/own-gate.js): each person's switch is for their own AIs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { POLICY_ENV, bootAuth } from '../helpers.js';
import { makeAi } from '../../src/agents/ai.js';
import { TRIALS, makeBounds } from '../../src/agents/own-gate.js';

const OWNER = 'fran@example.com',
  ANA = 'ana@example.com',
  BO = 'bo@example.com';

/** Ana is signed in on the desk, and they and Bo each have an AI on their own boards. */
async function world(t) {
  const env = { ...POLICY_ENV, OWNER_EMAILS: OWNER, SIGNIN_EMAILS: [OWNER, ANA, BO].join(','), OWN_BOARDS: '1' },
    w = await bootAuth(t, {
      env,
      dev: ANA,
      chained: (x) => makeAi({ ...x, keyFor: () => 'k', readNote: async () => null }),
    });
  await w.call('/login?rd=/');
  const at = `${w.base}/boards/mcp`;
  const ai = async (email) => {
    const { refresh, client } = w.auth._testGrant(email, 'own-boards', at),
      form = { grant_type: 'refresh_token', refresh_token: refresh, client_id: client },
      { access_token: token } = await (await w.call('/oauth/token', { method: 'POST', form })).json();
    const use = async (name, args = {}) => {
      const r = await fetch(at, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
      });
      const { result } = await r.json();
      return result.isError ? { no: result.content[0].text } : result.structuredContent;
    };
    await use('board_make', { name: 'Plan', cards: [{ key: 'a', kind: 'slider' }] });
    return use;
  };
  const send = async (method, body) => {
    const r = await w.call('/desk/api/ais/boards', { method, body, headers: { origin: w.base } });
    return { status: r.status, ...(await r.json()) };
  };
  const cards = (email) => w.desk.list(email).find((b) => b.name === 'Plan').layout.panes;
  return { ...w, ana: await ai(ANA), bo: await ai(BO), send, cards, gate: (email) => w.live.state(email).gate };
}

test('with their switch on, their AI suggests and they applie it, and nobody else’s AI has to', async (t) => {
  const w = await world(t);
  assert.ok((await w.ana('board_add_card', { board: 'Plan', kind: 'wave' })).card);
  assert.equal(w.cards(ANA).length, 2, 'off, it changes boards as ever');
  assert.equal((await w.send('PUT', { on: true })).status, 200);

  const said = await w.ana('board_add_card', { board: 'Plan', kind: 'semantic', prompt: 'Write a poem' });
  assert.equal(said.suggested, true);
  assert.doesNotMatch(JSON.stringify(said), /Fran|\bher\b/);
  assert.ok(!(await w.ana('board_set_card', { board: 'Plan', card: said.card, title: 'Poet' })).no);
  assert.equal(w.cards(ANA).length, 2);
  assert.equal((await w.ana('board_get', { board: 'Plan' })).you_suggested.first_step, 1);

  await w.bo('board_add_card', { board: 'Plan', kind: 'wave' });
  assert.equal(w.cards(BO).length, 2, 'his own switch is off');
  assert.deepEqual([w.gate(BO).offers, w.gate(OWNER).offers], [[], []]);

  const [offer] = w.gate(ANA).offers;
  assert.equal(offer.n, 2);
  assert.equal((await w.send('POST', { do: 'apply', id: offer.id, stamp: offer.stamp, n: 2 })).status, 200);
  const poet = w.cards(ANA).find((p) => p.title === 'Poet');
  assert.ok(poet?.wait, 'it waits for Start all the same');
  const heard = await w.ana('board_get', { board: 'Plan' });
  assert.equal(heard.your_suggestions[0].now, 'The person applied it.');
});

test('a kind that’s closed to their AI can’t be suggested either', async (t) => {
  const w = await world(t);
  await w.send('PUT', { on: true });
  for (const kind of ['webhook', 'note', 'artifact', 'browser'])
    assert.match((await w.ana('board_add_card', { board: 'Plan', kind })).no, /one of/);
  assert.match((await w.ana('board_remove_card', { board: 'Plan' }).catch(() => ({ no: 'no tool' }))).no, /no tool/);
  assert.deepEqual(w.gate(ANA).offers, []);
});

test('a card that a step made is looked at again: closed to their AI since, it can’t be changed by its step’s name', async (t) => {
  const w = await world(t);
  await w.send('PUT', { on: true });
  const { card } = await w.ana('board_add_card', { board: 'Plan', kind: 'semantic', prompt: 'Write a poem' });
  const [offer] = w.gate(ANA).offers;
  assert.equal((await w.send('POST', { do: 'apply', id: offer.id, stamp: offer.stamp, n: 1 })).status, 200);
  const change = () => w.ana('board_set_card', { board: 'Plan', card, title: 'Poet' });
  assert.equal((await change()).suggested, true, 'its step’s name goes on working');
  const [next] = w.gate(ANA).offers;

  const b = w.desk.list(ANA).find((x) => x.name === 'Plan'),
    panes = b.layout.panes.map((p) => (p.app === 'ai' ? { ...p, app: 'hook' } : p));
  assert.notDeepEqual(panes, b.layout.panes);
  assert.equal(w.desk.put(ANA, b.id, { ...b, layout: { ...b.layout, panes } }).status, 200);
  assert.notEqual((await w.send('POST', { do: 'apply', id: next.id, stamp: next.stamp, n: 1 })).status, 200);
  assert.deepEqual(
    w.gate(ANA).offers.filter((o) => o.stamp),
    [],
  );
  await change(); // hears that what waited is gone
  assert.match((await change()).no, /changed on the desk/);
});

test('one suggestion of hers holds fewer steps than the owner’s', async (t) => {
  const w = await world(t);
  await w.send('PUT', { on: true });
  for (let i = 0; i < TRIALS.steps; i++)
    assert.equal((await w.ana('board_add_card', { board: 'Plan', kind: 'wave' })).suggested, true);
  assert.match((await w.ana('board_add_card', { board: 'Plan', kind: 'wave' })).no, /as much as one suggestion holds/);
  assert.equal(w.gate(ANA).offers[0].n, TRIALS.steps);
});

test('trying out is counted for each person, an hour long, also when it fails, and never for an owner', () => {
  let now = 0,
    ms = 0;
  const bounds = makeBounds({ isOwner: (e) => e === OWNER, now: () => now, clock: () => ms });
  assert.equal(bounds(OWNER), null);
  const hold = (e, n) => bounds(e).timed(() => (ms += n));
  hold(ANA, TRIALS.holds - 1);
  assert.equal(bounds(ANA).room(), true);
  assert.throws(() =>
    bounds(ANA).timed(() => {
      ms += 1;
      throw new Error('no');
    }),
  );
  assert.equal(bounds(ANA).room(), false);
  assert.equal(bounds(BO).room(), true);
  now = 3600_001;
  hold(BO, 1);
  assert.equal(bounds(ANA).room(), true);
});
