// A card that another computer draws for this screen (desk/custom/drawn.js), in a real browser. The other computer, and the line to it, are pretended in the page: a stand-in for
// RTCPeerConnection has the card's own page out of sight and a picture that changes. The real line between two browsers is tried in ../client-go/draw_test.go.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMade } from '../src/custom/made.js';
import { openDesk, ME } from './open.js';
import { card, middle, tab, until } from './use.js';

const PC = { id: 'pc-00000001', name: 'Not' },
  T = (name) => [{ name, type: 'text', label: name }];
const CODE = `<main class="card-root"><p class="card-look" id="p">-</p></main><script>
  hetu.on('in', (x) => { p.textContent = x; hetu.send('out', 'back ' + x); });
</script>`,
  SINK = `<main class="card-root"><p class="card-look" id="p">-</p></main><script>
  let n = 0; hetu.on('in', (x) => { p.textContent = x; }); addEventListener('pointerdown', () => hetu.send('out', 'v' + ++n));
</script>`;

/** Runs in the page before the desk does. */
function pretend() {
  if (parent === top && window !== top && location.href === 'about:blank' && origin !== 'null' && parent.far) {
    globalThis.RTCPeerConnection = parent.RTCPeerConnection; // the line has a page of its own
    return;
  }
  if (top !== window || location.pathname !== '/') return;
  const SDP = [
    'a=fingerprint:sha-256 ' + Array(32).fill('AB').join(':'),
    'a=ice-ufrag:abcd',
    'a=ice-pwd:' + 'w'.repeat(24),
    'a=candidate:1 1 udp 1 192.168.1.20 50000 typ host',
    'a=fmtp:102 level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f',
  ].join('\r\n');
  const far = (globalThis.far = { hand: [], frames: 0, still: false, pcs: 0, open: 0, name: '' });
  globalThis.RTCPeerConnection = class {
    iceGatheringState = 'complete';
    connectionState = 'new';
    channels = {};
    constructor() {
      far.pcs++;
      far.open++;
      far.pc = this;
    }
    addTransceiver() {
      return {
        receiver: {
          getStats: async () => new Map([[1, { type: 'inbound-rtp', framesReceived: far.still ? 0 : far.frames }]]),
        },
      };
    }
    createDataChannel(label) {
      return (this.channels[label] = { readyState: 'connecting', send: (x) => this[label](JSON.parse(x)) });
    }
    async setLocalDescription() {
      this.localDescription = { sdp: SDP };
    }
    async setRemoteDescription() {
      const c = document.createElement('canvas');
      Object.assign(c, { width: 800, height: 600 });
      const g = c.getContext('2d');
      this.timer = setInterval(() => {
        far.frames++;
        g.fillStyle = `hsl(${(far.frames * 3) % 360} 45% 45%)`;
        g.fillRect(0, 0, 800, 600);
        this.tell({ sent: far.frames });
      }, 50);
      this.ontrack({ receiver: {}, track: c.captureStream(20).getVideoTracks()[0] });
      this.turn('connected');
      for (const x of Object.values(this.channels)) x.readyState = 'open';
      this.channels.hand.onopen();
    }
    turn(state) {
      this.connectionState = state;
      this.onconnectionstatechange?.();
    }
    tell(m) {
      this.channels.desk.onmessage?.({ data: JSON.stringify(m) });
    }
    hand(m) {
      far.hand.push(m);
    }
    desk(m) {
      if ('shown' in m) far.shown = m.shown;
      if ('seen' in m) (far.seen ||= []).push(m.seen);
      if (m.begin) {
        const f = (this.frame = document.createElement('iframe'));
        Object.assign(f, { name: m.begin.name, src: far.page });
        f.setAttribute('sandbox', 'allow-scripts allow-forms');
        f.style.cssText = 'position:fixed;left:-900px;width:400px;height:300px';
        addEventListener(
          'message',
          (e) => {
            if (e.source !== f.contentWindow || e.data?.hetu !== 'hello') return;
            e.stopImmediatePropagation(); // the desk isn't meant to know of this one
            this.port = e.ports[0];
            this.port.onmessage = ({ data }) => this.tell({ way: 'wire', m: data });
            this.tell({ up: true });
            this.tell({ shows: true });
          },
          true,
        );
        document.body.append(f);
      } else if (m.to === 'wire') {
        if (m.m.scheme) far.scheme = m.m.scheme;
        if ('rest' in m.m) far.rest = m.m.rest;
        this.port?.postMessage(m.m);
      }
    }
    close() {
      clearInterval(this.timer);
      this.frame?.remove();
      far.open--;
    }
  };
  globalThis.RTCRtpReceiver = { getCapabilities: () => ({ codecs: [] }) };
}

