// A custom card drawn on another computer (drawn-choice.js), as this screen shows it. In the card's place is a frame of the desk's own with the live picture. What a hand
// does there goes to that computer, and what the card says comes back as if its page were here, so the desk goes on deciding about everything. See "Drawing for
// another screen" in client/CONTRACT.md.
//
// - A press is what the desk itself saw in this frame. That goes to safe.js as a card's own proof does; what comes from there never counts as one.
// - No key goes over. While a window or a menu of the desk's is open no press does, nor one on a picture that's over a second old.
// - The line to Hetu is asked every few seconds whether this still stands. Without it both ends stop.
import { api } from '../shared/api.js';
import { describe, fieldsOf, makeWire } from './drawn-wire.js';

const WINDOWS = 'dialog[open], .ctx, .menu:not([hidden])',
  AFTER = 600, // ms after one closes until a press goes over again
  OLD = 1000, // ms: the oldest picture that's pressed on
  BACK = 20_000, // ms after this page is looked at again in which a lost line is opened anew
  AGAIN = 1500,
  AWAY = 5000, // the picture stays this long, dimmed, before the card comes home
  JOIN = 15_000,
  SIGN = 15_000, // of life from Hetu
  FINGERS = 5;
const rest = (ms) => new Promise((go) => setTimeout(go, ms));
const post = async (body) => {
  const r = await api('/desk/api/draw', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { ok: r.ok, http: r.status, ...(await r.json().catch(() => ({}))) };
};

/** How old the picture is, by the pictures' own count and one clock: told(n) that the other side had sent n by now, has(n) that n came. */
export function makeAge(now = () => performance.now()) {
  let sent = [], // [when it was told, how many]
    lost = Infinity, // the fewest that were ever missing: those never come
    came = 0,
    at = -Infinity;
  return {
    told(n) {
      sent.push([now(), n]);
      if (sent.length > 60) sent = sent.slice(-40);
      lost = Math.min(lost, n - came);
    },
    has(n) {
      came = n;
    },
    age() {
      for (const [t, n] of sent) if (n - Math.max(0, lost) <= came + 1) at = Math.max(at, t);
      return now() - at;
    },
  };
}

/** The line itself: { line: our fields, take(their fields), say(message), hand(what), end(), age() }. on: { picture(stream), hears(message), state(what) }. */
export async function openLine(on) {
  // In a page of its own each time. Safari gives a page one name (.local) in place of its address and keeps to it, but after another app was in front nobody answers to
  // that name any more, and the other computer looks for it in vain. A new page gets a new name.
  const home = document.createElement('iframe');
  home.hidden = true;
  document.body.append(home);
  const pc = new home.contentWindow.RTCPeerConnection({ bundlePolicy: 'max-bundle' }),
    way = pc.addTransceiver('video', { direction: 'recvonly' }),
    desk = pc.createDataChannel('desk'),
    hand = pc.createDataChannel('hand'),
    age = makeAge();
  const kinds = RTCRtpReceiver.getCapabilities?.('video')?.codecs || [],
    first = kinds.filter((c) => /h264/i.test(c.mimeType));
  if (first.length) way.setCodecPreferences?.([...first, ...kinds.filter((c) => !/h264/i.test(c.mimeType))]);
  const wire = makeWire(desk, (m) => (Number.isFinite(m?.sent) ? age.told(m.sent) : on.hears(m)));
  pc.ontrack = (e) => {
    if ('jitterBufferTarget' in e.receiver) e.receiver.jitterBufferTarget = 0;
    on.picture(new MediaStream([e.track]));
  };
  pc.onconnectionstatechange = () => on.state(pc.connectionState);
  hand.onopen = () => on.state('open');
  await pc.setLocalDescription();
  if (pc.iceGatheringState !== 'complete')
    await Promise.race([
      rest(2000),
      new Promise((go) => {
        pc.onicegatheringstatechange = () => pc.iceGatheringState === 'complete' && go();
      }),
    ]);
  const line = fieldsOf(pc.localDescription.sdp, true),
    count = setInterval(async () => {
      for (const r of (await way.receiver.getStats()).values())
        if (r.type === 'inbound-rtp') age.has(r.framesReceived ?? r.framesDecoded ?? 0);
    }, 200);
  return {
    line,
    take: (theirs) => pc.setRemoteDescription({ type: 'answer', sdp: describe(theirs, line.video, false) }),
    say: wire.send,
    hand: (m) => hand.readyState === 'open' && hand.send(JSON.stringify(m)),
    age: age.age,
    end() {
      clearInterval(count);
      pc.onconnectionstatechange = pc.ontrack = hand.onopen = desk.onmessage = null;
      pc.close();
      home.remove();
    },
  };
}

/** What a hand does in the frame. send(what): to the other computer. may(): whether a press may go. saw('press' or 'up'): the desk saw a real one. */
export function followHand(win, { send, may, saw, now = () => performance.now() }) {
  const fingers = new Map(); // pointer → its number there
  let mouse = null, // the one that's down: { button, count }
    last = { at: -Infinity, x: 0, y: 0, count: 0 };
  const at = (e) => ({
      x: Math.round(e.clientX * 10) / 10,
      y: Math.round(e.clientY * 10) / 10,
      mods: (e.altKey && 1) | (e.ctrlKey && 2) | (e.metaKey && 4) | (e.shiftKey && 8),
    }),
    hear = (what, fn) => win.addEventListener(what, (e) => e.isTrusted && fn(e), { capture: true, passive: false });
  function drop() {
    if (!fingers.size && !mouse) return;
    if (fingers.size) send({ do: 'drop' });
    if (mouse) send({ do: 'up', x: last.x, y: last.y, button: mouse.button, count: mouse.count });
    fingers.clear();
    mouse = null;
    saw('up');
  }
  hear('pointerdown', (e) => {
    saw('press'); // also of one that doesn't go over: the keyboard came here by it
    if (!may()) return;
    try {
      e.target.setPointerCapture?.(e.pointerId);
    } catch {}
    if (e.pointerType === 'mouse') {
      if (mouse || e.button === 1) return;
      const again = now() - last.at < 400 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 5;
      last = { at: now(), x: e.clientX, y: e.clientY, count: again ? (last.count % 3) + 1 : 1 };
      mouse = { button: e.button, count: last.count };
      return send({ do: 'down', ...at(e), ...mouse });
    }
    const id = [...Array(FINGERS).keys()].find((n) => ![...fingers.values()].includes(n));
    if (id === undefined) return;
    fingers.set(e.pointerId, id);
    send({ do: 'land', id, ...at(e) });
  });
  hear('pointermove', (e) => {
    if (e.pointerType !== 'mouse') {
      if (fingers.has(e.pointerId)) send({ do: 'slide', id: fingers.get(e.pointerId), ...at(e) });
    } else if (mouse) send({ do: 'drag', ...at(e), button: mouse.button });
    else if (may()) send({ do: 'over', ...at(e) });
  });
  const up = (e) => {
    if (e.pointerType === 'mouse') {
      if (!mouse) return saw('up');
      send({ do: 'up', ...at(e), ...mouse });
      mouse = null;
    } else {
      if (!fingers.has(e.pointerId)) return saw('up');
      const id = fingers.get(e.pointerId);
      fingers.delete(e.pointerId);
      send({ do: 'rise', id, ...at(e) });
    }
    if (!fingers.size && !mouse) saw('up');
  };
  // Its words don't go over, but Undo, Redo and Tab are the desk's, as in any other card.
  hear('keydown', (e) => {
    const key = e.key.toLowerCase(),
      again = (key === 'z' && e.shiftKey) || (key === 'y' && e.ctrlKey && !e.metaKey);
    if (key === 'tab') return saw('tab');
    if (e.repeat || !(e.metaKey || e.ctrlKey) || e.altKey || !(key === 'z' || again)) return;
    e.preventDefault();
    saw(again ? 'redo' : 'undo');
  });
  hear('blur', () => saw('left'));
  hear('pointerup', up);
  hear('pointercancel', (e) => (e.pointerType === 'mouse' ? up(e) : fingers.has(e.pointerId) && drop()));
  hear('wheel', (e) => {
    e.preventDefault();
    const by = e.deltaMode === 1 ? 16 : 1;
    if (may()) send({ do: 'wheel', ...at(e), dx: e.deltaX * by, dy: e.deltaY * by });
  });
  for (const what of ['contextmenu', 'dragstart', 'gesturestart', 'touchstart']) hear(what, (e) => e.preventDefault());
  return { drop };
}

/**
 * Shows the card in its place. kit: { el, frame: how its frame is watched (safe.js), keyboard, name(theme): what its page is started with, scheme(): the theme chosen for Hetu or '' for the device's, choice: drawn-choice.js, to: { id, name }, still(): whether
 * this opening counts, place(frame): puts it there, up(): it's drawn, home(): open it here }. v: the card.
 */
export function drawThere(v, { el, keyboard, watch, name, scheme, choice, to, still, place, up, home }) {
  const frame = el('iframe', { class: 'made-there', title: v.name || 'Card' }),
    says = el('span', { role: 'status' }),
    rate = el('span', { class: 'made-there-rate', title: 'Pictures a second, as this screen shows them' }),
    row = el(
      'div',
      { class: 'made-there-row', 'data-asks': '' },
      says,
      rate,
      el('button', { type: 'button', onclick: () => choice.choose(v.id, null) }, 'Draw it here'),
    ),
    proof = new MessageChannel(),
    video = document.createElement('video');
  // The other computer may be set to dark while this one is light, so its page is always told which.
  const night = matchMedia('(prefers-color-scheme: dark)'),
    theme = () => scheme() || (night.matches ? 'dark' : 'light'),
    turned = () => port && line.say({ to: 'wire', m: { scheme: theme() } }),
    // Nothing is drawn there while this page is behind another or the screen is off, as nothing would be here.
    seen = () => {
      if (!document.hidden && left) {
        woke.back = woke.heard = performance.now();
        left = false;
        video.play?.().catch(() => {}); // Safari may have stopped it
        if (dim) waits();
      } else left ||= document.hidden;
      if (port) line.say({ seen: !document.hidden });
    };
  // A tablet holds a page still while another app is in front, and the line doesn't live through that for long.
  const woke = { back: -Infinity, heard: 0 }; // when this page was looked at again, and when Hetu last answered
  let left = document.hidden,
    line = null,
    id = '',
    over = false,
    hand = null,
    port = null,
    painted = Infinity, // when its page said that it shows
    shown = false,
    data = null,
    sized = '',
    windows = -Infinity,
    dim = 0;
  const tell = (words) => {
    if (says.textContent !== words) says.textContent = words;
  };
  /** The card is painted there and a picture of that is here: until then the mark that says it's opening stays. */
  function ready() {
    if (over || shown || !port || !video.videoWidth || performance.now() - line.age() < painted) return;
    shown = true;
    tell(`Drawn on ${to.name}`);
    up();
  }
  // What the card itself counts is how fast it's drawn there. This is what arrives and is shown here. A card at rest sends next to nothing, so then it says nothing.
  let count = 0,
    presented = Infinity,
    since = performance.now();
  const counts = (_, m) => {
    count += Math.max(1, (m?.presentedFrames || 0) - presented); // more than one where this page was too busy to hear of each
    presented = m?.presentedFrames || presented;
    if (!over) video.requestVideoFrameCallback(counts);
  };
  video.requestVideoFrameCallback?.(counts);
  function showRate() {
    const now = performance.now(),
      fps = Math.round((count * 1000) / (now - since));
    if (now - since < 1000) return;
    count = 0;
    since = now;
    if (shown && !document.hidden) line.say({ shown: fps }); // so that no more are drawn there than arrive (client-go/draw/pace.js)
    const text = shown && !dim && fps > 4 && row.clientWidth > 300 ? `${fps} fps here` : '';
    if (rate.textContent !== text) rate.textContent = text;
  }
  const windowOpen = () => {
    if (document.querySelector(WINDOWS)) windows = performance.now();
    return performance.now() - windows < AFTER;
  };
  /** The end, once. The card opens here only after this: the line is shut first, so two of it never save. */
  function end(why = '') {
    if (over) return;
    over = true;
    clearInterval(looks);
    clearTimeout(dim);
    watcher.disconnect();
    night.removeEventListener('change', turned);
    document.removeEventListener('visibilitychange', seen);
    line?.end();
    row.remove();
    if (id) post({ do: 'end', id }).catch(() => {});
    if (!why || !still()) return;
    // Lost while another app is in front, where the page may run on for a while: it waits, and opens there again once somebody looks.
    if (shown && document.hidden) {
      const back = () => still() && home();
      return document.addEventListener('visibilitychange', back, { once: true });
    }
    if (!shown || performance.now() - woke.back > BACK) choice.cameBack(v.id, why); // else it opens there again
    home();
  }
  /** It's out of reach: how long until it comes home, or opens anew where a tablet just woke up. */
  function waits() {
    clearTimeout(dim);
    dim = setTimeout(() => end(`The line to ${to.name} dropped.`), performance.now() - woke.back < BACK ? AGAIN : AWAY);
  }
  const gone = () => !still() || !frame.isConnected;
  function size() {
    const w = frame.clientWidth,
      h = frame.clientHeight,
      by = frame.getBoundingClientRect().width / (w || 1) || 1;
    return { w: Math.max(120, w), h: Math.max(80, h), scale: Math.min(2, Math.max(1, devicePixelRatio * by)) };
  }
  const resize = () => {
    const { w, h } = size(),
      now = `${w} ${h}`;
    if (now !== sized && frame.clientWidth && line?.hand({ do: 'size', w, h })) sized = now;
  };
  const watcher = new ResizeObserver(resize);
  // A frame that's moved on the page starts empty again, so this runs each time.
  frame.addEventListener('load', () => {
    const doc = frame.contentDocument;
    if (!doc) return;
    Object.assign(video, { muted: true, autoplay: true, playsInline: true, disablePictureInPicture: true });
    video.setAttribute('playsinline', '');
    Object.assign(doc.documentElement.style, { height: '100%', touchAction: 'none', overscrollBehavior: 'none' });
    Object.assign(doc.body.style, {
      margin: 0,
      height: '100%',
      overflow: 'hidden',
      userSelect: 'none',
      webkitUserSelect: 'none',
    });
    Object.assign(video.style, {
      display: 'block',
      width: '100%',
      height: '100%',
      objectFit: 'fill',
      touchAction: 'none',
    });
    doc.body.append(video);
    video.play?.().catch(() => {});
    hand = followHand(frame.contentWindow, {
      send: (m) => line?.hand(m),
      may: () => shown && !dim && !windowOpen() && line.age() < OLD,
      saw: (what) => proof.port2.postMessage(what),
    });
  });
  /** To the card there, as to a page here. What can't be written as text stays: a picture is closed. */
  const way = (to) => ({
    onmessage: null,
    postMessage(m) {
      if (over) return;
      if (m?.picture instanceof ImageBitmap) return void m.picture.close();
      if (m?.pictures) return;
      if (typeof m?.in === 'string') {
        const no = choice.why(v.id);
        if (no) return void setTimeout(() => end(no)); // before what came in passes
      }
      line.say({ to, m: 'scheme' in m ? { ...m, scheme: theme() } : m });
    },
    close: () => to === 'wire' && end(),
  });
  function hears(m) {
    if (over || !m || typeof m !== 'object') return;
    if (m.up && !port) {
      port = way('wire');
      v.connect(port);
      seen();
    } else if (m.shows) painted = performance.now();
    else if (m.way === 'data' && m.open && port && !data) {
      data = way('data');
      port.onmessage?.({ data: { data: true }, ports: [data] });
    } else if (m.way === 'wire') port?.onmessage?.({ data: m.m, ports: [] });
    else if (m.way === 'data') data?.onmessage?.({ data: m.m, ports: [] });
  }
  function state(what) {
    if (what === 'open') {
      resize();
      line.say({ begin: { name: name(theme()) } });
    } else if (what === 'connected') {
      clearTimeout(dim);
      dim = 0;
      frame.classList.remove('dim');
      if (shown) tell(`Drawn on ${to.name}`);
    } else if (['disconnected', 'failed', 'closed'].includes(what) && !dim) {
      hand?.drop();
      frame.classList.add('dim');
      tell(`${to.name} is out of reach. Waiting a moment…`);
      waits();
    }
  }
  const looks = setInterval(() => {
    if (gone()) return end();
    ready();
    showRate();
    if (windowOpen()) hand?.drop();
    if (Date.now() % 1000 < 210) resize();
  }, 200);

  async function run() {
    tell(`Opening on ${to.name}…`);
    line = await openLine({ picture: (s) => (video.srcObject = s), hears, state });
    if (gone()) return end();
    if (!line.line) return end('This browser can’t show a card that’s drawn elsewhere.');
    let r = await post({ do: 'open', card: v.id, to: to.id, line: line.line, size: size() }),
      took = false;
    woke.heard = performance.now();
    if (!r.ok) return end(r.error || 'Hetu can’t be reached.');
    id = r.id;
    for (;;) {
      if (over) return post({ do: 'end', id }).catch(() => {});
      if (gone()) return end();
      if (r.state === 'over') return end(r.why || `${to.name} stopped drawing it.`);
      if (r.state === 'asks' && !took) tell(`${to.name} asks you first. Say yes there.`);
      if (r.line && !took) {
        took = true;
        tell(`Opening on ${to.name}…`);
        await line.take(r.line);
        setTimeout(
          () =>
            shown ||
            end(`${to.name} and this screen didn’t find each other. Both have to be on the same home network.`),
          JOIN,
        );
      }
      const n = r.n,
        next = await post({ do: 'stands', id, n }).catch(() => ({ ok: false }));
      if (next.ok) {
        r = next;
        woke.heard = performance.now();
      } else if (next.http >= 400 && next.http < 500) return end(next.error || 'That’s over.');
      else if (performance.now() - woke.heard > SIGN) return end('Hetu can’t be reached.');
      else await rest(1000);
    }
  }
  keyboard.card(frame, watch);
  keyboard.prove(frame, proof.port1);
  proof.port2.onmessage = () => proof.port2.postMessage('here'); // the frame is the desk's own, so it answers
  place(frame);
  v.root.insertBefore(row, frame.parentNode.nextSibling);
  watcher.observe(frame);
  night.addEventListener('change', turned);
  document.addEventListener('visibilitychange', seen);
  run().catch((e) => {
    console.error('drawn elsewhere:', e);
    end('That didn’t work. Try again.');
  });
  return frame;
}

/** The row under a card that came home by itself: why, and the way back there. */
export function cameHome(v, { el, choice }) {
  const why = choice.whyBack(v.id),
    to = choice.chosen(v.id);
  if (!why || !to) return;
  const no = choice.why(v.id);
  v.root.insertBefore(
    el(
      'div',
      { class: 'made-there-row', 'data-asks': '' },
      el('span', { role: 'status' }, why),
      no ? null : el('button', { type: 'button', onclick: () => choice.choose(v.id, to) }, `Draw on ${to.name}`),
    ),
    v.root.firstChild.nextSibling,
  );
}
