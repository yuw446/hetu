// The tab that has the line to the other screen. It asks for pictures of the tab with the card, sends them, and hands on what the two sides say. What a hand
// did goes to the client (hetuHand), which checks it and presses in the card.
import { MOST, makePace } from '/pace.js';
import { describe, fieldsOf, makeWire } from '/wire.js';

const cards = new BroadcastChannel('line'),
  hand = globalThis.hetuHand,
  tell = (m) => hand(JSON.stringify(m)),
  pace = makePace();
let wire = null,
  started = false,
  track = null,
  shown = null, // how many a second the other screen showed, and when it said so
  told = MOST,
  waiting = [];

/** The card draws as many as arrive (pace.js, paced.js). */
const paced = (n) => {
  if (n !== told) cards.postMessage({ pace: (told = n) });
};

/** What draws here, in the browser's own words, and '' where nothing does. */
globalThis.hetuChip = () => {
  const g = document.createElement('canvas').getContext('webgl2', { powerPreference: 'high-performance' }),
    x = g?.getExtension('WEBGL_debug_renderer_info');
  return g ? String(g.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : g.RENDERER)) : '';
};

cards.onmessage = ({ data }) => {
  if (data.over) return tell({ over: true });
  if (data.up || data.shows || data.way) wire?.send(data);
};

/** The picture has the card's own dots, and no more: Chrome makes it up to twice as wide and high when it may, and turning that into video takes four times as long. */
const dots = (w, h) => ({ width: { max: w }, height: { max: h } });
globalThis.hetuSize = async (w, h) => {
  await track?.applyConstraints({ frameRate: { ideal: MOST, max: MOST }, ...dots(w, h) });
  return 'sized';
};

/** f: the fields of the side that asks. w, h: the card's dots. Answers with this side's. */
globalThis.hetuLine = async (f, w, h) => {
  if (started) return null;
  started = true;
  const screen = await navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: { ideal: MOST, max: MOST }, ...dots(w, h), cursor: 'never' },
    audio: false,
  });
  track = screen.getVideoTracks()[0];
  track.contentHint = 'motion';
  const pc = new RTCPeerConnection({ bundlePolicy: 'max-bundle' });
  pc.ondatachannel = ({ channel }) => {
    if (channel.label === 'desk') {
      wire = makeWire(channel, (m) => {
        if (m.begin) cards.postMessage({ begin: { name: m.begin.name } });
        else if (typeof m.seen === 'boolean') paced(pace.seen(m.seen));
        else if (Number.isFinite(m.shown)) shown = { n: m.shown, at: performance.now() };
        else if (m.to === 'wire' || m.to === 'data') cards.postMessage({ to: m.to, m: m.m });
      });
      for (const m of waiting) wire.send(m);
      waiting = [];
    } else if (channel.label === 'hand')
      channel.onmessage = ({ data }) => typeof data === 'string' && data.length < 2000 && hand(data);
  };
  pc.onconnectionstatechange = () => tell({ line: pc.connectionState });
  track.onended = () => tell({ over: true });
  // Chrome only gives the plain baseline to a graphics card's encoder, and the constrained one (42e0) always to the processor. What an encoder makes of either is the
  // same to a screen that asked for the constrained one: none uses the parts that this leaves out.
  const video = { ...f.video, profile: f.video.profile.replace(/^42e0/, '4200') };
  const offer = describe(f, video, true);
  await pc.setRemoteDescription({ type: 'offer', sdp: offer });
  // The browser asks the network once for the name a screen hides its address behind, and Wi-Fi loses such a question easily. So it asks again until they meet.
  const names = offer.match(/^a=candidate:.*\.local .*$/gm) || [];
  let asks = 0;
  const again = setInterval(() => {
    if (++asks > 6 || ['connected', 'closed'].includes(pc.connectionState)) return clearInterval(again);
    for (const n of names) pc.addIceCandidate({ candidate: n.slice(2), sdpMLineIndex: 0 }).catch(() => {});
  }, 2000);
  const { sender } = Object.assign(pc.getTransceivers()[0], { direction: 'sendonly' });
  await sender.replaceTrack(track);
  await pc.setLocalDescription();
  const p = sender.getParameters();
  p.degradationPreference = 'maintain-resolution';
  // How many pictures went, so that the other side knows how old the one it shows is.
  let before = null;
  setInterval(async () => {
    const now = { at: performance.now(), sent: 0, drawn: 0 };
    for (const r of (await sender.getStats()).values())
      if (r.type === 'outbound-rtp') wire?.send({ sent: (now.sent = r.framesSent ?? 0) });
      else if (r.type === 'media-source') now.drawn = r.frames ?? 0;
    before ||= now;
    const s = (now.at - before.at) / 1000;
    if (s < 1) return;
    const fresh = shown && now.at - shown.at < 2500 ? shown.n : null;
    paced(pace.look({ drawn: (now.drawn - before.drawn) / s, sent: (now.sent - before.sent) / s, shown: fresh }));
    before = now;
  }, 250);
  for (const e of p.encodings) Object.assign(e, { maxBitrate: 40e6, maxFramerate: MOST });
  await sender.setParameters(p).catch(() => {});
  if (pc.iceGatheringState !== 'complete')
    await new Promise((done) => {
      const end = setTimeout(done, 2000);
      pc.addEventListener('icegatheringstatechange', () => {
        if (pc.iceGatheringState !== 'complete') return;
        clearTimeout(end);
        done();
      });
    });
  return fieldsOf(pc.localDescription.sdp, false);
};