async function board(t, { priv = false, none = false, last = false } = {}) {
  const places = none ? [] : [PC];
  const seed = (db, desk) => {
    const made = makeMade({ db, desk }),
      make = (name, code) =>
        made.tool(ME, 'artifact_make', {
          ...{ name, code, inlets: T('in'), outlets: T('out'), board: 'own', author: 'claude', conn: 'c' },
          ...{ not_these: [], why_new: 'For a test.' },
        }).artifact,
      heavy = make('Heavy', CODE),
      sink = make('Sink', SINK);
    const b = structuredClone(desk.list(ME).find((x) => x.id === 'own')),
      pane = (id, a, x) => ({
        id,
        app: 'made',
        title: id,
        made: a,
        ports: { in: T('in'), out: T('out') },
        x,
        y: 0,
        w: 432,
        h: 360,
      });
    b.layout.panes = [pane('source', sink, 0), pane('heavy', heavy, 480), pane('sink', sink, 960)];
    b.layout.cables = [
      { from: 'source', out: 'out', to: 'heavy', in: 'in' },
      ...(last ? [] : [{ from: 'heavy', out: 'out', to: 'sink', in: 'in' }]), // what its data goes to keeps it running out of view
    ];
    assert.equal(desk.put(ME, 'own', b).status, 200);
    if (priv) desk.locks.set(ME, ['source'], 'private');
  };
  const got = await openDesk(t, [['own', 'Own', { panes: [] }]], { seed }),
    { page } = got,
    is = { n: 0, state: 'opening', on: PC.name, line: null, why: '' },
    asked = [];
  await page.addInitScript(pretend);
  await page.route('**/desk/api/draw', async (route) => {
    const r = route.request();
    if (r.method() === 'GET') return route.fulfill({ json: { places } });
    const b = r.postDataJSON();
    asked.push(b);
    if (b.do === 'open') Object.assign(is, { n: is.n + 1, state: 'asks', line: null, why: '' });
    else if (b.do === 'stands')
      for (let i = 0; i < 20 && b.n === is.n; i++)
        await new Promise((go) => {
          setTimeout(go, 100);
        });
    await route.fulfill({ json: { id: 'x1', ...is } }).catch(() => {});
  });
  const news = (x) => Object.assign(is, x, { n: is.n + 1 });
  await page.reload();
  await tab(page, 'own').click();
  const heavy = card(page, 'heavy'),
    row = heavy.locator('.made-there-row'),
    words = (id) => card(page, id).frameLocator('iframe').locator('#p').innerText();
  await heavy.frameLocator('iframe').locator('#p').waitFor();
  await page.evaluate(
    (src) => {
      globalThis.far.page = src;
    },
    await heavy.locator('iframe').getAttribute('src'),
  );
  const menu = async () => {
    await heavy
      .locator('.pane-bar, header')
      .first()
      .click({ button: 'right', position: { x: 30, y: 10 } });
    const m = page.locator('.ctx');
    await m.getByText('View', { exact: true }).click();
    await m.getByText('Draw on').click();
    return m;
  };
  const go = async () => {
    await (await menu()).getByText('Not', { exact: true }).click();
    await row.getByText('asks you first').waitFor();
    news({
      state: 'on',
      line: {
        print: Array(32).fill('CD').join(':'),
        name: 'efgh',
        word: 'v'.repeat(24),
        at: [['192.168.1.21', 50001]],
      },
    });
    await row.getByText('Drawn on Not').waitFor();
    await page.waitForTimeout(700);
  };
  const says = (re) =>
      until(
        `it says ${re}`,
        () => row.innerText(),
        (x) => re.test(x),
        9000,
      ),
    hand = () =>
      page.evaluate(() =>
        globalThis.far.hand
          .splice(0)
          .filter((m) => m.do !== 'size' && m.do !== 'over')
          .map((m) => m.do),
      );
  return { ...got, places, heavy, row, words, menu, go, news, says, hand, asked };
}

