// The tab that holds the card, in the sealed frame it has on the desk. It only hands messages between the card and the line, and never looks at what they say.
// The desk that asked decides about everything (auth/desk/custom/drawn.js).
const line = new BroadcastChannel('line'),
  ports = {};
let frame = null,
  pace = null,
  hello = false;

const say = (m) => line.postMessage(m);
/** Only what can be written as text goes over: a picture is closed, and the card is told that it went, or it would wait for good. */
const pass = (way, port) => {
  ports[way] = port;
  port.onmessage = ({ data, ports: more }) => {
    if (data?.data && more[0]) {
      pass('data', more[0]);
      return say({ way: 'data', open: true });
    }
    if (data?.picture instanceof ImageBitmap) {
      data.picture.close();
      return port.postMessage({ sent: true });
    }
    say({ way, m: data });
  };
};
addEventListener('message', (e) => {
  if (!frame || e.source !== frame.contentWindow || e.data?.hetu !== 'hello' || !e.ports[0]) return;
  // Only the first word from a frame is sure to be Hetu's own script's. A page that loaded itself again is over, as on the desk.
  if (hello) return say({ over: true });
  hello = true;
  pass('wire', e.ports[0]);
  if (e.ports[1]) e.ports[1].onmessage = () => {}; // what it says of presses counts for nothing: the desk goes by what it saw itself
  say({ up: true });
});
const paced = () => pace !== null && frame?.contentWindow?.postMessage({ hetuPace: pace }, '*');
line.onmessage = ({ data }) => {
  if (typeof data.pace === 'number') {
    pace = data.pace;
    paced();
  } else if (data.begin && !frame) {
    frame = document.createElement('iframe');
    frame.name = String(data.begin.name).slice(0, 2_000_000);
    frame.setAttribute('sandbox', 'allow-scripts allow-forms');
    frame.referrerPolicy = 'no-referrer';
    frame.src = 'https://card.invalid/page';
    // Once it has painted, so that the other side doesn't show it empty.
    frame.onload = () => {
      paced();
      requestAnimationFrame(() => requestAnimationFrame(() => say({ shows: true })));
    };
    document.body.append(frame);
  } else if (data.to && ports[data.to]) ports[data.to].postMessage(data.m);
};
say({ ready: true });
