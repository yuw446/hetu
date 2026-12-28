import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { pdPorts } from '../../desk/cords/patch.js';
import { missing, patchFiles, readPatch, records, scaled, share } from '../../desk/sound/pd-patch.js';
import { migrate } from '../../desk/boards/layout.js';
import { portsOf, refusal } from '../../desk/cords/patch.js';
import { makePatches } from '../../src/cards/patches.js';

const START = '#N canvas 0 0 400 300 12;\n';
const patch = (body, more = {}) => readPatch(patchFiles({ 'a.pd': START + body, ...more }, 'a.pd'));
const HSL = (keeps, at, x = 10, y = 10, lo = 0, hi = 127, log = 0) =>
  `#X obj ${x} ${y} hsl 128 15 ${lo} ${hi} ${log} ${keeps} empty empty My_speed -2 -8 0 10 #fcfcfc #000000 #000000 ${at} 1;\n`;

test('records keep escaped spaces, commas and semicolons in their word, and leave out a box’s width', () => {
  assert.deepEqual(records('#X msg 1 2 a \\; b;\n#X obj 1 2 osc~ 440, f 12;\r\n#X text 1 2 hi \\, there;'), [
    ['#X', 'msg', '1', '2', 'a', '\\;', 'b'],
    ['#X', 'obj', '1', '2', 'osc~', '440'],
    ['#X', 'text', '1', '2', 'hi', '\\,', 'there'],
  ]);
});
test('inlets and outlets are sockets, left to right, and only those of the patch’s own window', () => {
  const r = patch(
    '#X obj 200 10 inlet;\n#X obj 10 10 inlet strike;\n#X obj 10 40 bng 15 250 50 0 empty empty empty 17 7 0 10 #fcfcfc #000000 #000000;\n#N canvas 0 0 100 100 sub 0;\n#X obj 1 1 inlet;\n#X obj 1 9 outlet~;\n#X restore 10 80 pd sub;\n#X obj 10 200 outlet;\n#X connect 1 0 2 0;\n',
  );
  assert.deepEqual(
    r.ports.in.map((p) => [p.name, p.type, p.label]),
    [
      ['in1', 'trigger', 'strike'],
      ['in2', 'number', 'In 2'],
    ],
  );
  assert.deepEqual(
    r.ports.out.map((p) => [p.name, p.type]),
    [['out1', 'number']],
  );
  const host = r.load.files[r.load.main];
  assert.match(host, /r hetu-in1/);
  assert.match(host, /#X connect 1 0 0 0;/);
  assert.match(host, /#X connect 2 0 0 1;/);
  assert.match(host, /#X connect 0 0 3 0;/);
  assert.deepEqual(r.load.listen, ['hetu-out1', 'hetu-move1-is']);
});
test('sound and MIDI get a socket when a patch uses them, wherever in it', () => {
  const r = patch('#X obj 1 1 inlet~;\n#X obj 1 50 outlet~;\n#X obj 1 90 notein;\n');
  assert.deepEqual(
    [r.ports.in.map((p) => p.name), r.ports.out.map((p) => p.name), r.sounds],
    [['sound', 'midi'], ['sound'], true],
  );
  assert.deepEqual(
    patch('#X obj 1 1 voice;\n', { 'voice.pd': `${START}#X obj 1 1 dac~;\n` }).ports.out.map((p) => p.name),
    ['sound'],
  );
  assert.equal(patch('#X obj 1 1 print;\n').sounds, false);
});
test('a slider starts where the patch left it, and a cord moves it over its own range', () => {
  const [c] = patch(HSL(1, 6350)).controls;
  assert.equal(c.label, 'My speed');
  assert.equal(c.value, 63.5);
  assert.equal(scaled(c, 0), 0);
  assert.equal(scaled(c, 1), 127);
  assert.equal(share(c, 63.5), 0.5);
  assert.equal(patch(HSL(0, 6350)).controls[0].value, 0);
  const [log] = patch(HSL(1, 0, 1, 1, 20, 2000, 1)).controls;
  assert.equal(Math.round(scaled(log, 0.5)), 200);
  assert.ok(Math.abs(share(log, 200) - 0.5) < 1e-9);
});
test('each control is joined to its names by its own number in the window', () => {
  const r = patch(`#X text 1 1 hello;\n${HSL(1, 0)}#X obj 10 90 print;\n#X connect 1 0 2 0;\n`);
  assert.ok(
    r.load.files['a.pd'].endsWith(
      '#X obj 0 0 r hetu-move1;\n#X obj 0 0 s hetu-move1-is;\n#X connect 3 0 1 0;\n#X connect 1 0 4 0;\n',
    ),
  );
});
test('at most eight sockets on a side, and the card says what has none', () => {
  const r = patch(Array.from({ length: 11 }, (_, i) => `#X obj ${i * 40} 10 inlet;\n`).join(''));
  assert.equal(r.ports.in.length, 8);
  assert.deepEqual(r.quiet, ['In 9', 'In 10', 'In 11']);
});
test('files are checked, and the one no other uses is the patch', () => {
  assert.match(patchFiles({}).problem, /Choose/);
  assert.match(patchFiles({ 'a.txt': START }).problem, /Only \.pd/);
  assert.match(patchFiles({ '../a.pd': START }).problem, /Only \.pd/);
  assert.match(patchFiles({ 'a.pd': 'hello' }).problem, /isn’t a Pure Data patch/);
  assert.match(patchFiles({ 'a.pd': START + 'x'.repeat(200_000) }).problem, /too big/);
  assert.equal(patchFiles({ 'voice.pd': START, 'song.pd': `${START}#X obj 1 1 voice 3;\n` }).main, 'song.pd');
});
test('what a patch lacks is named once', () =>
  assert.deepEqual(
    missing([
      'verbose(0): freeverb~ 1 2',
      "error: ... couldn't create",
      'hello',
      'verbose(0): ../lib/voice',
      "error: ... couldn't create",
      'freeverb~',
      "... couldn't create",
    ]),
    ['freeverb~', 'voice'],
  ));
test('a board keeps a patch’s sockets, and nothing that isn’t one', () => {
  const p = migrate({
    panes: [
      {
        id: 'p1',
        app: 'pd',
        title: 'song',
        value: 0.4,
        ports: {
          in: [
            { name: 'in1', type: 'number', label: 'Cutoff' },
            { name: 'sound', type: 'number' },
            { name: 'x', type: 'text' },
          ],
          out: [
            { name: 'sound', type: 'sound' },
            { name: 'midi', type: 'midi' },
          ],
        },
      },
    ],
  }).panes[0];
  assert.deepEqual(p.ports, {
    in: [{ name: 'in1', type: 'number', label: 'Cutoff', single: true }],
    out: [{ name: 'sound', type: 'sound', label: 'sound' }],
  });
  assert.equal(p.title, 'song');
  assert.equal(portsOf(p), p.ports);
  assert.equal(
    refusal({ panes: [{ id: 's', app: 'slider' }, p], cables: [] }, { from: 's', out: 'level', to: 'p1', in: 'in1' }),
    '',
  );
  assert.deepEqual(pdPorts('no', 'in'), []);
});
test('the example has what the card says it has', () => {
  const r = readPatch(
    patchFiles({ 'bells.pd': fs.readFileSync(new URL('../../libs/pd/bells.pd', import.meta.url), 'utf8') }),
  );
  assert.deepEqual(
    r.controls.map((c) => c.label),
    ['Speed', 'Pitch', 'Shimmer', 'Space'],
  );
  assert.deepEqual(
    [r.ports.in.map((p) => p.type), r.ports.out.map((p) => p.label)],
    [
      ['midi', 'trigger', 'number', 'number', 'number', 'number'],
      ['Sound out', 'note', 'hit'],
    ],
  );
});
test('patches are kept for each person, and go a month after their card did', () => {
  let t = 1e12,
    on = [];
  const kept = makePatches({ db: new DatabaseSync(':memory:'), now: () => t, desk: { near: () => new Set(on) } }),
    doc = { files: { 'a.pd': START } };
  assert.equal(kept.get('f@x', 'p1').status, 404);
  assert.equal(kept.put('F@x', 'p1', doc).status, 200);
  assert.equal(kept.get('f@x', 'p1').main, 'a.pd');
  assert.equal(kept.get('g@x', 'p1').status, 404);
  assert.equal(kept.put('f@x', 'p1', { files: { 'a.pd': '<html>' } }).status, 400);
  assert.equal(kept.put('f@x', '../p', doc).status, 400);
  t += 31 * 864e5;
  on = ['p2'];
  kept.put('f@x', 'p2', doc);
  assert.equal(kept.get('f@x', 'p1').status, 404);
});
