// A card's Work chat goes on when its computer goes away (src/agents/agent.js, src/system/clients.js): two pretend Hetu clients of one person.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { E, boot, until } from './agent-boot.js';

/** A second computer, beside the one agent-boot.js has: it takes jobs, says what it's told to, and hears what Hetu tells it. */
async function second(t, b, name = 'Shelf') {
  const r = b.box.c.pair({ code: b.box.c.code(E).code, name, abilities: ['model', 'agent'] }),
    H = { authorization: `Bearer ${r.token}`, 'content-type': 'application/json' },
    jobs = [],
    heard = [];
  const post = async (path, body) =>
    (await fetch(b.site.base + path, { method: 'POST', headers: H, body: JSON.stringify(body) })).json();
  const stop = new AbortController(),
    line = await fetch(`${b.site.base}/desk/client/jobs?run=r2`, { headers: H, signal: stop.signal });
  t.after(() => stop.abort());
  (async () => {
    let text = '';
    try {
      for await (const c of line.body) {
        text += Buffer.from(c);
        for (let i; (i = text.indexOf('\n\n')) >= 0; text = text.slice(i + 2)) {
          const m = /^data: (.*)$/m.exec(text.slice(0, i)),
            d = m && JSON.parse(m[1]);
          if (d) heard.push(d);
          if (d?.type === 'job') jobs.push(d);
        }
      }
    } catch {}
  })();
  const offers = (more = {}) =>
    post('/desk/client/offer', {
      offers: [
        { engine: 'agent', id: 'claude-sonnet', name: 'Claude Sonnet', on: true, away: true, plan: true, ...more },
      ],
    });
  await offers();
  return {
    jobs,
    heard,
    offers,
    say: (job, ...says) =>
      post('/desk/client/say', { says: says.map((s) => ({ job: job.job, n: (job.n = (job.n ?? -1) + 1), ...s })) }),
  };
}
const how = async (b) => (await b.api('/desk/api/talks')).agent;
const asks = (b, job) =>
  fetch(`${b.site.base}/desk/client/live/agent/${job.job}`, { headers: b.H }).then((r) => r.status);
const answered = (b) => until(async () => !Object.keys((await how(b)).all).length);

test('a chat goes on at another computer from its words, stays there, and the first deletes what it had', async (t) => {
  const b = await boot(t),
    leave = await b.join();
  await b.offers();
  const two = await second(t, b);
  await b.write('Make it blue');
  const one = await b.next(0);
  assert.equal(two.jobs.length, 0, 'the one paired first comes first');
  await b.say(one, { took: true }, { text: 'It is blue now.' }, { done: true });
  await answered(b);
  leave();
  await until(async () => (await how(b)).on === 'Shelf');
  assert.deepEqual((await how(b)).saved, [], 'it doesn’t say that it remembers');
  await b.write('And rounder');
  const next = await until(() => two.jobs[0]);
  assert.equal(next.request.fresh, true);
  assert.notEqual(next.request.chat, one.request.chat);
  assert.match(next.request.words, /^Fran wrote:\nAnd rounder/);
  for (const said of ['Make it blue', 'It is blue now.']) assert.ok(next.request.words.includes(said));
  await two.say(next, { took: true }, { text: 'Rounder.' }, { done: true });
  await answered(b);
  // The first is back. It hears what to delete, takes new chats, and leaves this one where it is.
  await b.join();
  await b.offers();
  await until(() => b.heard.some((x) => x.type === 'forget' && x.chats.includes(one.request.chat)));
  const now = await how(b);
  assert.equal(now.on, 'Fran’s Mac');
  assert.deepEqual([now.saved, now.at[b.one].on], [[b.one], 'Shelf']);
  await b.write('Thanks');
  const third = await until(() => two.jobs[1]);
  assert.deepEqual([third.request.fresh, third.request.chat], [false, next.request.chat]);
  assert.equal(b.jobs.length, 1);
});

