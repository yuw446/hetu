// Which of someone's computers answers a Semantic card, and what happens while it's off (clients.js, ai.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeAi } from '../../src/agents/ai.js';
import { makeClients } from '../../src/system/clients.js';

const E = 'fran@example.com',
  DAY = 24 * 3600_000;
const until = async (f, what) => {
  const end = Date.now() + 3000;
  for (;;) {
    const v = f();
    if (v) return v;
    if (Date.now() > end) assert.fail(`it never happened: ${what}`);
    await new Promise((r) => setTimeout(r, 2));
  }
};
const settle = () => new Promise((r) => setTimeout(r, 25));

/** A board with a timer, a card that asks model and one after it, and computers that answer "from <name>" once they're on. */
function boot(model, more = {}, { names = ['Mac', 'Mini'], took } = {}) {
  let at = Date.now();
  const db = new DatabaseSync(':memory:'),
    now = () => at,
    desk = makeDesk({ db }),
    clients = makeClients({ db, grace: 5, took, now }),
    [b] = desk.list(E);
  const pcs = Object.fromEntries(
    names.map((name) => {
      const { id, token } = clients.pair({ code: clients.code(E).code, name, abilities: ['model'] }),
        row = () => clients.from(`Bearer ${token}`),
        pc = { id, asked: [], quiet: false, res: null };
      pc.offer = (on = true) => clients.offer(row(), { offers: [{ engine: 'model', id: 'gemma', name: 'gemma', on }] });
      pc.answer = (job, text = `from ${name}`) =>
        clients.say(row(), {
          says: [
            { job, n: 0, took: true },
            { job, n: 1, text },
            { job, n: 2, done: true, tokens: { in: 1, out: 1 } },
          ],
        });
      pc.on = () => {
        pc.res = Object.assign(new EventEmitter(), {
          writeHead() {},
          end() {},
          write(s) {
            const d = /^data: (.*)/.exec(s)?.[1],
              m = d && JSON.parse(d);
            if (m?.type === 'job') {
              pc.asked.push(m);
              if (!pc.quiet) queueMicrotask(() => pc.answer(m.job));
            }
          },
        });
        clients.open(row(), pc.res, 'run');
        pc.offer();
      };
      pc.off = () => pc.res.emit('close');
      return [name, pc];
    }),
  );
  for (const pc of Object.values(pcs)) {
    pc.on();
    pc.off();
  } // so what they share is known
  const id = model.replace(/^(\w+)\//, (_, n) => `${pcs[n]?.id || n}/`);
  desk.put(E, 'desk', {
    name: 'Desk',
    version: b.version,
    layout: {
      panes: [
        { id: 't', app: 'timer', x: 0, y: 0, w: 240, h: 240, every: 60 },
        { id: 'a', app: 'ai', x: 300, y: 0, w: 360, h: 360, who: 'client', model: id, ...more },
        { id: 'z', app: 'ai', x: 700, y: 0, w: 360, h: 360, who: 'client', model: id },
      ],
      cables: [
        { from: 't', out: 'trigger', to: 'a', in: 'run' },
        { from: 'a', out: 'text', to: 'z', in: 'text' },
      ],
    },
  });
  let back;
  clients.onBack((email) => back(email)); // after a restart, only the new one hears it
  const start = () => {
    const ai = makeAi({
      db,
      desk,
      clients: {
        ...clients,
        onBack: (tell) => {
          back = tell;
        },
      },
      now,
      keyFor: () => '',
      hasKey: () => false,
      pause: async () => {},
      readNote: async () => null,
      fetchImpl: () => assert.fail('sent to a paid AI'),
    });
    return ai;
  };
  const t = {
    db: () => db,
    pcs,
    desk,
    clients,
    ai: start(),
    later: (ms) => {
      at += ms;
    },
    restart: () => {
      t.ai = start();
    },
    card: (c = 'a') => t.ai.state(E, 'desk').cards.find((x) => x.card === c),
    run: () => t.ai.run(E, 'desk', 't', 'timer'),
  };
  t.ai.save(E, 'a', { ask: 'Say hello' });
  t.ai.save(E, 'z', { ask: 'Say more' });
  return t;
}
const waiting = (t, on) => until(() => t.card().waitsFor === on, `it waits for ${on}`);

test('a card waits for its computer, says for which, and goes on when it’s back; nothing is counted meanwhile', async () => {
  const t = boot('Mac/gemma'),
    left = t.ai.left(E);
  t.pcs.Mini.on();
  t.run();
  await waiting(t, 'Mac');
  assert.deepEqual([t.card().state, t.card().problem, t.card('z').state], ['waiting', '', 'idle']);
  assert.equal(t.ai.left(E), left);
  assert.equal(t.ai.history(E, 'a').length, 0);
  assert.equal(t.pcs.Mini.asked.length, 0, 'another computer isn’t asked');
  t.ai.save(E, 'a', { ask: 'Changed since' });
  t.pcs.Mac.on();
  await until(() => t.card('z').answer, 'the chain goes on');
  assert.equal(t.card().answer, 'from Mac');
  assert.equal(t.ai.left(E), left - 2);
  assert.match(JSON.stringify(t.pcs.Mac.asked[0].request), /Say hello/, 'it sends what it had then');
});
test('it still waits after a restart, for a day at most', async () => {
  const t = boot('Mac/gemma');
  t.run();
  await waiting(t, 'Mac');
  t.restart();
  await t.ai.tick();
  assert.equal(t.card().waitsFor, 'Mac');
  t.later(DAY + 1000);
  await t.ai.tick();
  await until(() => t.card().problem, 'it gives up');
  assert.match(t.card().problem, /^Mac wasn’t connected for a day/);
  assert.equal(t.card('z').answer, '');
});
test('a newer run takes the place of one that waits, and Stop ends it', async () => {
  const t = boot('Mac/gemma');
  for (let i = 0; i < 5; i++) {
    t.run();
    await waiting(t, 'Mac');
  }
  t.pcs.Mac.on();
  await until(() => t.card('z').answer, 'an answer');
  await settle();
  assert.equal(t.pcs.Mac.asked.length, 2, 'one run of two cards');
  t.pcs.Mac.off();
  t.run();
  await waiting(t, 'Mac');
  t.ai.stop(E, 'desk', 'a');
  assert.equal(t.card().state, 'idle');
  t.pcs.Mac.on();
  await settle();
  assert.equal(t.pcs.Mac.asked.length, 2);
});
test('set to say so at once, it doesn’t wait', async () => {
  const t = boot('Mac/gemma', { hurry: true });
  t.run();
  await until(() => /isn’t connected/.test(t.card().problem), 'it says so');
  assert.equal(t.card().state, 'idle');
});
test('on a computer that’s there, a closed app is told from a computer that’s off', async () => {
  const t = boot('Mac/gemma'),
    { Mac } = t.pcs;
  t.run();
  await waiting(t, 'Mac');
  assert.equal(t.card().waitsApp, undefined);
  Mac.on();
  await until(() => t.card('z').answer, 'an answer');
  Mac.offer(false);
  t.run();
  await until(() => t.card().waitsApp === 'gemma', 'it names the app');
  assert.equal(t.card().waitsFor, 'Mac');
  Mac.off();
  assert.equal(t.card().waitsApp, undefined, 'what it says is as things are now');
  Mac.on();
  await until(() => t.card().state === 'idle' && Mac.asked.length > 2, 'it goes on once the app is there');
  await settle();
  Mac.offer(false);
  t.run();
  await until(() => t.card().waitsApp, 'it waits');
  t.later(DAY + 1000);
  Mac.offer(false);
  await t.ai.tick();
  await until(() => t.card().problem, 'it gives up');
  assert.match(t.card().problem, /^gemma wasn’t ready for a day/);
  const now = boot('Mac/gemma', { hurry: true });
  now.pcs.Mac.on();
  now.pcs.Mac.offer(false);
  now.run();
  await until(() => /^gemma isn’t ready on Mac/.test(now.card().problem), 'set not to wait, it says so');
  const any = boot('any/gemma');
  any.pcs.Mini.on();
  any.pcs.Mini.offer(false);
  any.run();
  await until(() => any.card().waitsApp === 'gemma', 'the one that’s there');
  assert.equal(any.card().waitsFor, 'Mini');
});
test('any computer: the one that’s on, then the least busy, then the one that used the model last', async () => {
  const t = boot('any/gemma'),
    { Mac, Mini } = t.pcs,
    name = (id) => t.clients.list(E).find((m) => m.id === id)?.name;
  assert.equal(name('any/gemma'), 'gemma on any computer');
  t.run();
  await waiting(t, 'one of your computers');
  Mini.on();
  await until(() => t.card('z').answer, 'an answer');
  assert.equal(t.card().answer, 'from Mini');
  assert.equal(t.card().by, 'gemma on Mini');
  Mac.on();
  t.later(1);
  const ask = () => t.clients.ask(E, 'any/gemma', { messages: [] });
  assert.equal((await ask()).text, 'from Mini', 'it has the model loaded');
  Mini.quiet = true;
  const slow = ask();
  assert.equal((await ask()).text, 'from Mac', 'Mini is busy');
  Mini.answer(Mini.asked.at(-1).job);
  await slow;
  Mac.offer(false);
  Mini.off();
  await assert.rejects(ask(), /None of your computers/);
});
test('one computer: there is no choice to offer', () =>
  assert.deepEqual(
    boot('Mac/gemma', {}, { names: ['Mac'] })
      .clients.list(E)
      .map((m) => m.name),
    ['gemma on Mac'],
  ));
test('a computer that fell asleep without a word: the run waits, and isn’t counted', async () => {
  const t = boot('Mac/gemma', {}, { took: 20 }),
    { Mac } = t.pcs,
    left = t.ai.left(E);
  Mac.on();
  Mac.quiet = true;
  t.run();
  await waiting(t, 'Mac');
  assert.equal(t.ai.left(E), left);
  Mac.quiet = false;
  Mac.offer();
  await until(() => t.card('z').answer, 'it wakes and answers');
});
test('a card given another AI while it waits doesn’t wait any longer', async () => {
  const t = boot('Mac/gemma');
  t.pcs.Mini.on();
  t.run();
  await waiting(t, 'Mac');
  const b = t.desk.list(E)[0],
    p = b.layout.panes.find((x) => x.id === 'a');
  p.model = `${t.pcs.Mini.id}/gemma`;
  t.desk.put(E, 'desk', { name: b.name, version: b.version, layout: b.layout });
  await t.ai.tick();
  await until(() => t.card().answer, 'the other one answers');
  assert.equal(t.card().answer, 'from Mini');
});

// ---------- a person's own Claude plan, through Claude Code on their computer ----------
/** The same board with a button too, a loop back from the second card when loop is set, and models that count against a plan. */
function plan(more = {}, { loop = false } = {}) {
  const t = boot('Mac/gemma', more),
    b = t.desk.list(E)[0],
    {
      pcs: { Mac },
    } = t,
    offer = Mac.offer;
  Mac.offer = () => {
    offer();
    t.db().exec(
      'UPDATE desk_computers SET offers = replace(offers, \'"sees":false\', \'"sees":true,"away":true,"plan":true\')',
    );
  };
  t.desk.put(E, 'desk', {
    name: b.name,
    version: b.version,
    layout: {
      panes: [...b.layout.panes, { id: 'b', app: 'button', x: 0, y: 300, w: 240, h: 120 }],
      cables: [
        ...b.layout.cables,
        { from: 'b', out: 'trigger', to: 'a', in: 'run' },
        ...(loop ? [{ from: 'z', out: 'text', to: 'a', in: 'text' }] : []),
      ],
    },
  });
  Mac.on();
  return t;
}
test('a plan is for runs somebody pressed: a timer’s are held back, unless the card allows them', async () => {
  let t = plan();
  assert.deepEqual(
    t.clients
      .list(E)
      .filter((m) => m.plan)
      .map((m) => `${m.name} ${m.away}`)
      .sort(),
    ['gemma on Mac true', 'gemma on Mini true', 'gemma on any computer true'],
  );
  const left = t.ai.left(E);
  t.run();
  await until(() => t.card().problem, 'it says why');
  assert.match(t.card().problem, /only when you press Run/);
  assert.equal(t.pcs.Mac.asked.length, 0);
  assert.equal(t.ai.left(E), left);
  t.ai.run(E, 'desk', 'b');
  await until(() => t.card('z').answer, 'pressed, the whole chain runs');
  assert.equal(t.pcs.Mac.asked.length, 2);
  t = plan({ auto: true });
  t.run();
  await until(() => t.card('z').problem, 'the first may, the second not');
  assert.equal(t.card().answer, 'from Mac');
  assert.equal(t.pcs.Mac.asked.length, 1);
});
test('a message to a card that evolves counts as pressed', async () => {
  const t = plan({ evolve: true });
  t.ai.run(E, 'desk', 'a', 'you', 'Make it shorter');
  await until(() => t.card().answer || t.card().problem, 'it answers');
  assert.equal(t.card().problem, '');
  assert.equal(t.pcs.Mac.asked.length, 1);
});
test('a board that an agent asks isn’t pressed by anybody', async () => {
  const t = plan(),
    b = t.desk.list(E)[0],
    [, a] = b.layout.panes;
  t.desk.put(E, 'desk', {
    name: b.name,
    version: b.version,
    layout: {
      panes: [
        { id: 'i', app: 'enter', part: 'facts', x: 0, y: 0, w: 240, h: 240 },
        a,
        { id: 'o', app: 'leave', x: 800, y: 0, w: 240, h: 240 },
      ],
      cables: [
        { from: 'i', out: 'text', to: 'a', in: 'text' },
        { from: 'a', out: 'text', to: 'o', in: 'text' },
      ],
    },
  });
  assert.match((await t.ai.consult(E, 'desk', { facts: 'x' }, 2000)).problem, /only when you press Run/);
  assert.equal(t.pcs.Mac.asked.length, 0);
});
test('a run that waited for its computer is still the one that was pressed, and a timer’s still isn’t', async () => {
  const t = plan();
  t.pcs.Mac.off();
  t.ai.run(E, 'desk', 'b');
  await waiting(t, 'Mac');
  t.restart();
  t.pcs.Mac.on();
  await until(() => t.card('z').answer, 'it goes on');
  assert.equal(t.pcs.Mac.asked.length, 2);
  t.pcs.Mac.off();
  t.run();
  await until(() => t.card().problem, 'no use waiting');
  assert.match(t.card().problem, /only when you press Run/);
});

// ---------- placeholders ----------
test('a card that waits for its computer keeps what filled its placeholders', async () => {
  const t = boot('Mac/gemma', { blanks: [{ port: 'b1', name: 'topic' }] });
  t.ai.save(E, 'a', { ask: 'A haiku about {{topic: rain}}' });
  t.run();
  await waiting(t, 'Mac');
  t.restart();
  t.pcs.Mac.on();
  await t.ai.tick();
  await until(() => t.card().answer, 'an answer');
  assert.match(JSON.stringify(t.pcs.Mac.asked[0].request), /A haiku about rain/);
});
test('what’s written to an evolving card waits for its computer too, and still sets nothing off', async () => {
  const t = boot('Mac/gemma', { evolve: true }),
    say = () => t.ai.run(E, 'desk', 'a', 'you', 'Make it shorter');
  say();
  await waiting(t, 'Mac');
  assert.deepEqual(t.card().saying, ['Make it shorter']);
  t.restart();
  t.pcs.Mac.on();
  await t.ai.tick();
  await until(() => t.card().answer, 'an answer');
  await settle();
  assert.match(JSON.stringify(t.pcs.Mac.asked[0].request), /Make it shorter/);
  assert.equal(t.card('z').answer, '');
});