test('a card drawn elsewhere: values and presses go both ways, and it comes home by a press', async (t) => {
  const d = await board(t),
    { page, heavy, row } = d;
  await d.go();
  // The stand-in sends about 20 pictures a second.
  const fps = await until(
    'it says how many arrive',
    () => row.innerText(),
    (x) => /\d+ fps here/.test(x),
  );
  assert.ok(Number(/(\d+) fps/.exec(fps)[1]) <= 25, fps);
  const opened = d.asked.find((x) => x.do === 'open');
  assert.deepEqual([opened.card, opened.to, opened.line.at], ['heavy', PC.id, [['192.168.1.20', 50000]]]);
  const src = await middle(card(page, 'source').locator('iframe'));
  await page.mouse.click(src.x, src.y);
  await until(
    'it came through',
    () => d.words('sink'),
    (x) => x === 'back v1',
  );
  const at = await middle(heavy.locator('iframe'));
  await d.hand();
  await page.mouse.click(at.x, at.y);
  assert.deepEqual(await d.hand(), ['down', 'up']);
  await page.keyboard.type('secret');
  assert.deepEqual(await d.hand(), [], 'no key goes over');
  await page.emulateMedia({ colorScheme: 'dark' });
  await until(
    'it’s told of the dark',
    () => page.evaluate(() => globalThis.far.scheme),
    (x) => x === 'dark',
  );
  // A press that closes a menu isn't for the card.
  await card(page, 'sink')
    .locator('.pane-bar, header')
    .first()
    .click({ button: 'right', position: { x: 30, y: 10 } });
  await page.locator('.ctx').waitFor();
  await page.mouse.click(at.x, at.y);
  assert.deepEqual(await d.hand(), []);
  // Nor one on a picture that stood still.
  await page.waitForTimeout(800);
  await page.evaluate(() => {
    globalThis.far.still = true;
  });
  await page.waitForTimeout(1600);
  await page.mouse.click(at.x, at.y);
  assert.deepEqual(await d.hand(), []);
  await row.getByRole('button', { name: 'Draw it here' }).click();
  await until(
    'it runs here',
    () => d.words('heavy'),
    (x) => x === 'v1',
  );
  assert.equal(await row.count(), 0);
  assert.equal(await page.evaluate(() => globalThis.far.open), 0);
  assert.equal(d.asked.at(-1).do, 'end');
  assert.deepEqual(d.errors, []);
});

test('the other computer hears how many arrive, and rests while nobody sees the card', async (t) => {
  const d = await board(t, { last: true }),
    { page } = d,
    far = (k) => page.evaluate((x) => globalThis.far[x], k);
  await d.go();
  const shown = await until(
    'it hears how many arrive',
    () => far('shown'),
    (n) => n > 4,
  );
  assert.ok(shown <= 25, String(shown));
  const hide = (on) =>
    page.evaluate((hidden) => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
      document.dispatchEvent(new Event('visibilitychange'));
    }, on);
  await hide(true);
  await hide(false);
  assert.deepEqual(await far('seen'), [true, false, true]);
  const fold = () => d.heavy.locator('[data-act="fold"]').click();
  await fold(); // to its essentials, which this one's few lines are
  await fold(); // to its bar
  await until(
    'it rests while only its bar shows',
    () => far('rest'),
    (x) => x === true,
  );
  await fold();
  await until(
    'it goes on',
    () => far('rest'),
    (x) => x === false,
  );
  assert.deepEqual(d.errors, []);
});

