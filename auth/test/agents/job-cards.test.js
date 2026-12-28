// Job cards: work that Claude Code does again each time something sets it off (src/agents/job-cards.js, ai-job.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeAi } from '../../src/agents/ai.js';
import { keepLook, LAYOUT_VERSION, migrate } from '../../desk/boards/layout.js';
import { boot, until, E } from './agent-boot.js';

const GOAL = 'The dial says two.';
async function jobbed(t, { limits = {}, start = true, most = 3, near = false, foreign = false } = {}) {
  const b = await boot(t, { limits });
  const { desk, db, made } = b.site;
  const ai = makeAi({
    db,
    desk,
    halted: () => (b.box.halted ? 1 : 0),
    isOwner: (e) => e === E,
    allowed: (e) => e === E,
    trail: { act: (x) => b.trail.push(x), tell: (x) => b.trail.push(x) },
  });
  ai.withJobs({ made: foreign ? { ...made, foreign: () => true } : made, talks: b.talks, agent: b.agent });
  const board = desk.list(E).find((x) => x.layout.panes.some((p) => p.id === b.one)).id;
  const layout = () => desk.list(E).find((x) => x.id === board).layout;
  const put = (change) => {
    const now = desk.list(E).find((x) => x.id === board),
      l = structuredClone(now.layout);
    change(l);
    const r = desk.put(E, board, { name: now.name, position: now.position, layout: l, version: now.version });
    assert.equal(r.status, 200, JSON.stringify(r));
  };
  put((l) => {
    l.panes.push(
      { id: 'p-go', app: 'button', x: 0, y: 900, w: 288, h: 192 },
      { id: 'p-job', app: 'job', x: 400, y: 900, w: 360, h: 408 },
    );
    l.cables.push({ from: 'p-go', out: 'trigger', to: 'p-job', in: 'run' });
  });
  const act = (a) => ai.job(E, 'p-job', a),
    info = () => ai.state(E, board).cards.find((c) => c.card === 'p-job').job,
    card = () => ai.state(E, board).cards.find((c) => c.card === 'p-job'),
    press = () => ai.run(E, board, 'p-go', 'you');
  const save = (more = {}) => act({ do: 'save', goal: GOAL, target: b.one, near, most, ...more });
  if (start) {
    assert.equal(save().status, 200);
    assert.equal(act({ do: 'start' }).status, 200);
  }
  await b.join();
  await b.offers();
  /** One run, to its end. */
  async function run(words, { suggest = '', fail = null } = {}) {
    const n = b.jobs.length;
    assert.equal(press().status, 200);
    const job = await b.next(n);
    if (suggest) {
      await b.use(job, 'card_read');
      const s = await b.use(job, 'card_suggest', { code: suggest, changes: 'It says two.' });
      assert.ok(s.suggested, JSON.stringify(s));
    }
    await b.say(job, { took: true }, ...(fail ? [{ error: fail }] : [{ text: words, new: true }, { done: true }]));
    await until(() => !info().on);
    return job;
  }
  return { ...b, ai, board, layout, put, act, info, card, press, save, run };
}

test('nothing runs before Start, and what it’s for never stands in the board', async (t) => {
  const b = await jobbed(t, { start: false });
  b.press();
  await until(() => /Press Start/.test(b.card().problem));
  assert.match(b.act({ do: 'start' }).error, /Write what/);
  b.save({ target: '' });
  assert.match(b.act({ do: 'start' }).error, /Choose the card/);
  assert.match(b.save({ most: 21 }).error, /1 to 20/);
  assert.match(b.save({ target: 'p-none' }).error, /on this board/);
  assert.equal(b.ai.job('friend@example.com', 'p-job', { do: 'start' }).status, 403);
  assert.equal(b.jobs.length, 0);
  b.save();
  assert.ok(!JSON.stringify(b.layout()).includes(GOAL));
});

test('a trigger begins a run on its card with the goal, and the answer goes on', async (t) => {
  const b = await jobbed(t);
  const job = await b.run('I looked, and it needs a hand.');
  assert.match(job.request.words, /^Fran wrote:\nThe dial says two\.\n/);
  assert.match(job.request.system, /goal of a job/);
  assert.match(job.request.words, /run 1 of 3 at most/);
  assert.equal(b.card().answer, 'I looked, and it needs a hand.');
  assert.deepEqual([b.info().used, b.info().live], [1, true]);
});

test('two runs with nothing to suggest end it, and so does a goal that’s reached', async (t) => {
  const b = await jobbed(t, { most: 9 });
  await b.run('Nothing to do.');
  await b.run('Nothing to do.');
  assert.match(b.info().ended, /Two runs suggested nothing/);
  b.press();
  await until(() => /Two runs suggested nothing/.test(b.card().problem));
  assert.equal(b.jobs.length, 2);
  assert.equal(b.act({ do: 'start' }).status, 200);
  assert.equal(b.info().used, 0, 'Start counts from none');
  await b.run('Goal reached. The dial says two.');
  assert.equal(b.info().ended, 'The goal is reached.');
});

