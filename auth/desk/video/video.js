// Live video on a board: a Webcam, Screen, or Image or video card gives out video, and a Filter card takes video in, shows it filtered and gives
// it out, so filters chain. A Capture card takes video in, freezes a picture of it and gives that out, for cards that take
// a still and not a stream; it also saves the picture or a recording to this device, only when its buttons are pressed.
// Nothing here is sent anywhere: a picture stays in this browser unless it's plugged into a card that sends it on. A camera only starts when someone presses Start, and stops when its card is closed or the board is left.
import { FILTERS, filterOf } from './filters.js';
import { makeFilterCards } from './filter-card.js';
import { makeGpu } from './gpu.js';
import { fitted, MAX_SIDE, stillFrom } from './still.js';
import { PROBLEMS, SOURCES } from './words.js';
import { get } from '../shared/parts.js';
import { takeDrop } from '../shared/take-drop.js';
import { kindOf } from '../cards/file-ends.js';
import { sameFor } from '../shared/same.js';
import { GLSL as FRAMING, PLAIN, SHAPES, dragged, framingOf, keptFraming, planOf } from './framing.js';

// A custom card (made.js) with a video outlet starts a chain too: its code draws the pictures.
const MADE = { offFar: 'The card plugged in here gives no picture yet.' };
const givesVideo = (p) => p?.app === 'made' && !!p.ports?.out.some((x) => x.type === 'video');
const isFile = (p) => p?.app === 'file' && ['image', 'drawing', 'model', 'video'].includes(p.file); // taken as its card shows it (cards/file-gives.js)
const isSource = (p) => !!p && (Object.hasOwn(SOURCES, p.app) || givesVideo(p) || isFile(p));
/** The webcam, screen, file or custom card at the start of a filter's chain, or null. */
function startOf(id, sourceOf, pane) {
  const seen = new Set();
  for (let at = id; at && !seen.has(at); at = sourceOf(at)) {
    seen.add(at);
    if (isSource(pane(at))) return at;
  }
  return null;
}
/** The custom card whose drawing comes into this one, or null. Looked for from the card before it: one that takes video and gives it out
 *  too starts a chain itself, and would find only itself, so the drawing before it would rest once it's out of sight. */
export function drawnBy(id, sourceOf, pane) {
  const root = startOf(sourceOf(id), sourceOf, pane);
  return root && root !== id && givesVideo(pane(root)) ? root : null;
}
// The sliders of a webcam: from what to what.
const SLIDES = { zoom: [1, 4], light: [-1, 1], contrast: [-1, 1], colour: [-1, 1] };
const wordsOf = (p) => SOURCES[p.app] || MADE;
// Which camera a card uses is kept on this device only: another device has other cameras.
const pickKey = (id) => `hetu-camera:${id}`;
const picked = (id) => {
  try {
    return localStorage.getItem(pickKey(id)) || '';
  } catch {
    return '';
  }
};
const pick = (id, device) => {
  try {
    if (device) localStorage.setItem(pickKey(id), device);
    else localStorage.removeItem(pickKey(id));
  } catch {}
};

// H.264 first, which plays everywhere; then what each browser has.
const RECORDINGS = [
  'video/mp4;codecs=avc1.640028',
  'video/mp4;codecs=avc1.42E028',
  'video/webm;codecs=vp9',
  'video/webm',
  'video/mp4',
];
const SOUND_RECORDINGS = [
  'video/mp4;codecs=avc1.640028,mp4a.40.2',
  'video/mp4;codecs=avc1.42E028,mp4a.40.2',
  'video/mp4;codecs=avc1.640028,opus',
  'video/webm;codecs=vp9,opus',
  'video/webm',
  'video/mp4',
];
const recordingType = (sound) =>
  window.MediaRecorder && HTMLCanvasElement.prototype.captureStream
    ? (sound ? SOUND_RECORDINGS : RECORDINGS).find((t) => MediaRecorder.isTypeSupported(t))
    : null;
/** A file's name from the time it was made: hetu-2026-12-22-17-53-10.png */
const fileName = (end, d = new Date()) =>
  `hetu-${[d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join('-')}.${end}`;

/** As makeVideo, once the Filter card's open code is here. */
export const bringVideo = async (h, desk) => makeVideo(h, desk, await get('basics/card-filter.js'));
/**
 * h: the desk's helpers { el, fill }. pane(id): that pane, if it's on the open board. sourceOf(id): the pane plugged
 * into its video inlet, or null. amountInto(id, port): the number coming into a filter, or into that port, or null. soundInto(id): a sound track
 * for a recording, or null. feeds(id): whether a cord leaves its picture outlet. nudge(id): have a custom card out of sight draw its
 * next picture, which the browser doesn't ask it for there. files(): the File cards, for what they show (cards/file-gives.js).
 */
