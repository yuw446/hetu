import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMixing } from '../../desk/sound/mixing.js';
import { makeNumbers } from '../../desk/cards/numbers.js';

/** As much of a page as mixing.js looks at. says: every type the desk gave Safari. */
function desk(t, touch = true) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const says = [],
    page = Object.assign(new EventTarget(), { activeElement: null }),
    win = new EventTarget();
  const session = {
    now: 'auto',
    get type() {
      return this.now;
    },
    set type(x) {
      this.now = x;
      says.push(x);
    },
  };
  const mixing = makeMixing({ session, page, win, site: (f) => !!f.site, touch });
  /** A video or a sound: what happens to it is heard by itself, and by the page while it's on it. */
  const media = (muted = false) => {
    const x = Object.assign(new EventTarget(), { paused: true, ended: false, muted });
    return Object.assign(x, {
      play() {
        x.paused = false;
        const e = new Event('play');
        Object.defineProperty(e, 'target', { value: x });
        page.dispatchEvent(e);
      },
      pause() {
        x.paused = true;
        x.dispatchEvent(new Event('pause'));
      },
      mute(on) {
        x.muted = on;
        x.dispatchEvent(new Event('volumechange'));
      },
    });
  };
  return { says, session, mixing, media, page, win, later: (ms = 1000) => t.mock.timers.tick(ms) };
}

