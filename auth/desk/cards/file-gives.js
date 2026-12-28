// What a File card with a picture, a video, a sound or a 3D model gives out along its cords. It's always what the card itself shows and plays: a video goes on
// while it plays there, and rests while it's paused. Nothing plays by a cord alone.
import { loudness } from './numbers.js';
import { speakersFrom } from '../sound/synth-rules.js';
import { stillFrom } from '../video/still.js';

const PATIENCE = 8000, // ms a picture may take to come, right after the board opened, say
  LOOK = 200; // ms between looking whether a card further on plays the sound
const wait = (ms) => new Promise((go) => setTimeout(go, ms));
const isMedia = (node) => node?.tagName === 'VIDEO' || node?.tagName === 'AUDIO';

/** layout(): the open board. on(id): whether a card that plays sound aloud is on. came(): a card shows another file, or none. */
export function fileGives({ layout, on, came }) {
  const shown = new Map(), // card → the img, video or audio it shows
    asleep = new Map(), // card → what opens its file: a 3D model that wasn't in view yet
    wired = new Map(); // card → { node, source, aloud, out, meter, samples }: a sound that goes out by a cord
  let ctx = null,
    looking = 0;

  /** The element a card shows its file with, or null when it has none any more. */
  function show(id, node) {
    if (!node) asleep.delete(id);
    if (shown.get(id) === node || (!node && !shown.has(id))) return;
    if (node) shown.set(id, node);
    else shown.delete(id);
    if (wired.has(id) && wired.get(id).node !== node) unwire(id);
    came();
  }
  /** The newest view of a 3D model, on the canvas that stands for it. The sealed viewer sends it, so what it is gets checked. */
  function turned(id, canvas, view) {
    const { width: w, height: h } = view;
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
    const c = canvas.getContext('2d');
    c.fillStyle = '#fff'; // under what's see-through, as in any picture that goes out
    c.fillRect(0, 0, w, h);
    c.drawImage(view, 0, 0);
    canvas.dataset.views = String(Number(canvas.dataset.views || 0) + 1);
    if (shown.get(id) !== canvas) show(id, canvas);
    else if (layout().cables.some((x) => x.from === id && x.out === 'video')) came();
  }
  const there = (id) => {
    const node = shown.get(id);
    return node?.isConnected ? node : null;
  };

  // ---------- pictures ----------
  /** A card out of view opens its file once its picture is asked for. */
  const whenAsked = (id, open) => asleep.set(id, open);
  function wake(id) {
    asleep.get(id)?.();
    asleep.delete(id);
  }
  const hasPicture = (node) =>
    node.tagName === 'CANVAS'
      ? node.width > 0 && !!node.dataset.views
      : node.tagName === 'IMG'
        ? node.complete && node.naturalWidth > 0
        : node.readyState >= 2 && node.videoWidth > 0;
  /** The images and videos whose cards have a cord for live video, card → element. An image only once it's here. */
  function moving() {
    const cords = new Set(
      layout()
        .cables.filter((c) => c.out === 'video')
        .map((c) => c.from),
    );
    cords.forEach(wake);
    return new Map(
      [...cords]
        .map((id) => [id, there(id)])
        .filter(([, n]) => n?.tagName === 'VIDEO' || (['IMG', 'CANVAS'].includes(n?.tagName) && hasPicture(n))),
    );
  }
  /** The picture a card shows now, as a canvas, or null. One that's still coming is waited for. */
  async function stillOf(id) {
    wake(id);
    for (const end = Date.now() + PATIENCE; Date.now() < end; await wait(100)) {
      const node = there(id);
      if (!node || node.tagName === 'AUDIO') continue;
      if (node.tagName === 'VIDEO' && node.preload !== 'auto') node.preload = 'auto';
      if (hasPicture(node))
        return stillFrom(
          node,
          node.naturalWidth || node.videoWidth || node.width,
          node.naturalHeight || node.videoHeight || node.height,
        );
    }
    return null;
  }

  // ---------- sound ----------
  /** Lead a card's sound through here, so that a cord can carry it. Not before the browser lets a sound start, or the card would go silent. */
  function wire(id) {
    const node = there(id);
    if (!isMedia(node)) return null;
    if (wired.has(id)) return wired.get(id);
    try {
      ctx ||= new AudioContext();
      if (ctx.state !== 'running') {
        ctx.resume().catch(() => {});
        return null;
      }
      node.hetuSound ||= ctx.createMediaElementSource(node); // an element has one for good
      const w = {
        node,
        source: node.hetuSound,
        aloud: ctx.createGain(),
        out: ctx.createMediaStreamDestination(),
        meter: ctx.createAnalyser(),
      };
      w.meter.fftSize = 1024;
      w.samples = new Float32Array(w.meter.fftSize);
      for (const to of [w.aloud, w.out, w.meter]) w.source.connect(to);
      w.aloud.connect(ctx.destination);
      wired.set(id, w);
      looking ||= setInterval(look, LOOK);
      look();
      return w;
    } catch (e) {
      console.error('file card:', e);
      return null;
    }
  }
  function unwire(id) {
    const w = wired.get(id);
    wired.delete(id);
    w.source.disconnect();
    w.aloud.disconnect();
    for (const t of w.out.stream.getTracks()) t.stop();
  }
  /** A card's own sound is off while a card further on plays it, or it would be heard twice. */
  function look() {
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    for (const [id, w] of wired) {
      if (!layout().panes.some((p) => p.id === id)) {
        unwire(id);
        shown.delete(id);
        continue;
      }
      const elsewhere = speakersFrom(layout(), id).some(on);
      w.aloud.gain.setTargetAtTime(elsewhere ? 0 : 1, ctx.currentTime, 0.02);
    }
    if (!wired.size) {
      clearInterval(looking);
      looking = 0;
    }
  }
  /** Whether a card's file is playing, and its sound can go on. */
  const hasSound = (id) => {
    const node = there(id);
    return isMedia(node) && !node.paused && !node.ended && !!wire(id);
  };
  /** A track of it, to stop when done, or null. */
  const soundOf = (id) => wire(id)?.out.stream.getAudioTracks()[0]?.clone() || null;
  /** How loud it is, 0 to 1, or null while it's still. */
  function loud(id) {
    if (!hasSound(id)) return null;
    const { meter, samples } = wired.get(id);
    meter.getFloatTimeDomainData(samples);
    return loudness(samples, 0.5);
  }
  return { show, whenAsked, turned, moving, stillOf, hasSound, soundOf, loud };
}