test('its change waits for Fran, and no run begins until that’s answered', async (t) => {
  const b = await jobbed(t);
  await b.run('Done.', { suggest: '<div id="a">two</div>\n<script>/* v2 */</script>' });
  assert.match(b.site.made.get(E, b.art).code, /one/, 'nothing changed by itself');
  b.press();
  await until(() => b.info().waits === 'yours');
  assert.deepEqual([b.jobs.length, b.info().used], [1, 1]);
});

test('the limit ends it, however often it’s set off', async (t) => {
  const b = await jobbed(t, { most: 1 });
  await b.run('One look.');
  assert.match(b.info().ended, /All its runs/);
  b.press();
  await until(() => /All its runs/.test(b.card().problem));
  assert.equal(b.jobs.length, 1);
});

test('with the computer off it waits, says why, and leaves no message for another AI', async (t) => {
  const b = await jobbed(t);
  await b.offers({ on: false, needs: 'limit' });
  b.press();
  await until(() => b.info().waits === 'limit');
  assert.equal(b.info().used, 0);
  assert.equal(b.talks.place.waiting(E).length, 0);
  assert.equal((await b.chat()).length, 0);
  assert.equal(b.ai.state(E, b.board).asking[b.board], undefined, 'it isn’t a question for Fran');
  await b.offers();
  b.ai.tick();
  await b.next(0);
  assert.equal(b.info().used, 1);
});

test('a run that fails leaves no message behind, and three in a row end the job', async (t) => {
  const b = await jobbed(t, { most: 9 });
  for (let i = 0; i < 3; i++) {
    await b.run('', { fail: 'It broke.' });
    assert.equal(b.talks.place.waiting(E).length, 0);
  }
  assert.match(b.info().ended, /Three tries/);
});

test('a change to its cords ends it for good, and to where its cards sit doesn’t', async (t) => {
  const b = await jobbed(t);
  b.put((l) => {
    l.panes.find((p) => p.id === 'p-job').x += 40;
  });
  assert.ok(b.info().live);
  const cords = structuredClone(b.layout().cables);
  b.put((l) => {
    l.cables = l.cables.filter((c) => c.to !== 'p-job');
  });
  assert.match(b.info().ended, /Something changed/);
  b.put((l) => {
    l.cables = cords;
  });
  assert.equal(b.info().live, false);
  b.press();
  await until(() => /Something changed/.test(b.card().problem));
  assert.equal(b.jobs.length, 0);
});

test('Stop ends a run that’s on, from the card and from its chain', async (t) => {
  const b = await jobbed(t);
  b.press();
  await b.next(0);
  assert.equal(b.act({ do: 'stop' }).status, 200);
  await until(() => !b.info().on);
  assert.equal(b.info().ended, 'You stopped it.');
  assert.equal(b.talks.place.waiting(E).length, 0);
  b.act({ do: 'start' });
  b.press();
  await b.next(1);
  b.ai.stopAll(E, b.board);
  await until(() => !b.info().on);
  assert.equal(b.agent.standing(E).all && Object.keys(b.agent.standing(E).all).length, 0);
});

test('while everything is stopped, no job starts or runs', async (t) => {
  const b = await jobbed(t);
  b.halt(1);
  assert.equal(b.press().status, 409);
  b.act({ do: 'stop' });
  assert.match(b.act({ do: 'start' }).error, /stopped everything/);
  assert.equal(b.jobs.length, 0);
});

test('it doesn’t work on a stranger’s code, or move to a card Fran didn’t give it', async (t) => {
  const no = await jobbed(t, { start: false, foreign: true });
  no.save();
  assert.match(no.act({ do: 'start' }).error, /someone else/);
  const b = await jobbed(t);
  b.press();
  const job = await b.next(0);
  const move = await b.use(job, 'card_suggest', { move_to: b.two, found: 'It’s there.' });
  assert.match(move.problem, /didn’t give this job/);
});

test('with the cards connected to it, it may move there, and that’s still its run', async (t) => {
  const b = await jobbed(t, { near: true });
  b.press();
  const job = await b.next(0);
  const moved = await b.use(job, 'card_suggest', { move_to: b.two, found: 'It’s there.' });
  assert.equal(moved.moved_to, b.two, JSON.stringify(moved));
  await b.say(job, { took: true }, { text: 'Looked there.', new: true }, { done: true });
  await until(() => !b.info().on);
  assert.equal(b.card().answer, 'Looked there.');
});

test('nobody can answer it as a question', async (t) => {
  const b = await jobbed(t);
  await b.offers({ on: false, needs: 'limit' });
  b.press();
  await until(() => b.info().waits);
  const { id } = b.site.db.prepare('SELECT id FROM desk_chains').get();
  assert.equal((await b.ai.decide(E, b.board, 'p-job', id, true, 'Do something else.')).status, 404);
});