test('music from other apps goes on from the start, and a browser that can’t be told is left alone', (t) => {
  assert.deepEqual(desk(t).says, ['ambient']);
  const none = makeMixing({ session: undefined, page: null, win: null });
  none.take({});
  none.letGo({});
  none.left(() => {});
});
test('a video with sound takes the speaker while it plays, and lets go when it’s paused or its card is closed', (t) => {
  const d = desk(t),
    a = d.media(),
    b = d.media();
  a.play();
  assert.equal(d.session.type, 'auto');
  b.play();
  a.pause();
  d.later();
  assert.equal(d.session.type, 'auto', 'the other still plays');
  b.pause();
  assert.equal(d.session.type, 'auto');
  d.later();
  assert.equal(d.session.type, 'ambient');
  a.play();
  a.pause();
  d.later(500);
  a.play();
  d.later();
  assert.equal(d.session.type, 'auto', 'moved along');
});
test('a muted picture takes nothing until its sound is on', (t) => {
  const d = desk(t),
    cam = d.media(true);
  cam.play();
  assert.deepEqual(d.says, ['ambient']);
  cam.mute(false);
  assert.equal(d.session.type, 'auto');
  cam.mute(true);
  d.later();
  assert.equal(d.session.type, 'ambient');
});
test('a site in a frame has it from a press into it until its card is closed, and Hetu’s own frames never', (t) => {
  const d = desk(t),
    site = { site: true, isConnected: true };
  d.page.activeElement = { isConnected: true };
  d.win.dispatchEvent(new Event('blur'));
  assert.deepEqual(d.says, ['ambient']);
  d.page.activeElement = site;
  d.win.dispatchEvent(new Event('blur'));
  assert.equal(d.session.type, 'auto');
  d.page.dispatchEvent(new Event('pointerup'));
  d.later();
  assert.equal(d.session.type, 'auto');
  site.isConnected = false;
  d.page.dispatchEvent(new Event('pointerup'));
  d.later();
  assert.equal(d.session.type, 'ambient');
});
test('after a microphone, Safari is told to stop recording even while a video goes on', (t) => {
  const d = desk(t),
    a = d.media(),
    mic = {};
  a.play();
  d.mixing.take(mic, true);
  d.mixing.letGo(mic);
  d.later(500);
  assert.equal(d.says.at(-1), 'auto', 'it gets to close first');
  d.later(500);
  assert.deepEqual(d.says, ['ambient', 'auto', 'ambient', 'auto']);
  a.pause();
  d.later();
  assert.equal(d.session.type, 'ambient');
});
test('a video that starts right after a microphone doesn’t keep it recording, and a second microphone isn’t cut off', (t) => {
  const d = desk(t),
    a = d.media(),
    one = {},
    two = {};
  d.mixing.take(one, true);
  d.mixing.take(two, true);
  d.mixing.letGo(one);
  d.later();
  assert.deepEqual(d.says, ['ambient', 'auto'], 'the other is still on');
  d.mixing.letGo(two);
  a.play();
  d.later();
  assert.deepEqual(d.says, ['ambient', 'auto', 'ambient', 'auto']);
});
test('leaving Hetu turns microphones off on an iPad, and not on a computer', (t) => {
  for (const touch of [true, false]) {
    t.mock.timers.reset();
    const d = desk(t, touch);
    let stops = 0;
    d.mixing.left(() => stops++);
    d.page.hidden = true;
    d.page.dispatchEvent(new Event('visibilitychange'));
    d.page.hidden = false;
    d.page.dispatchEvent(new Event('visibilitychange'));
    assert.equal(stops, touch ? 1 : 0);
  }
});
test('a Mic takes it before the microphone opens, and lets go when it stops, fails or is closed', async (t) => {
  const d = desk(t),
    was = ['AudioContext', 'window', 'navigator'].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  t.after(() => {
    for (const [k, x] of was)
      if (x) Object.defineProperty(globalThis, k, x);
      else delete globalThis[k];
  });
  const put = (k, value) => Object.defineProperty(globalThis, k, { configurable: true, writable: true, value });
  const all = [], // every track, and the copies that other cards were given
    made = (x) => (all.push(x), x);
  let asked = null,
    refused = false;
  put('window', { addEventListener() {} });
  put(
    'AudioContext',
    class {
      constructor() {
        asked = d.session.type;
      }
      createAnalyser() {
        return {};
      }
      createMediaStreamSource() {
        return { connect() {} };
      }
      resume() {
        return Promise.resolve();
      }
      close() {
        return Promise.resolve();
      }
    },
  );
  put('navigator', {
    mediaDevices: {
      async getUserMedia() {
        if (refused) throw Object.assign(new Error(), { name: 'NotAllowedError' });
        const track = () => {
          const x = {
            readyState: 'live',
            stop: () => (x.readyState = 'ended'),
            addEventListener() {},
            clone: () => made(track()),
          };
          return x;
        };
        const tracks = [made(track())];
        return { getTracks: () => tracks, getAudioTracks: () => tracks };
      },
    },
  });
  let press;
  const el = () => ({
    style: { setProperty() {} },
    classList: { toggle() {} },
    setAttribute() {},
    append() {},
    replaceChildren() {},
    isConnected: true,
  });
  const n = makeNumbers(
    {
      el,
      fill() {},
      iconButton: el,
      turns: (id, { flip }) => {
        press = flip;
      },
    },
    { pane: () => ({ id: 'm', app: 'mic' }), save() {}, mixing: d.mixing },
  );
  put('requestAnimationFrame', () => 0);
  t.after(() => delete globalThis.requestAnimationFrame);
  n.view({ id: 'm', app: 'mic' });
  await press();
  await new Promise(setImmediate);
  assert.equal(asked, 'auto');
  d.later();
  assert.equal(d.session.type, 'auto', 'while it’s on');
  n.soundOf('m');
  assert.deepEqual(
    all.map((x) => x.readyState),
    ['live', 'live'],
  );
  await press();
  assert.deepEqual(
    all.map((x) => x.readyState),
    ['ended', 'ended'],
    'a copy would keep the microphone on',
  );
  d.later();
  assert.equal(d.session.type, 'ambient', 'stopped');
  await press();
  await new Promise(setImmediate);
  assert.equal(d.session.type, 'auto');
  d.page.hidden = true;
  d.page.dispatchEvent(new Event('visibilitychange'));
  assert.ok(
    all.every((x) => x.readyState === 'ended'),
    'they left Hetu',
  );
  d.later();
  assert.equal(d.session.type, 'ambient', 'left');
  await press();
  await new Promise(setImmediate);
  assert.equal(d.session.type, 'auto');
  n.keep(new Set());
  d.later();
  assert.equal(d.session.type, 'ambient', 'closed');
  refused = true;
  await press();
  await new Promise(setImmediate);
  d.later();
  assert.equal(d.session.type, 'ambient', 'refused');
});
