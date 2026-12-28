// A custom card's data part (src/custom/made-data.js): its code in a worker, with a channel to the desk and one to the card's page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Worker, MessageChannel } from 'node:worker_threads';
import { FRAME_HEADERS, headersOf, framePage } from '../../src/custom/made.js';
import { flat } from '../source.js';

const BOOT = fs.readFileSync(new URL('../../src/custom/made-data.js', import.meta.url), 'utf8');
// Node's workers have no addEventListener('message') of their own, so a few lines stand in for the browser's.
const SHIM = `const { parentPort } = require('node:worker_threads'); globalThis.self = globalThis; globalThis.addEventListener = (kind, fn) => { if (kind === 'message') parentPort.once('message', (m) => fn({ data: m, ports: m.ports })); if (kind === 'error') process.on('uncaughtException', (e) => fn({ error: e, preventDefault() {} })); };`;
async function part(code, go) {
  const desk = new MessageChannel(),
    page = new MessageChannel(),
    w = new Worker(`${SHIM}\n${BOOT}`, { eval: true }),
    heard = [],
    seen = [];
  desk.port1.on('message', (m) => heard.push(m));
  page.port1.on('message', (m) => seen.push(m));
  w.postMessage({ code, ports: [desk.port2, page.port2] }, [desk.port2, page.port2]);
  const until = async (so) => {
    for (let i = 0; i < 300 && !so(); i++) await new Promise((r) => setTimeout(r, 10));
    assert.ok(so(), JSON.stringify({ heard, seen }));
  };
  try {
    await go({ desk: desk.port1, page: page.port1, heard, seen, until });
  } finally {
    await w.terminate();
    desk.port1.close();
    page.port1.close();
  }
}

test('what comes in reaches it, and what it gives out goes straight to the desk', () =>
  part(
    `
  hetu.on('n', (n) => hetu.send('twice', n * 2)); hetu.on('go', () => hetu.send('went')); hetu.on('t', (t, parts) => hetu.send('said', t + parts.length));`,
    async ({ desk, heard, until }) => {
      desk.postMessage({ in: 'n', number: 0.25 });
      desk.postMessage({ in: 'go', trigger: true });
      desk.postMessage({ in: 't', text: 'a', parts: [{ text: 'a' }] });
      await until(() => heard.length === 3);
      assert.deepEqual(heard, [{ out: 'twice', value: 0.5 }, { out: 'went' }, { out: 'said', value: 'a1' }]);
    },
  ));

test('only who asks for it hears that a number stopped, and nothing can be given on', () =>
  part(
    `
  hetu.on('n', (n) => hetu.send('plain', n.toFixed(1))); hetu.on('n', (n) => hetu.send('on', n), { none: true });
  hetu.on('late', () => hetu.on('n', (n) => hetu.send('later', n), { none: true }));`,
    async ({ desk, heard, until }) => {
      desk.postMessage({ in: 'n', number: 0.5 });
      desk.postMessage({ in: 'n', number: null });
      desk.postMessage({ in: 'late', trigger: true });
      desk.postMessage({ in: 'n', number: 0 });
      await until(() => heard.length === 6);
      assert.deepEqual(heard, [
        { out: 'plain', value: '0.5' },
        { out: 'on', value: 0.5 },
        { out: 'on', value: null },
        { out: 'plain', value: '0.0' },
        { out: 'on', value: 0 },
        { out: 'later', value: 0 },
      ]);
    },
  ));

test('the page gets one state at a time, and then only the newest', () =>
  part('hetu.tell((n) => { for (let i = 1; i <= n; i++) hetu.draw(i); });', async ({ page, seen, until }) => {
    page.postMessage({ tell: 5 });
    await until(() => seen.length);
    await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(seen, [{ state: 1 }]);
    page.postMessage({ took: true });
    await until(() => seen.length > 1);
    page.postMessage({ took: true });
    await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(seen, [{ state: 1 }, { state: 5 }]);
  }));

test('it hears what the card saved, what was told before it listened, and whether it’s still there', () =>
  part(
    `hetu.ready.then((s) => { hetu.send('was', s); hetu.tell((x) => hetu.send('told', x)); });`,
    async ({ page, heard, seen, until }) => {
      page.postMessage({ tell: 'early' });
      page.postMessage({ start: 'kept' });
      page.postMessage({ ping: true });
      await until(() => heard.length === 2 && seen.length === 1);
      assert.deepEqual(heard, [
        { out: 'was', value: 'kept' },
        { out: 'told', value: 'early' },
      ]);
      assert.deepEqual(seen, [{ alive: true }]);
    },
  ));

test('a mistake is told with its line, and the rest goes on', () =>
  part(
    `hetu.on('n', () => {\n  nothing();\n});\nhetu.on('n', () => hetu.send('ok', 1));`,
    async ({ desk, heard, until }) => {
      desk.postMessage({ in: 'n', number: 1 });
      await until(() => heard.length === 2);
      assert.match(heard[0].problem, /nothing is not defined \(line 2 of the data part\)/);
      assert.deepEqual(heard[1], { out: 'ok', value: 1 });
    },
  ));

test('only a page with a data part may start a worker, from its own text, and it still reaches no address', () => {
  const csp = (body) => headersOf(framePage(body))['Content-Security-Policy'];
  assert.equal(csp('<p>hetu/data</p><script>1</script>'), FRAME_HEADERS['Content-Security-Policy']);
  const on = csp('<script type="hetu/data">1</script>');
  assert.match(on, /worker-src blob:;/);
  assert.match(on, /connect-src 'none'/);
  assert.equal(on.replace('worker-src blob:', "worker-src 'none'"), FRAME_HEADERS['Content-Security-Policy']);
});

test('the page’s start starts the one worker, and forbids any other before the card’s code runs', () => {
  const page = flat(framePage('<script type="hetu/data">1</script><script>mine()</script>')),
    at = (x) => {
      const i = page.indexOf(x);
      assert.ok(i > 0, x);
      return i;
    };
  assert.match(page, /shut\.content = "worker-src 'none'"/);
  const made = at('const w = start(DATA_PART)'),
    framed = at('document.head.append(home)'),
    shut = at('document.head.append(shut)'),
    gone = at("'WebTransport', 'Worker', 'SharedWorker']");
  assert.ok(made < shut && framed < shut && shut < gone && gone < at('mine()'));
  assert.equal(page.split('new Worker(').length, 2);
  assert.match(page, /const DATA_PART = "/);
  assert.match(flat(framePage('<script>mine()</script>')), /const DATA_PART = null;/, 'a card without one starts none');
});