test('a restart takes the message of a run it cut off away, and that run stays counted', async (t) => {
  const b = await jobbed(t);
  b.press();
  await b.next(0);
  assert.equal(b.info().used, 1);
  const left = b.site.db.prepare('SELECT wish FROM desk_job_cards').get().wish;
  assert.ok(left);
  const again = makeAi({ db: b.site.db, desk: b.site.desk, isOwner: (e) => e === E, allowed: (e) => e === E });
  const gone = [];
  again.withJobs({
    made: b.site.made,
    talks: b.talks,
    agent: { takeBack: (e, id) => gone.push(id), work: () => 'away', endRun() {} },
  });
  assert.deepEqual(gone, [left]);
  again.tick();
  const job = again.state(E, b.board).cards.find((c) => c.card === 'p-job').job;
  assert.deepEqual([job.used, job.live, job.waits], [1, true, 'away'], 'its chain still waits for a run');
});

test('a stop by hand while it waits is no trouble to show', async (t) => {
  const b = await jobbed(t);
  b.press();
  b.box.halted = true; // before the run could begin
  await until(() => b.info().waits);
  assert.equal(b.act({ do: 'stop' }).status, 200);
  await until(() => b.card().problem);
  assert.equal(b.card().problem, 'Stopped.'); // the desk marks any other problem in red
  assert.equal(b.info().ended, 'You stopped it.');
});

test('a computer that refuses a run gives it back once, and that isn’t a try', async (t) => {
  const b = await jobbed(t, { most: 1 }),
    real = b.box.c.run;
  let refused = 0;
  // As clients.run does when the computer has too much to do: it answers before the run is made.
  b.box.c.run = async () => {
    refused++;
    throw Object.assign(new Error('Fran’s Mac has 20 things to do already.'), { offline: true });
  };
  b.press();
  for (let i = 1; i <= 4; i++) {
    await until(() => refused === i);
    await new Promise((r) => setTimeout(r, 30)); // the run's own end has come by now
    assert.deepEqual([b.info().used, b.info().live, b.info().on, b.info().waits], [0, true, false, 'line']);
    assert.equal(b.talks.place.waiting(E).length, 0);
    if (i < 4) b.ai.tick();
  }
  b.box.c.run = real;
  b.ai.tick();
  const job = await b.next(0);
  assert.equal(b.info().used, 1);
  await b.say(job, { took: true }, { text: 'One look.', new: true }, { done: true });
  await until(() => !b.info().live);
  assert.match(b.info().ended, /All its runs/);
  assert.equal(b.jobs.length, 1);
});

test('a job whose last run a restart cut off gets no other', async (t) => {
  const b = await jobbed(t, { most: 1 });
  b.press();
  await b.next(0);
  // What a restart does to it: the message goes, and its chain still waits.
  b.site.db.prepare("UPDATE desk_job_cards SET wish = '' WHERE card = 'p-job'").run();
  b.ai.tick();
  await until(() => !b.info().live);
  assert.match(b.info().ended, /All its runs/);
  assert.equal(b.info().used, 1);
  assert.equal(b.jobs.length, 1);
});

test('an error as a run begins gives it back, so the count stays right', async (t) => {
  const b = await jobbed(t, { most: 1 }),
    real = b.talks.handOver;
  let broke = 0;
  b.talks.handOver = () => {
    broke++;
    throw new Error('the disk is full (a test)');
  };
  b.press();
  await until(() => broke === 1);
  b.ai.tick();
  await until(() => broke === 2);
  assert.deepEqual([b.info().used, b.info().live], [0, true]);
  b.talks.handOver = real;
  b.ai.tick();
  await b.next(0);
  assert.equal(b.info().used, 1);
});

test('an error just after a run began doesn’t give it back', async (t) => {
  const b = await jobbed(t, { most: 1 }),
    real = b.agent.work;
  b.agent.work = (...a) => {
    real(...a);
    throw new Error('something after it (a test)');
  };
  b.press();
  const job = await b.next(0);
  b.ai.tick();
  assert.deepEqual([b.info().used, b.info().on], [1, true]);
  await b.say(job, { took: true }, { text: 'One look.', new: true }, { done: true });
  await until(() => !b.info().live);
  assert.equal(b.jobs.length, 1);
});

test('a page from before Job cards doesn’t take their cords, which would end the job', () => {
  const pane = (id, app) => ({ id, app, x: 0, y: 0, w: 300, h: 300 }),
    panes = [pane('go', 'button'), pane('job', 'job'), pane('ask', 'ai')],
    cables = [
      { from: 'go', out: 'trigger', to: 'job', in: 'run' },
      { from: 'job', out: 'text', to: 'ask', in: 'text' },
    ],
    stored = migrate({ v: LAYOUT_VERSION, panes, cables });
  assert.equal(stored.cables.length, 2);
  const saved = (v, over = {}) => migrate(keepLook({ v, panes, cables: [], ...over }, stored)).cables.length;
  assert.equal(saved(64), 2);
  assert.equal(saved(LAYOUT_VERSION), 0, 'a page that knows them may take them out');
  assert.equal(saved(64, { panes: panes.slice(1) }), 1, 'a cord goes with its card');
});