test('a computer that doesn’t take a message is passed over for one that’s on', async (t) => {
  const b = await boot(t, { opts: { took: 60 } });
  await b.join();
  await b.offers();
  const two = await second(t, b),
    id = await b.write('a');
  await b.next(0);
  const now = await until(async () => ((await how(b)).all[id].why ? (await how(b)).all[id] : null));
  assert.match(now.why, /^Fran’s Mac didn’t respond\./);
  assert.deepEqual([now.how, now.goes], ['soon', 'Shelf']);
  b.clock.add += 21_000;
  b.site.agent.look(E);
  const job = await until(() => two.jobs[0]);
  assert.equal(job.try, 2);
  assert.equal(b.jobs.length, 1);
  await two.say(job, { took: true }, { text: 'Here.' }, { done: true });
  await answered(b);
  assert.deepEqual(await b.chat(), ['a', 'Here.']);
});

test('one that falls asleep partway loses the run, and counts for nothing when it wakes', async (t) => {
  let ahead = 0;
  const b = await boot(t, { opts: { beat: 20, now: () => Date.now() + ahead } });
  await b.join();
  await b.offers();
  const two = await second(t, b),
    id = await b.write('a'),
    job = await b.next(0);
  await b.say(job, { took: true }, { text: 'Let me' });
  assert.equal(await asks(b, job), 200);
  ahead = 100_000; // longer than the client goes on without Hetu, and not yet long enough here
  await two.offers();
  await new Promise((r) => setTimeout(r, 80));
  assert.equal((await how(b)).all[id].how, 'on');
  ahead = 151_000;
  await two.offers();
  const now = await until(async () => ((await how(b)).all[id].why ? (await how(b)).all[id] : null));
  assert.match(now.why, /^Fran’s Mac went quiet partway\./);
  assert.deepEqual([now.how, now.goes], ['soon', 'Shelf']);
  b.clock.add += 21_000;
  b.site.agent.look(E);
  const next = await until(() => two.jobs[0]);
  // It wakes while the other is at work: its question, its pass and its answer are all refused.
  assert.equal(await asks(b, job), 404);
  assert.equal((await b.use(job, 'card_read')).status, 401);
  assert.deepEqual((await b.say(job, { text: ' see. Mine.' }, { done: true })).body.gone, [job.job]);
  await b.offers();
  assert.ok(b.heard.some((x) => x.type === 'stop' && x.job === job.job));
  await two.say(next, { took: true }, { text: 'Only this.' }, { done: true });
  await answered(b);
  assert.deepEqual(await b.chat(), ['a', 'Only this.']);
  assert.equal(b.jobs.length, 1);
});

test('with no other computer it waits for the one it has', async (t) => {
  let ahead = 0;
  const b = await boot(t, { opts: { beat: 20, now: () => Date.now() + ahead } });
  await b.join();
  await b.offers();
  const id = await b.write('a');
  await b.say(await b.next(0), { took: true });
  ahead = 151_000;
  await until(async () => (await how(b)).all[id].how === 'away');
  b.clock.add += 21_000;
  b.site.agent.look(E);
  assert.equal(b.jobs.length, 1);
  await b.offers();
  assert.equal((await b.next(1)).try, 2);
});

test('its question whether it’s still wanted counts as a sign of life', async (t) => {
  let ahead = 0;
  const b = await boot(t, { opts: { beat: 20, now: () => Date.now() + ahead } });
  await b.join();
  await b.offers();
  const id = await b.write('a'),
    job = await b.next(0);
  await b.say(job, { took: true });
  ahead = 140_000;
  assert.equal(await asks(b, job), 200);
  ahead = 280_000;
  await new Promise((r) => setTimeout(r, 80));
  assert.equal((await how(b)).all[id].how, 'on');
  assert.equal(await asks(b, job), 200);
});

test('a message that isn’t taken leaves the run going that the same computer has', async (t) => {
  const b = await boot(t, { opts: { beat: 20, took: 60 } });
  await b.join();
  await b.offers();
  const { c } = b.box,
    to = c.agentFor(E),
    make = () => ({ words: 'x' });
  let over = false;
  const first = c.run(E, to.id, make).finally(() => (over = true));
  const job = await b.next(0);
  await b.say(job, { took: true }, { text: 'Let me' });
  await assert.rejects(c.run(E, to.id, make), /didn’t respond/);
  assert.equal(c.agentFor(E).on, false, 'nothing more goes there for now');
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(over, false);
  await b.say(job, { text: ' see. Done.' }, { done: true });
  assert.match((await first).text, /see\. Done\./);
  assert.equal(c.agentFor(E).on, true, 'and it’s asked again once it’s heard from');
});

