import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeAi } from '../../src/agents/ai.js';
import { looksAt, inBase64 } from '../../src/agents/ai-takes.js';
import { makePictures } from '../../src/cards/pictures.js';
import { makeStyles } from '../../src/cards/styles.js';

const E = 'fran@example.com';
const PLAN = { id: 'mac/opus', name: 'Claude Opus on Mac', sees: true, on: true, plan: true, away: true },
  LOCAL = { id: 'mac/gemma', name: 'gemma on Mac', sees: true, on: true },
  BLIND = { id: 'mac/words', name: 'words on Mac', sees: false, on: true };
const jpeg = (n, size = 200) => {
  const b = Buffer.alloc(size, n);
  b.set([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 4, 0, 4, 0]);
  return b;
};

/** A board with a Style card and a card that follows it, and a computer that says yes to all of it. */
function boot(t, pane, { painter = null, tools = [], cables = [], more = [] } = {}) {
  const db = new DatabaseSync(':memory:'),
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'takes-')),
    desk = makeDesk({ db }),
    asked = [];
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const [b] = desk.list(E),
    r = desk.put(E, 'desk', {
      name: 'Desk',
      version: b.version,
      layout: {
        panes: [{ id: 'st', app: 'style' }, { id: 'a', ...pane }, ...more].map((p, i) => ({
          x: i * 700,
          y: 0,
          w: 672,
          h: 504,
          ...p,
        })),
        cables: [{ from: 'st', out: 'style', to: 'a', in: 'style' }, ...cables],
      },
    });
  assert.equal(r.status, 200, r.error);
  const styles = makeStyles({ db, dir: path.join(dir, 'styles'), desk }),
    ai = makeAi({
      db,
      desk,
      styles,
      pictures: makePictures({ db, dir: path.join(dir, 'pictures') }),
      keyFor: () => 'key',
      hasKey: () => true,
      pause: async () => {},
      waitPicture: 20,
      readNote: async () => null,
      clients: {
        nameOf: () => 'Mac',
        list: (_, engine = 'model') => (engine === 'picture' ? [painter].filter(Boolean) : [PLAN, LOCAL, BLIND]),
        ask: async (email, id, request, how) => {
          asked.push({ id, request, how });
          return { text: 'fine', tokens: { in: 1, out: 1 }, by: 'Claude Opus on Mac' };
        },
      },
    });
  ai.withTools({ toolsFor: () => tools, onChange() {}, reached: () => false });
  ai.save(E, 'a', { ask: 'Say what you see' });
  const ref = (n, size) => {
    const id = crypto.randomBytes(16).toString('hex'),
      x = jpeg(n, size);
    assert.equal(styles.addRef(E, 'st', id, 0, x.length, x).done, true);
    return x.toString('base64');
  };
  const card = () => ai.state(E, 'desk').cards.find((c) => c.card === 'a');
  const go = async () => {
    assert.equal(ai.run(E, 'desk', 'a', 'you', '', null).status, 200);
    for (let i = 0; i < 400; i++) {
      await new Promise((x) => setTimeout(x, 2));
      if (ai.state(E, 'desk').cards.every((c) => c.state === 'idle')) return card();
    }
    throw new Error('never settled');
  };
  return { styles, ai, asked, ref, card, go };
}
const on = (m, more = {}) => ({ app: 'ai', who: 'client', model: m.id, ...more });
const says = (c) => (c.leaves || []).map((x) => x.say);

test('Claude Code on a plan looks at a style’s pictures, in their order, and nothing is said to be left out', async (t) => {
  const g = boot(t, on(PLAN)),
    all = [1, 2, 3, 4, 5].map((n) => g.ref(n));
  assert.equal(g.card().looks, 5);
  assert.deepEqual(says(g.card()), []);
  assert.equal((await g.go()).answer, 'fine');
  const { content } = g.asked[0].request.messages[0];
  assert.deepEqual(
    content.filter((x) => x.type === 'image_url').map((x) => x.image_url.url),
    all.map((x) => `data:image/jpeg;base64,${x}`),
  );
  assert.match(content.at(-1).text, /5 pictures to go by are attached/);
  assert.doesNotMatch(content.at(-1).text, /can’t see/);
  assert.equal(g.asked[0].how.big, all.join('').length, 'a slow line gets time for them');
});

test('another model there gets the words, which is said before a run, to it, and in the check', async (t) => {
  const g = boot(t, on(LOCAL));
  g.ref(1);
  g.ref(2);
  assert.deepEqual(g.card().leaves, [
    {
      what: 'style',
      say: 'gemma on Mac can’t look at this style’s 2 pictures. It has no words either, so this can’t run.',
      stops: true,
    },
  ]);
  const stuck = g.ai.check(E, 'desk', 'a');
  assert.equal(stuck.can, false);
  assert.equal(stuck.stopped, 'takes');
  assert.match((await g.go()).problem, /no words either/);
  assert.equal(g.asked.length, 0);
  g.styles.save(E, 'st', { look: 'Thin ink' });
  assert.deepEqual(says(g.card()), ['gemma on Mac can’t look at this style’s 2 pictures. It gets only the words.']);
  assert.equal(g.ai.check(E, 'desk', 'a').can, true);
  assert.equal(g.ai.check(E, 'desk', 'a').leaves.length, 1);
  await g.go();
  assert.match(g.asked[0].request.messages[0].content, /Thin ink\n2 pictures of this style aren’t attached/);
});