export function makeVideo(
  h,
  { pane, sourceOf, amountInto, soundInto, feeds, nudge = () => {}, files = () => null },
  filterCode,
) {
  const { el, fill, iconButton, setIcon } = h;
  const cameras = new Map(); // a source's pane id → { id, state: off | starting | on, problem, stream, video, still, url, tex }
  const outputs = new Map(); // filter pane id → what it last drew
  const views = new Set(); // cards showing on the page
  const stills = new Map(); // capture pane id → the picture it froze, a canvas
  let devices = [],
    gpu = null,
    noGpu = false,
    looping = false,
    serial = 0,
    nudged = 0,
    looking = 0;
  // Which cards are scrolled out of the page. A little beyond its edge still counts as in it, so a picture moves before it's seen.
  const near = new WeakMap(),
    sight = new IntersectionObserver(
      (all) => {
        for (const x of all) near.set(x.target, x.isIntersecting);
      },
      { rootMargin: '200px' },
    );
  const forget = (v) => {
    views.delete(v);
    sight.unobserve(v.root);
  };
  // Cameras play into videos of their own, on the page but out of sight (Safari stops one that isn't on it).
  const holder = el('div', { class: 'video-holder', 'aria-hidden': 'true' });
  document.body.append(holder);

  const camera = (id) => {
    if (!cameras.has(id))
      cameras.set(id, {
        id,
        state: 'off',
        problem: '',
        stream: null,
        video: null,
        still: null,
        url: '',
        tex: null,
        n: 0,
        turn: 0,
      });
    return cameras.get(id);
  };
  const player = () => {
    const v = el('video', { playsinline: true, muted: true, autoplay: true });
    v.muted = true;
    return v;
  };

  async function start(id) {
    const app = pane(id)?.app,
      words = SOURCES[app];
    if (app === 'media') return choose(id);
    const cam = camera(id),
      turn = ++cam.turn,
      screen = app === 'screen';
    release(cam);
    if (!navigator.mediaDevices?.[screen ? 'getDisplayMedia' : 'getUserMedia']) {
      cam.problem = screen ? 'This browser can’t share a screen.' : 'This browser can’t use a camera here.';
      return refresh();
    }
    cam.state = 'starting';
    cam.problem = '';
    refresh();
    const device = picked(id),
      size = { width: { ideal: 1280 }, height: { ideal: 720 } };
    let stream;
    try {
      stream = screen
        ? await navigator.mediaDevices.getDisplayMedia({
            audio: false,
            video: { width: { max: MAX_SIDE }, frameRate: { max: 30 } },
          })
        : await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: device ? { ...size, deviceId: { exact: device } } : size,
          });
    } catch (e) {
      if (cam.turn !== turn) return;
      if (e.name === 'OverconstrainedError') pick(id, '');
      cam.state = 'off';
      cam.problem = (!screen && PROBLEMS[e.name]) || words.failed;
      return refresh();
    }
    // Stopped, closed or started again while the browser was asking: this one isn't wanted.
    if (cam.turn !== turn || cameras.get(id) !== cam) {
      for (const t of stream.getTracks()) t.stop();
      return;
    }
    cam.stream = stream;
    cam.state = 'on';
    stream.getVideoTracks()[0].addEventListener('ended', () => {
      if (cam.stream === stream) {
        stop(id);
        cam.problem = words.gone;
        refresh();
      }
    });
    cam.video = player();
    cam.video.srcObject = stream;
    holder.append(cam.video);
    cam.video.play().catch(() => {});
    watch(cam, cam.video);
    devices = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter((d) => d.kind === 'videoinput');
    refresh();
    loop();
  }
  /** Ask for an image or a video file. Whatever the card showed stays until one is chosen. */
  function choose(id) {
    const input = el('input', { type: 'file', accept: 'image/*,video/*' });
    input.addEventListener('change', () => {
      input.remove();
      if (input.files[0]) openFile(id, input.files[0]);
    });
    input.addEventListener('cancel', () => input.remove());
    holder.append(input);
    input.click();
  }
  async function openFile(id, file) {
    const cam = camera(id),
      turn = ++cam.turn;
    release(cam);
    cam.state = 'starting';
    refresh();
    let still = null,
      video = null,
      url = '';
    try {
      if (file.type.startsWith('image/')) {
        const bitmap = await createImageBitmap(file);
        still = stillFrom(bitmap, bitmap.width, bitmap.height);
        bitmap.close();
      } else {
        video = player();
        video.loop = true;
        url = URL.createObjectURL(file);
        await new Promise((done, failed) => {
          video.addEventListener('loadeddata', done, { once: true });
          video.addEventListener('error', failed, { once: true });
          video.src = url;
          holder.append(video);
        });
        if (!video.videoWidth) throw new Error('no picture'); // a sound file, or a video this browser only hears
      }
    } catch {
      video?.remove();
      if (url) URL.revokeObjectURL(url);
      if (cam.turn === turn) {
        cam.state = 'off';
        cam.problem = SOURCES.media.failed;
        refresh();
      }
      return;
    }
    if (cam.turn !== turn || cameras.get(id) !== cam) {
      video?.remove();
      if (url) URL.revokeObjectURL(url);
      return;
    }
    Object.assign(cam, { state: 'on', still, video, url });
    if (video) {
      video.play().catch(() => {});
      watch(cam, video);
    }
    refresh();
    loop();
  }
  /** Note each new picture from a camera, so filters run once for each and not once for each screen refresh. */
  function watch(cam, v) {
    cam.fresh = false;
    if (!v.requestVideoFrameCallback) return;
    const next = () => {
      if (cam.video === v) {
        cam.fresh = true;
        v.requestVideoFrameCallback(next);
      }
    };
    v.requestVideoFrameCallback(next);
  }
  // An image, or a screen where nothing moves, still goes round 30 or 10 times a second: a number may be moving a filter.
  const isFresh = (c) =>
    c.drawn
      ? c.fresh
      : c.still || (c.held && c.tex)
        ? performance.now() - c.at > 30
        : hasNew(c) || (pane(c.id)?.app === 'screen' && c.video.videoWidth > 0 && performance.now() - c.at > 95);
  const hasNew = (c) =>
    c.video.readyState >= 2 &&
    c.video.videoWidth > 0 &&
    (c.video.requestVideoFrameCallback ? c.fresh : c.video.currentTime !== c.shown);
  function release(cam) {
    for (const t of cam.stream?.getTracks() || []) t.stop();
    if (!cam.lent) cam.video?.remove();
    if (cam.url) URL.revokeObjectURL(cam.url);
    if (cam.tex) gpu?.dropTexture(cam.tex);
    if (cam.out) gpu?.drop(cam.out);
    Object.assign(cam, {
      held: null,
      lent: null,
      out: null,
      stream: null,
      video: null,
      still: null,
      drawn: false,
      url: '',
      tex: null,
      n: 0,
      at: 0,
      state: 'off',
      problem: '',
    });
  }
  /** Take what File cards with a cord for video show now. A video there is their own: it's played, paused and taken away on its card. */
  function borrow() {
    const now = files()?.moving() || new Map();
    for (const [id, cam] of cameras) if (cam.lent && now.get(id) !== cam.lent) release(cam);
    for (const [id, node] of now) {
      const cam = camera(id);
      if (cam.lent === node) {
        // A 3D model that was turned is the same canvas with another view on it.
        if (cam.views === node.dataset.views) continue;
        Object.assign(cam, { views: node.dataset.views, fresh: true });
        loop();
        continue;
      }
      release(cam);
      cam.views = node.dataset.views;
      if (node.tagName === 'IMG') cam.still = stillFrom(node, node.naturalWidth, node.naturalHeight);
      else if (node.tagName === 'CANVAS') cam.still = node;
      else {
        node.preload = 'auto';
        cam.video = node;
        watch(cam, node);
      }
      Object.assign(cam, { lent: node, state: 'on', fresh: true, drawn: node.tagName === 'CANVAS' }); // drawn: it changes, unlike an image
      loop();
    }
  }
  /** The next picture from a custom card's code. */
  function picture(id, bitmap) {
    const cam = camera(id),
      { w, h: high } = fitted(bitmap.width, bitmap.height),
      first = !cam.drawn;
    cam.still ||= el('canvas');
    if (cam.still.width !== w || cam.still.height !== high) {
      cam.still.width = w;
      cam.still.height = high;
    }
    const c = cam.still.getContext('2d');
    c.fillStyle = '#000';
    c.fillRect(0, 0, w, high); // under a see-through picture
    c.drawImage(bitmap, 0, 0, w, high);
    bitmap.close();
    cam.drawn = cam.fresh = true;
    cam.state = 'on';
    if (first) refresh();
    loop();
  }
  /** Look at the video plugged into a card without showing it: drawn(canvas) at each new picture, while root is on the page and ready() says
   *  it can take one. seen(lit): it came into sight, or went out of it. refresh(): it started or stopped, or a cord changed. */
  function tap(id, root, drawn, { ready = () => true, seen = null, refresh = () => {} } = {}) {
    const canvas = el('canvas');
    for (const v of views) if (v.id === id && v.tap) forget(v);
    const v = {
      id,
      root,
      canvas,
      tap: true,
      takes: true,
      unseen: ready,
      sight: seen,
      context: canvas.getContext('2d', { alpha: false }),
      moved: () => drawn(canvas),
      refresh,
    };
    views.add(v);
    sight.observe(root);
    follow(v);
    looking ||= setInterval(() => {
      for (const x of views) if (x.tap) see(x);
      if (![...views].some((x) => x.tap)) {
        clearInterval(looking);
        looking = 0;
      }
    }, 250); // with no video on, no frame looks
    refresh();
  }
  function stop(id) {
    const cam = cameras.get(id);
    if (cam) {
      cam.turn++;
      release(cam);
      refresh();
    }
  }

  // ---------- drawing ----------
  const rootOf = (id) => startOf(id, sourceOf, pane);
  function loop() {
    if (!looping) {
      looping = true;
      requestAnimationFrame(frame);
    }
  }
  /** Whether someone can see a card's picture: not when it's collapsed, folded away in a stack, scrolled away, or a shape from far (far.js). */
  const inSight = (v) =>
    v.root.isConnected &&
    !v.root.hidden &&
    near.get(v.root) !== false &&
    !v.root.closest('.collapsed, .tucked, .sheet-off, .stage.far-off .world');
  /** Look again whether it is, and tell the card when that changed. */
  function see(v) {
    const lit = inSight(v);
    if (lit !== v.lit) {
      v.lit = lit;
      v.sight?.(lit);
    }
    return lit;
  }
  /** Whether a filter before a card looks back at its own last picture, and so has to see every one. */
  function remembers(id) {
    const seen = new Set();
    for (let at = sourceOf(id); at && !seen.has(at); at = sourceOf(at)) {
      seen.add(at);
      const p = pane(at);
      if (p?.app === 'filter' && FILTERS[filterOf(p).kind].remembers) return true;
    }
    return false;
  }
  /** Note which custom card's drawing a card gets, if any. */
  function follow(v) {
    v.sketch = v.takes ? drawnBy(v.id, sourceOf, pane) : null;
    v.owed = true;
    if (v.sketch) loop();
  }
  // A picture is drawn only where someone sees it, or where a card works on it unseen (a recording, a custom card, Look for).
  // The filters before it run for it, folded or not; those that nothing asks for rest, and so does a camera's own picture.
  function frame() {
    const live = [...cameras.values()].filter((c) => c.state === 'on');
    if (!live.length && ![...views].some((v) => v.sketch)) {
      looping = false;
      return;
    }
    requestAnimationFrame(frame);
    const fresh = live.filter(isFresh),
      now = performance.now(),
      todo = [],
      asleep = new Set();
    for (const c of fresh) {
      c.at = now;
      c.n = ++serial;
      c.fresh = false;
      if (!c.still) c.shown = c.video.currentTime;
    }
    for (const v of views) {
      const lit = see(v);
      if (!v.canvas || !v.root.isConnected || v.root.matches('.shows-page')) continue; // a Website card with the real page in it (cards/site-page.js)
      if (fresh.length) v.owed = true;
      const works = !!v.unseen || v.feeds;
      if (v.sketch && (lit || v.recording || works)) asleep.add(v.sketch);
      if (!v.owed) continue;
      const draw = v.recording || (lit && !v.tap) || !!v.unseen?.();
      if (draw || (works && fresh.length && remembers(v.id))) todo.push([v, draw]);
    }
    if (asleep.size && now - nudged > 30) {
      nudged = now;
      for (const v of views) if (v.tap && !v.lit && asleep.has(v.id)) nudge(v.id);
    }
    if (!todo.length || !ready()) return;
    try {
      const give = giver();
      for (const [v, draw] of todo) {
        const from = v.takes ? sourceOf(v.id) : v.id,
          asIs = v.tap && from && drawing(from),
          got = asIs || (from && give(from));
        if (draw) v.owed = false;
        if (!draw || !got || (got.n === v.n && from === v.from)) continue;
        // A recording can't change size halfway: it ends with the picture it was of.
        if (v.recording && (got.w !== v.canvas.width || got.h !== v.canvas.height)) v.finish();
        if (asIs) lay(asIs, v.context);
        else gpu.show(got, v.context);
        v.n = got.n;
        v.from = from;
        v.moved?.();
        if (v.takes && !v.drawn) {
          v.drawn = true;
          v.refresh();
        }
      }
    } catch (e) {
      console.error(e);
      if (!gpu?.lost()) {
        noGpu = true;
        refresh();
      }
    }
  }
  /** How a webcam's picture is framed now: as its card says, or by the numbers that come into its sliders. */
  function framed(id) {
    const f = framingOf(pane(id));
    for (const [k, [least, most]] of Object.entries(SLIDES)) {
      const n = amountInto(id, `at-${k}`);
      if (n !== null) f[k] = least + n * (most - least);
    }
    return f;
  }
  /** What a source gives out: its newest picture, put on the graphics card once, when the first card asks for it. */
  function taken(cam) {
    if (cam.state !== 'on' || !cam.n) return null;
    if (!cam.tex || (cam.has !== cam.n && (cam.drawn || !cam.still) && !cam.held)) {
      if (!cam.still && !(cam.video.readyState >= 2 && cam.video.videoWidth > 0)) {
        if (!cam.tex) return null;
      } else {
        cam.tex = gpu.texture(cam.still || cam.video, cam.tex);
        cam.has = cam.n;
      }
    }
    const size = cam.held?.w
        ? cam.held
        : fitted(cam.still?.width || cam.video.videoWidth, cam.still?.height || cam.video.videoHeight),
      framing = pane(cam.id)?.app === 'camera' && framed(cam.id);
    if (cam.held) Object.assign(cam.held, { w: size.w, h: size.h });
    cam.size = { w: size.w, h: size.h };
    if (!framing || !keptFraming(framing)) return { tex: cam.tex, w: size.w, h: size.h, n: cam.n };
    const key = JSON.stringify(framing),
      plan = planOf(framing, size.w, size.h),
      target = (cam.out = gpu.target(plan.w, plan.h, cam.out));
    if (target.n !== cam.n || target.key !== key) {
      gpu.framed(target, cam.tex, FRAMING, plan);
      target.n = cam.n;
      target.key = key;
    }
    return { tex: target.sides[0].tex, w: plan.w, h: plan.h, n: cam.n };
  }
  /** What a custom card drew, for the next one, when nothing on the way changes it: copied as it is, without a trip over the graphics card. */
  function drawing(id) {
    const cam = isSource(pane(id)) && cameras.get(id);
    if (!cam || cam.state !== 'on' || !cam.n || !cam.drawn || !cam.still || cam.held) return null;
    return { still: cam.still, w: cam.still.width, h: cam.still.height, n: cam.n };
  }
  function lay({ still, w, h }, ctx) {
    if (ctx.canvas.width !== w || ctx.canvas.height !== h) {
      ctx.canvas.width = w;
      ctx.canvas.height = h;
    }
    ctx.drawImage(still, 0, 0);
  }
  /** What a pane gives out this frame: give(id) answers { tex, w, h, n } or null. n: which picture of its source it is; each has its own number. */
  function giver() {
    const drawn = new Map(),
      busy = new Set();
    return function give(id) {
      const p = pane(id),
        cam = isSource(p) && cameras.get(id);
      if (cam) return taken(cam);
      if (p?.app !== 'filter' || busy.has(id)) return null;
      if (drawn.has(id)) return drawn.get(id);
      busy.add(id);
      const from = sourceOf(id),
        input = from && give(from);
      let out = null;
      if (input) {
        const target = gpu.target(input.w, input.h, outputs.get(id));
        outputs.set(id, target);
        // Another camera's frame came, not this one's: what's here still holds, and trails shouldn't fade for it.
        if (target.n !== input.n) filters.film(p, input, (glsl, amount) => gpu.pass(target, input.tex, glsl, amount));
        target.n = input.n;
        out = { tex: target.sides[0].tex, w: input.w, h: input.h, n: input.n };
      }
      busy.delete(id);
      drawn.set(id, out);
      return out;
    };
  }
  /** The picture at a card right now, as a new canvas, or null when no video is on. It's drawn here and not read off the
   *  card, so it's right while the card is collapsed or the tab is out of sight, when nothing is drawn. */
  function snap(id) {
    const cam = cameras.get(rootOf(id)),
      from = isSource(pane(id)) ? id : sourceOf(id);
    if (cam?.state !== 'on' || !(cam.still || (cam.video.readyState >= 2 && cam.video.videoWidth > 0)) || !ready())
      return null;
    try {
      cam.n = ++serial;
      const got = giver()(from);
      if (!got) return null;
      const canvas = el('canvas');
      gpu.show(got, canvas.getContext('2d', { alpha: false }));
      return canvas;
    } catch (e) {
      console.error(e);
      return null;
    }
  }
  /** The picture a card gives out: what a Capture card froze, or else what's there now. A canvas, or null; from a File card, a promise of one. */
  const stillOf = (id) => (isFile(pane(id)) ? files()?.stillOf(id) : stills.get(id) || snap(id));
  /** Freeze a new picture on a Capture card. Answers false when there's no video, and what it froze before stays. */
  async function freeze(id) {
    const still = snap(id);
    if (!still) return false;
    stills.set(id, still);
    refresh();
    return true;
  }
  /** The graphics card, made on first use, and made again if the browser took it away. */
  function ready() {
    if (gpu?.lost()) {
      gpu = null;
      outputs.clear();
      for (const c of cameras.values()) c.tex = c.out = null;
    }
    if (!gpu && !noGpu) {
      try {
        gpu = makeGpu();
      } catch (e) {
        console.error(e);
        noGpu = true;
        refresh();
      }
    }
    return !!gpu;
  }

  // ---------- cards ----------
  const startButton = (id, label) =>
    iconButton(SOURCES[pane(id).app].icon, label, () => start(id), { class: 'icon card-start' });
  function sourceView(p) {
    const words = SOURCES[p.app],
      video = player(),
      still = el('canvas', { hidden: true, role: 'img', 'aria-label': 'The image' }),
      note = el('div', { class: 'card-off video-note' }),
      bar = el('div', { class: 'card-bar' });
    const view = {
      id: p.id,
      root: el('div', { class: 'card-root video-card' }, el('div', { class: 'video-screen' }, video, still, note), bar),
    };
    if (p.app === 'media')
      takeDrop(view.root, {
        fits: (type, name) => /^(image\/(?!svg)|video\/)/.test(type) || ['image', 'video'].includes(kindOf(name)),
        most: 1,
        take: ([f]) => openFile(p.id, f),
      });
    video.autoplay = false;
    // The card's own picture rests while nobody sees it. The chain takes its video from another player, which goes on.
    view.sight = (seen) => {
      const { url, video: goes } = camera(p.id);
      if (!video.srcObject && !view.url) return;
      if (!seen) return video.pause();
      if (url && goes) video.currentTime = goes.currentTime;
      video.play().catch(() => {});
    };
    video.addEventListener('playing', () => {
      if (view.lit === false) video.pause();
    }); // Safari can start one again by itself
    view.refresh = () => {
      const cam = camera(p.id),
        on = cam.state === 'on';
      if (video.srcObject !== cam.stream) {
        video.srcObject = cam.stream;
        if (cam.stream) video.play().catch(() => {});
      }
      if (view.url !== cam.url && !cam.stream) {
        view.url = cam.url;
        video.loop = true;
        if (cam.url) {
          video.src = cam.url;
          video.play().catch(() => {});
        } else video.removeAttribute('src');
      }
      if (view.lit === false) video.pause(); // started from its stack's bar, say
      still.hidden = !cam.still;
      video.hidden = !!cam.still;
      if (cam.still && view.still !== cam.still) {
        still.width = cam.still.width;
        still.height = cam.still.height;
        still.getContext('2d').drawImage(cam.still, 0, 0);
      }
      view.still = cam.still;
      note.hidden = on;
      if (!on)
        fill(
          note,
          el('p', { role: 'status' }, cam.state === 'starting' ? words.wait : cam.problem || words.off),
          cam.state === 'off' ? startButton(p.id, words.start) : null,
        );
      fill(
        bar,
        on && p.app === 'media' ? iconButton('folder', 'Choose another file', () => choose(p.id)) : null,
        on
          ? p.app === 'media'
            ? iconButton('eject', 'Take the file out', () => stop(p.id))
            : iconButton('stop', 'Stop', () => stop(p.id))
          : null,
      );
      bar.hidden = !on;
      h.turns(p.id, {
        on,
        busy: cam.state === 'starting',
        problem: cam.problem,
        flip: () => (camera(p.id).state === 'off' ? start(p.id) : stop(p.id)),
      });
    };
    return show(view);
  }
  /** The webcam's picture as it goes on: mirrored, turned, cut and lit (framing.js). save(framing): keep that with the board; null, as the camera gives it. */
  function cameraView(p, { save }) {
    const words = SOURCES.camera,
      canvas = el('canvas', { role: 'img', 'aria-label': 'The webcam’s picture' }),
      plain = player(),
      note = el('div', { class: 'card-off video-note' });
    const mine = () => framingOf(pane(p.id) || p),
      set = (change) => {
        save(keptFraming({ ...mine(), ...change }));
        view.refresh();
      };
    const slide = (key, label, says) => {
      const [least, most] = SLIDES[key],
        input = el('input', { type: 'range', min: String(least), max: String(most), step: '0.01' }),
        out = el('output', {});
      input.addEventListener('input', () => set({ [key]: Number(input.value) }));
      input.addEventListener('dblclick', () => {
        if (!input.disabled) set({ [key]: PLAIN[key] });
      });
      return {
        key,
        root: el('label', { class: 'card-row', 'data-control': `at-${key}` }, el('span', {}, label), input, out),
        show(f) {
          const into = amountInto(p.id, `at-${key}`) !== null;
          if (into || document.activeElement !== input || Number(input.value) !== f[key]) input.value = String(f[key]);
          h.driven().show(input, p.id, `at-${key}`);
          out.textContent = says(f[key]);
        },
      };
    };
    const signed = (n) => {
      const r = Math.round(n * 100);
      return r ? `${r > 0 ? '+' : '−'}${Math.abs(r)}` : '0';
    };
    const slides = [
      slide('zoom', 'Zoom', (n) => `${n.toFixed(1)}×`),
      slide('light', 'Brightness', signed),
      slide('contrast', 'Contrast', signed),
      slide('colour', 'Colour', signed),
    ];
    const shape = el(
      'select',
      { 'aria-label': 'Shape', onchange: () => set({ shape: shape.value }) },
      Object.entries(SHAPES).map(([k, s]) => el('option', { value: k }, s.label)),
    );
    const quarter = iconButton('quarter', 'Turn a quarter', () => set({ turn: (mine().turn + 1) % 4 })),
      back = iconButton('undo', 'Put everything back', () => set(PLAIN));
    const more = el(
      'div',
      { class: 'card-more video-framing', hidden: true },
      el(
        'div',
        { class: 'card-rows' },
        slides.map((s) => s.root),
      ),
      el('label', {}, el('span', {}, 'Shape'), shape),
      quarter,
      back,
    );
    const halt = iconButton('stop', 'Stop the camera', () => stop(p.id), { class: 'icon card-go' });
    const hold = iconButton('freeze', 'Freeze', () => {
      const cam = camera(p.id);
      cam.held = cam.held ? null : {};
      refresh();
      loop();
    });
    const mirror = iconButton('mirror', 'Mirror', () => set({ mirror: !mine().mirror }));
    const tune = iconButton(
      'tune',
      'Zoom, light and shape',
      () => {
        more.hidden = !more.hidden;
        tune.setAttribute('aria-expanded', String(!more.hidden));
        tune.classList.toggle('held', !more.hidden);
      },
      { class: 'icon', 'aria-expanded': 'false' },
    );
    const live = el('span', { class: 'card-said video-live', role: 'status' }),
      choice = el('select', {
        'aria-label': 'Camera',
        onchange: () => {
          pick(p.id, choice.value);
          start(p.id);
        },
      });
    const screen = el('div', { class: 'video-screen' }, canvas, plain, note);
    const view = {
      id: p.id,
      canvas,
      context: canvas.getContext('2d', { alpha: false }),
      root: el(
        'div',
        { class: 'card-root video-card camera-card' },
        screen,
        more,
        el('div', { class: 'card-bar' }, halt, hold, mirror, tune, live, choice),
      ),
    };
    /** Which ways there's more of the picture to see, now. */
    const moves = () => {
      const { size } = camera(p.id);
      return size ? planOf(framed(p.id), size.w, size.h).moves : { x: false, y: false };
    };
    const pan = (dx, dy) => {
      const { size } = camera(p.id);
      if (size) {
        const { x, y } = dragged(framed(p.id), dx, dy, size.w, size.h);
        set({ x, y });
      }
    };
    canvas.addEventListener('pointerdown', (e) => {
      const can = moves();
      if (e.button || !(can.x || can.y)) return;
      e.preventDefault();
      e.stopPropagation();
      canvas.focus({ preventScroll: true });
      canvas.setPointerCapture(e.pointerId);
      canvas.classList.add('moving');
      let { clientX, clientY } = e;
      const move = (m) => {
        // the picture lies in the middle of its box, as large as it fits
        const r = canvas.getBoundingClientRect(),
          k = Math.min(r.width / canvas.width, r.height / canvas.height) || 1;
        pan((m.clientX - clientX) / (canvas.width * k), ((clientY - m.clientY) / (canvas.height * k)) * -1);
        ({ clientX, clientY } = m);
      };
      const end = () => {
        canvas.classList.remove('moving');
        canvas.removeEventListener('pointermove', move);
      };
      canvas.addEventListener('pointermove', move);
      canvas.addEventListener('lostpointercapture', end, { once: true });
    });
    canvas.addEventListener('keydown', (e) => {
      const by = { ArrowLeft: [0.05, 0], ArrowRight: [-0.05, 0], ArrowUp: [0, 0.05], ArrowDown: [0, -0.05] }[e.key],
        can = moves();
      if (by && (can.x || can.y)) {
        e.preventDefault();
        e.stopPropagation();
        pan(...by);
      }
    });
    /** The sliders follow the numbers that come in. */
    view.moved = () => {
      if (!more.hidden) {
        const f = framed(p.id);
        for (const s of slides) s.show(f);
      }
    };
    view.refresh = () => {
      const cam = camera(p.id),
        on = cam.state === 'on',
        f = framed(p.id),
        can = on ? moves() : {};
      // Without WebGL there's still the camera's own picture, as it comes.
      const bare = on && noGpu;
      plain.hidden = !bare;
      canvas.hidden = !on || bare;
      if (plain.srcObject !== (bare ? cam.stream : null)) {
        plain.srcObject = bare ? cam.stream : null;
        if (bare) plain.play().catch(() => {});
      }
      note.hidden = on;
      if (!on)
        fill(
          note,
          el('p', { role: 'status' }, cam.state === 'starting' ? words.wait : cam.problem || words.off),
          cam.state === 'off' ? startButton(p.id, words.start) : null,
        );
      canvas.tabIndex = can.x || can.y ? 0 : -1;
      canvas.classList.toggle('moves', !!(can.x || can.y));
      for (const s of slides) s.show(f);
      shape.value = f.shape;
      back.disabled = !keptFraming({ ...mine(), mirror: false });
      mirror.classList.toggle('held', f.mirror);
      mirror.setAttribute('aria-pressed', String(f.mirror));
      setIcon(
        hold,
        cam.held ? 'play' : 'freeze',
        cam.held ? 'Unfreeze' : 'Freeze',
        cam.held ? 'Unfreeze: go back to the live picture' : 'Freeze the picture. The camera stays on',
      );
      hold.classList.toggle('held', !!cam.held);
      for (const x of [halt, hold]) x.disabled = !on;
      live.textContent = !on ? 'Off' : cam.held ? 'On, frozen' : 'On';
      live.classList.toggle('lit', on);
      const now = cam.stream?.getVideoTracks()[0]?.getSettings().deviceId,
        names = devices.map((d, i) => [d.deviceId, d.label || `Camera ${i + 1}`]),
        key = JSON.stringify(names);
      choice.hidden = !on || names.length < 2;
      if (view.names !== key) {
        view.names = key;
        fill(
          choice,
          names.map(([value, name]) => el('option', { value }, name)),
        );
      }
      if (now) choice.value = now;
      view.root.closest('.pane')?.classList.toggle('camera-on', on);
      h.turns(p.id, {
        on,
        busy: cam.state === 'starting',
        problem: cam.problem,
        flip: () => (camera(p.id).state === 'off' ? start(p.id) : stop(p.id)),
      });
    };
    return show(view);
  }
  /** save(filter): keep the card's filter with the board. */
  /** The Filter cards (filter-card.js). */
  const filters = makeFilterCards(h, { pane, amountInto, code: filterCode, show, arriving });
  /** Show the video coming into a card, or say why there's none. Answers whether there is. */
  function arriving(id, canvas, note, unplugged) {
    const root = rootOf(id),
      cam = root && camera(root),
      on = cam?.state === 'on' && !noGpu;
    note.hidden = on;
    canvas.hidden = !on;
    if (on) return true;
    // The same words stay as they are: this runs whenever anything flows, and new parts make the browser look up styles again.
    const phone = document.body.classList.contains('phone');
    if (sameFor(note, [root, noGpu, cam?.state, cam?.problem, !!sourceOf(id), phone])) return false;
    if (noGpu) fill(note, el('p', {}, 'This needs WebGL, which this browser doesn’t have on.'));
    else if (!root)
      fill(
        note,
        el(
          'p',
          {},
          sourceOf(id)
            ? 'The card plugged in here has no video coming in yet.'
            : document.body.classList.contains('phone')
              ? 'Nothing is plugged in. Use ⋯ above, then “Take video from”.'
              : unplugged,
        ),
      );
    else
      fill(
        note,
        el(
          'p',
          { role: 'status' },
          cam.state === 'starting' ? wordsOf(pane(root)).wait : cam.problem || wordsOf(pane(root)).offFar,
        ),
        cam.state === 'off' && Object.hasOwn(SOURCES, pane(root).app)
          ? startButton(root, SOURCES[pane(root).app].startFar)
          : null,
      );
    return false;
  }
  /** Photo and Record, for whatever video is plugged in, at the camera's own size. */
  function captureView(p) {
    const canvas = el('canvas', { role: 'img', 'aria-label': 'Live video to capture' }),
      frozen = el('canvas', { class: 'frozen', role: 'img', 'aria-label': 'The frozen picture', hidden: true }),
      note = el('div', { class: 'card-off video-note' });
    const said = el('span', { class: 'card-said', role: 'status' });
    const hold = iconButton('freeze', 'Freeze', async () => {
      if (stills.delete(p.id)) return view.refresh();
      if (!(await freeze(p.id))) said.textContent = 'There’s no picture yet.';
    });
    const photo = iconButton('download', 'Download the picture', () => {
      const failed = () => {
          said.textContent = 'The download didn’t work. Try again.';
        },
        still = stillOf(p.id);
      if (still) still.toBlob((blob) => (blob ? save(blob, fileName('png')) : failed()), 'image/png');
      else failed();
    });
    const record = iconButton('record', 'Record', () => (view.recording ? view.finish() : begin()));
    const bar = el('div', { class: 'card-bar' }, hold, photo, record, said);
    // While its picture goes on to another card, trails before it keep running, collapsed or not: they need every picture. The card
    // it goes to has it drawn when it asks (snap), so nothing has to be drawn here for that.
    const view = {
      id: p.id,
      canvas,
      takes: true,
      recording: null,
      shown: null,
      get feeds() {
        return feeds(p.id);
      },
      context: canvas.getContext('2d', { alpha: false }),
      root: el(
        'div',
        { class: 'card-root video-card' },
        el('div', { class: 'video-screen' }, canvas, note, frozen),
        bar,
      ),
    };
    /** Hand a file to the browser to download. */
    function save(blob, name) {
      const url = URL.createObjectURL(blob),
        a = el('a', { href: url, download: name, hidden: true });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      said.textContent = name.endsWith('png') ? 'Picture saved' : 'Recording saved';
      said.title = name;
    }
    function begin() {
      const sound = soundInto(p.id),
        type = recordingType(!!sound),
        parts = [];
      let ran = 0,
        since = Date.now(); // milliseconds recorded before the last pause, and when it last went on
      let recorder;
      try {
        const picture = canvas.captureStream();
        if (sound) picture.addTrack(sound);
        recorder = new MediaRecorder(picture, { mimeType: type, videoBitsPerSecond: 8_000_000 });
        recorder.start(1000);
      } catch (e) {
        console.error(e);
        sound?.stop();
        said.textContent = 'This browser couldn’t record.';
        return;
      }
      const time = () => {
        const s = Math.floor((ran + (recorder.state === 'paused' ? 0 : Date.now() - since)) / 1000);
        said.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      };
      const name = fileName(type.startsWith('video/mp4') ? 'mp4' : 'webm'),
        clock = setInterval(time, 1000);
      recorder.addEventListener('dataavailable', (e) => {
        if (e.data.size) parts.push(e.data);
      });
      // However it ends, by the button, by its card closing or by a fault, what was recorded so far is saved.
      recorder.addEventListener('stop', () => {
        ended();
        for (const t of recorder.stream.getTracks()) t.stop();
        if (parts.length) save(new Blob(parts, { type: type.split(';')[0] }), name);
        else said.textContent = 'Nothing was recorded.';
      });
      // The browser stops drawing a tab that's out of sight, so the recording waits until it's back.
      const seen = () => {
        if (document.hidden && recorder.state === 'recording') {
          recorder.pause();
          ran += Date.now() - since;
        } else if (!document.hidden && recorder.state === 'paused') {
          recorder.resume();
          since = Date.now();
        }
      };
      document.addEventListener('visibilitychange', seen);
      function ended() {
        if (view.recording === recorder) {
          view.recording = null;
          clearInterval(clock);
          document.removeEventListener('visibilitychange', seen);
          marks();
        }
      }
      view.finish = () => {
        ended();
        if (recorder.state !== 'inactive') recorder.stop();
      };
      view.recording = recorder;
      time();
      marks();
    }
    /** The buttons, and the red dot on the card's bar, which shows while it's collapsed too. */
    function marks() {
      const can = !!recordingType();
      setIcon(
        record,
        view.recording ? 'stop' : 'record',
        view.recording ? 'Stop and save the recording' : 'Record',
        view.recording || can ? undefined : 'This browser can’t record video',
      );
      record.classList.toggle('on', !!view.recording);
      view.root.closest('.pane')?.classList.toggle('recording', !!view.recording);
    }
    view.refresh = () => {
      const on = arriving(p.id, canvas, note, 'Plug a webcam or a filter into the first inlet on top.');
      if (!on && view.recording) view.finish();
      // Not before this video's first picture is here: until then the canvas is blank, or holds an old one.
      if (!on) view.drawn = false;
      const still = stills.get(p.id) || null;
      if (still !== view.shown) {
        view.shown = still;
        frozen.hidden = !still;
        if (still) {
          frozen.width = still.width;
          frozen.height = still.height;
          frozen.getContext('2d').drawImage(still, 0, 0);
        }
        if (!view.recording) said.textContent = '';
      }
      setIcon(
        hold,
        still ? 'play' : 'freeze',
        still ? 'Unfreeze' : 'Freeze',
        still ? 'Unfreeze: go back to the live picture' : 'Freeze this picture, for the cards plugged in below',
      );
      hold.classList.toggle('held', !!still);
      hold.disabled = !still && !view.drawn;
      photo.disabled = !still && !view.drawn;
      record.disabled = !view.drawn || !recordingType();
      marks();
    };
    return show(view);
  }
  /** A card that looks at the video plugged into it, collapsed or not. drawn(canvas, context): a new picture is on it.
   *  gone(): there's no video any more. bar: what goes under the picture. unseen(): whether it wants the next picture while nobody sees the card. */
  function watchView(p, { label, unplugged, bar, drawn, gone, unseen = () => true }) {
    const canvas = el('canvas', { role: 'img', 'aria-label': label }),
      note = el('div', { class: 'card-off video-note' });
    const view = {
      id: p.id,
      canvas,
      takes: true,
      unseen,
      context: canvas.getContext('2d', { alpha: false }),
      root: el(
        'div',
        { class: 'card-root video-card' },
        el('div', { class: 'video-screen' }, canvas, note),
        el('div', { class: 'card-bar' }, bar),
      ),
    };
    view.moved = () => drawn(canvas, view.context);
    view.refresh = () => {
      if (!arriving(p.id, canvas, note, unplugged)) gone();
    };
    return show(view);
  }
  function show(view) {
    for (const v of views) if (v.root === view.root) forget(v); // an open card's goes on being used
    views.add(view);
    sight.observe(view.root);
    view.refresh();
    follow(view);
    return view.root;
  }
  /** Bring every card up to date: a camera started or stopped, or a cord changed. */
  function refresh() {
    borrow();
    for (const v of views) {
      if (v.root.isConnected) v.seen = true;
      else if (v.seen) {
        if (v.recording) v.finish();
        forget(v);
        continue;
      }
      if (pane(v.id)) {
        v.refresh();
        follow(v);
      } // not a card of the board just left, which is still on the page
    }
  }
  /** Only these panes are still on the open board: let the others go, their cameras too. */
  function keep(ids) {
    for (const [id, cam] of cameras)
      if (!ids.has(id)) {
        cam.turn++;
        release(cam);
        cameras.delete(id);
      }
    // A closed card's view goes with it: there's no pane left to draw.
    for (const v of views)
      if (!ids.has(v.id)) {
        if (v.recording) v.finish();
        forget(v);
      }
    filters.keep(ids);
    for (const id of stills.keys()) if (!ids.has(id)) stills.delete(id);
    for (const [id, target] of outputs)
      if (!ids.has(id)) {
        gpu?.drop(target);
        outputs.delete(id);
      }
    refresh();
  }
  // Leaving the page would lose a recording that isn't a file yet: the browser asks first.
  window.addEventListener('beforeunload', (e) => {
    if ([...views].some((v) => v.recording)) e.preventDefault();
  });
  /** End and save every recording: the cards are about to be drawn anew. */
  const finish = () => {
    for (const v of views) if (v.recording) v.finish();
  };
  return {
    sourceView,
    cameraView,
    filterView: filters.view,
    captureView,
    watchView,
    arriving,
    picture,
    tap,
    stillOf,
    freeze,
    finish,
    refresh,
    keep,
  };
}
