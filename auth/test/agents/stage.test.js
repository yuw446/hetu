// How far an AI card's run is, for the tag over the card (desk/agents/stage.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { stageOf } from '../../desk/agents/stage.js';

const run = (more = {}) => ({ state: 'running', run: 'r1', ...more }),
  at = (more = {}) => ({ on: 'Not', began: 5, ...more });

test('a run on a computer of hers goes from sending to writing', () => {
  const x = { app: 'ai', mine: true },
    is = (more) => stageOf({ ...x, ...more })?.is;
  assert.equal(is({ c: {} }), undefined);
  assert.equal(is({ c: {}, sending: true }), 'sending', 'before the server has answered');
  assert.equal(is({ c: run(), at: at() }), 'sending');
  assert.equal(is({ c: run(), at: at({ got: true }) }), 'starting');
  assert.equal(is({ c: run(), at: at({ got: true, begun: true }) }), 'thinking');
  assert.equal(is({ c: run({ partial: 'The' }), at: at({ got: true, begun: true }) }), 'writing');
  assert.equal(is({ c: { state: 'done', run: 'r1' } }), undefined);
});
test('it says the computer and since when, also once the job there is over', () => {
  const had = stageOf({ app: 'ai', mine: true, c: run({ partial: 'The' }), at: at({ got: true }) });
  assert.deepEqual([had.on, had.since, had.icon, had.says], ['Not', 5, 'pencil', 'Writing']);
  const then = stageOf({ app: 'ai', mine: true, c: run(), at: null, had });
  assert.deepEqual([then.is, then.on, then.since], ['writing', 'Not', 5], 'no step back');
  const again = stageOf({ app: 'ai', mine: true, c: run({ run: 'r2' }), at: null, had });
  assert.deepEqual([again.is, again.on, again.since], ['sending', '', null], 'a new run begins anew');
});
test('a page that doesn’t know their computers’ jobs doesn’t say “Sending” all along', () =>
  assert.equal(stageOf({ app: 'ai', mine: true, c: run(), at: undefined }).is, 'thinking'));
test('a service has no computer to start, and each kind of card has its own words', () => {
  assert.deepEqual(
    ['ai', 'paint', 'route', 'note'].map((app) => stageOf({ app, c: run({ began: 7 }) })?.says),
    ['Thinking', 'Making it', 'Deciding', undefined],
  );
  assert.equal(stageOf({ app: 'ai', c: run({ began: 7 }) }).since, 7);
  assert.equal(stageOf({ app: 'ai', c: run({ wants: 'x' }) }).says, 'Waiting for a picture');
  const step = stageOf({ app: 'ai', c: run({ steps: [{ state: 'live', text: 'Reading a note' }] }) });
  assert.deepEqual([step.icon, step.says], ['pointer', 'Reading a note']);
});