test('an AI with a key leaves nothing out, and a card without a style says nothing', (t) => {
  const g = boot(t, { app: 'ai' });
  assert.equal(g.card().leaves, undefined);
  g.ref(1);
  assert.equal(g.card().leaves, undefined);
  assert.equal(g.card().looks, 1);
});

test('a picture for a model that can’t see, and tools for one on a computer, stop a run and say so before', (t) => {
  const seen = boot(t, on(BLIND), {
    more: [{ id: 'pic', app: 'paint' }],
    cables: [{ from: 'pic', out: 'image', to: 'a', in: 'image' }],
  });
  assert.deepEqual(says(seen.card()), ['words on Mac can’t look at pictures, and one is plugged in.']);
  assert.equal(seen.ai.check(E, 'desk', 'a').stopped, 'takes');
  const used = boot(t, on(LOCAL), { tools: [{ card: 'x', name: 'x' }] });
  assert.match(says(used.card())[0], /^gemma on Mac can’t use other cards yet/);
  assert.equal(used.ai.check(E, 'desk', 'a').stopped, 'takes');
  // Claude Code there can: what it holds to is said, and doesn't stop a run.
  const plan = boot(t, on(PLAN), { tools: [{ card: 'x', name: 'x' }] });
  assert.match(says(plan.card())[0], /only in runs you start, in 10 steps at most/);
  assert.equal(plan.ai.check(E, 'desk', 'a').can, true);
});

test('a Picture card’s maker on a computer: what it doesn’t get of a style, or of the pictures', (t) => {
  const painter = { id: 'mac/draw', name: 'Draw Things on Mac', on: true, joins: 3 };
  const g = boot(t, { app: 'paint', who: 'client', model: painter.id }, { painter });
  for (let n = 1; n < 6; n++) g.ref(n);
  g.styles.save(E, 'st', { look: 'Thin ink', never: 'Gloss' });
  assert.deepEqual(says(g.card()), [
    'Draw Things on Mac gets the first 2 of this style’s 5 pictures.',
    'It isn’t told the style’s “Never”, or it might draw that.',
  ]);
  painter.joins = 1;
  assert.match(says(g.card())[0], /can’t look at this style’s 5 pictures\. It gets only the words/);
  const bare = boot(t, { app: 'paint', who: 'client', model: painter.id }, { painter });
  bare.styles.save(E, 'st', { look: 'Thin ink', never: 'Gloss' });
  assert.deepEqual(says(bare.card()), ['Draw Things on Mac isn’t told the style’s “Never”, or it might draw that.']);
});

test('as many pictures go to a computer as one question holds', () => {
  const big = Array(12).fill(1_000_000),
    n = looksAt({ client: true, plan: true }, big, false);
  assert.equal(n, 7);
  assert.ok(n * inBase64(1_000_000) + 4 * 200_000 < 12 << 20, 'with the longest text it takes');
  const beside = looksAt({ client: true, plan: true }, big, true);
  assert.ok((beside + 4.2) * inBase64(1_000_000) + 4 * 200_000 < 12 << 20, 'and with the biggest picture plugged in');
  assert.equal(looksAt({ client: true, plan: true }, Array(12).fill(300_000), false), 12);
  assert.equal(looksAt({}, big, true), 12);
  assert.equal(looksAt({ client: true }, big, false), 0);
});

test('pictures that come through a boxes card, and a Style card’s by one cord, are counted as what they bring', (t) => {
  const painter = { id: 'mac/draw', name: 'Draw Things on Mac', on: true, joins: 1 };
  const through = boot(
    t,
    { app: 'paint', who: 'client', model: painter.id },
    {
      painter,
      more: [
        { id: 'one', app: 'paint' },
        { id: 'two', app: 'paint' },
        { id: 'box', app: 'places' },
      ],
      cables: [
        { from: 'one', out: 'image', to: 'box', in: 'image' },
        { from: 'two', out: 'image', to: 'box', in: 'image' },
        { from: 'box', out: 'image', to: 'a', in: 'image' },
      ],
    },
  );
  assert.deepEqual(through.card().leaves, [
    { what: 'pictures', say: 'Draw Things on Mac takes one picture at most, and 2 are plugged in.', stops: true },
  ]);
  const cables = [{ from: 'st', out: 'image', to: 'a', in: 'image' }];
  painter.joins = 3;
  const several = boot(t, { app: 'paint', who: 'client', model: painter.id }, { painter, cables });
  for (let n = 1; n < 6; n++) several.ref(n);
  const [first] = several.card().leaves;
  assert.match(first.say, /^Draw Things on Mac gets the first 3 of the 5 pictures of “/);
  assert.equal(first.stops, false);
  const plan = boot(t, on(PLAN), { cables });
  for (let n = 1; n < 6; n++) plan.ref(n);
  assert.match(says(plan.card())[0], /^Claude Opus on Mac gets the first one of the 5 pictures of “/);
  assert.equal(plan.ai.check(E, 'desk', 'a').can, true);
});