test('a chat goes to the computer and model that were chosen for it, and waits for them', async (t) => {
  const b = await boot(t),
    pick = (p) => b.api('/desk/api/agent', 'POST', { do: 'pick', ...p }),
    leave = await b.join();
  await b.offers();
  const two = await second(t, b),
    { who } = (await how(b)).pick,
    [mac, shelf] = who.map((x) => x.computer);
  assert.deepEqual(
    who.map((x) => [x.name, x.called, x.on]),
    [
      ['Fran’s Mac', who[0].called, true],
      ['Shelf', 'Sonnet', true],
    ],
  );
  await pick({ card: b.one, computer: shelf, model: '' });
  let now = await how(b);
  assert.deepEqual([now.on, now.at[b.one].on, now.at[b.two]], ['Fran’s Mac', 'Shelf', undefined]);
  await b.write('a');
  const job = await until(() => two.jobs[0]);
  assert.equal(b.jobs.length, 0);
  await two.say(job, { took: true }, { text: 'Here.' }, { done: true });
  await answered(b);
  // It lacks something: the message waits there, though the Mac could.
  await two.offers({ on: false, needs: 'signin' });
  const id = await b.write('b');
  now = await how(b);
  assert.deepEqual([now.there, now.at[b.one].there, now.all[id].how], ['on', 'signin', 'signin']);
  assert.equal(b.jobs.length, 0);
  // Whichever is on again: the Mac takes it at once.
  await pick({ card: b.one, computer: '', model: '' });
  const next = await b.next(0);
  assert.equal(next.request.fresh, true);
  assert.ok(next.request.words.includes('Here.'));
  await b.say(next, { took: true }, { text: 'Mine.' }, { done: true });
  await answered(b);
  // For every chat, which takes the place of a chat's own choice.
  await pick({ card: b.one, computer: mac, model: '' });
  await pick({ card: b.two, computer: shelf, model: '', all: true });
  now = await how(b);
  assert.deepEqual([now.on, now.pick.own, now.pick.all.computer], ['Shelf', {}, shelf]);
  assert.deepEqual(now.pick.lost, []);
  // What isn't offered can't be chosen, and nobody waits for a computer that's gone.
  for (const p of [{ computer: 'x' }, { model: 'gpt' }, { computer: 7 }])
    assert.ok((await pick({ card: b.one, ...p })).error, JSON.stringify(p));
  assert.ok((await pick({ card: 'none', computer: mac })).error);
  b.box.c.remove(E, shelf);
  now = await how(b);
  assert.deepEqual([now.on, now.pick.all.computer], ['Fran’s Mac', '']);
  assert.deepEqual(now.pick.lost, [''], 'the chats say that what was chosen is gone');
  await pick({ card: b.one, computer: '', model: '', all: true });
  assert.deepEqual((await how(b)).pick.lost, [], 'until something is chosen again');
  leave();
});

test('changes to the board go through by themselves only on the computer that was let, whatever is chosen', async (t) => {
  const b = await boot(t),
    { offers } = b.site.agent;
  await b.join();
  await b.offers();
  await second(t, b);
  const [mac, shelf] = (await how(b)).pick.who.map((x) => x.computer);
  await b.api('/desk/api/agent', 'POST', { do: 'pick', card: b.one, computer: shelf });
  b.site.agent.allow(E, true, {}, b.one);
  assert.deepEqual([offers.auto(E, shelf), offers.auto(E, mac), offers.auto(E)], [true, false, false]);
  assert.equal((await how(b)).at[b.one].auto, true);
  assert.equal(offers.given(E).computer, shelf, 'it stays in the list of what’s allowed');
  b.site.agent.allow(E, false);
  assert.equal(offers.auto(E, shelf), false);
});

test('a chat that waits for its own computer holds up no other chat', async (t) => {
  const b = await boot(t);
  await b.join();
  await b.offers();
  const two = await second(t, b),
    shelf = (await how(b)).pick.who[1].computer;
  await b.api('/desk/api/agent', 'POST', { do: 'pick', card: b.one, computer: shelf });
  await two.offers({ on: false, needs: 'signin' });
  await b.write('first', b.one);
  await b.write('second', b.two);
  assert.equal((await b.next(0)).request.words.includes('second'), true);
  assert.equal(two.jobs.length, 0);
});