test('the button on a card’s bar comes with the computer, says where the card is drawn and changes it', async (t) => {
  const d = await board(t, { none: true }),
    { page, heavy, row } = d,
    button = heavy.locator('[data-act="drawn-on"]');
  assert.equal(await button.isVisible(), false, 'no computer can');
  d.places.push(PC);
  await page.evaluate(() => dispatchEvent(new Event('hetu:computers')));
  await button.waitFor();
  assert.equal(await button.getAttribute('aria-pressed'), 'false');
  await button.click();
  await page.locator('.ctx').getByText('Not', { exact: true }).click();
  await row.getByText('asks you first').waitFor();
  assert.deepEqual(
    [await button.getAttribute('aria-pressed'), await button.getAttribute('aria-label')],
    ['true', 'Drawn on Not'],
  );
  d.news({ state: 'over', why: 'Nobody at that computer said yes.', line: null });
  await d.says(/said yes/);
  assert.equal(await button.getAttribute('aria-pressed'), 'false', 'it came home');
  assert.deepEqual(d.errors, []);
});

test('it comes home by itself: ended there, or out of reach, and says why with a way back', async (t) => {
  const d = await board(t),
    { page, heavy, row } = d;
  await d.go();
  d.news({ state: 'over', why: 'Closed at that computer.', line: null });
  await d.says(/Closed at that computer\.\s+Draw on Not/);
  await heavy.frameLocator('iframe').locator('#p').waitFor();
  await row.getByRole('button', { name: 'Draw on Not' }).click();
  await row.getByText('asks you first').waitFor();
  d.news({ state: 'over', why: 'Nobody at that computer said yes.', line: null });
  await d.says(/said yes/);
  await d.go();
  await page.evaluate(() => globalThis.far.pc.turn('disconnected'));
  await d.says(/out of reach/);
  assert.ok(await heavy.locator('.made-there.dim').count());
  await page.evaluate(() => globalThis.far.pc.turn('connected'));
  await d.says(/Drawn on Not/);
  await page.evaluate(() => globalThis.far.pc.turn('failed'));
  await d.says(/The line to Not dropped/);
  assert.equal(await page.evaluate(() => globalThis.far.open), 0, 'the line is shut before it runs here again');
  assert.deepEqual(d.errors, []);
});

test('back from another app it opens there again by itself, once', async (t) => {
  const d = await board(t),
    { page, heavy, row } = d;
  await d.go();
  const hide = (on) =>
      page.evaluate((hidden) => {
        Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
        document.dispatchEvent(new Event('visibilitychange'));
      }, on),
    opens = () => d.asked.filter((x) => x.do === 'open').length,
    before = await d.words('sink');
  await hide(true);
  await page.evaluate(() => globalThis.far.pc.turn('disconnected'));
  await page.waitForTimeout(5600); // the page may run on for a while: it doesn't come home then
  assert.deepEqual([opens(), await d.words('sink')], [1, before]);
  assert.equal(await row.getByRole('button', { name: 'Draw on Not' }).count(), 0);
  await hide(false);
  await until('it asks again', opens, (n) => n === 2);
  await d.says(/asks you first/);
  d.news({ state: 'over', why: 'Nobody at that computer said yes.', line: null });
  await d.says(/said yes/);
  await row.getByRole('button', { name: 'Draw on Not' }).waitFor();
  assert.equal(opens(), 2, 'not a third time');
  await heavy.frameLocator('iframe').locator('#p').waitFor();
  assert.equal(await page.evaluate(() => globalThis.far.open), 0);
  assert.deepEqual(d.errors, []);
});

test('a card that something private reaches can’t be drawn elsewhere', async (t) => {
  const d = await board(t, { priv: true }),
    m = await d.menu();
  await m.getByText('Not for this card').waitFor();
  assert.ok(
    await m
      .getByRole('menuitem', { name: 'Not', exact: true })
      .or(m.getByRole('menuitemradio', { name: 'Not', exact: true }))
      .isDisabled(),
  );
  assert.equal(await d.page.evaluate(() => globalThis.far.pcs), 0);
});
