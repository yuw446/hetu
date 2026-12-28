// A Look-for card takes video in, finds the objects in it, and sets off a chain when the chosen one appears. Finding
// them happens in this browser (spot-worker.js); only the words, like "cup", go to the server, and only when a chain starts.

/** What it can recognise: the 80 everyday things the model was taught (COCO), most useful around a home first. */
export const THINGS = [
  'person',
  'cat',
  'dog',
  'cup',
  'bottle',
  'book',
  'cell phone',
  'laptop',
  'keyboard',
  'mouse',
  'remote',
  'scissors',
  'potted plant',
  'backpack',
  'handbag',
  'umbrella',
  'bowl',
  'wine glass',
  'fork',
  'knife',
  'spoon',
  'chair',
  'couch',
  'bed',
  'dining table',
  'tv',
  'clock',
  'vase',
  'teddy bear',
  'toothbrush',
  'hair drier',
  'tie',
  'suitcase',
  'banana',
  'apple',
  'orange',
  'sandwich',
  'broccoli',
  'carrot',
  'hot dog',
  'pizza',
  'donut',
  'cake',
  'sink',
  'toilet',
  'refrigerator',
  'microwave',
  'oven',
  'toaster',
  'bird',
  'horse',
  'sheep',
  'cow',
  'elephant',
  'bear',
  'zebra',
  'giraffe',
  'bicycle',
  'car',
  'motorcycle',
  'airplane',
  'bus',
  'train',
  'truck',
  'boat',
  'traffic light',
  'fire hydrant',
  'stop sign',
  'parking meter',
  'bench',
  'frisbee',
  'skis',
  'snowboard',
  'sports ball',
  'kite',
  'baseball bat',
  'baseball glove',
  'skateboard',
  'surfboard',
  'tennis racket',
];

const SURE = 0.5,
  AGAIN = 5000;
/**
 * When something has appeared: more of it than before, in two pictures running, so one bad guess doesn't count and a second
 * dog does. One that goes has to be gone for five seconds before it can appear again, so standing in view sets off one
 * chain and not one for each picture. Answers look(found, now) → whether one appeared just now.
 */
export function watcher(thing) {
  let here = 0,
    before = 0,
    at = 0;
  const seen = []; // seen[n]: when at least n were last in view
  return (found, now) => {
    const count = found.filter((f) => f.name === thing && f.score >= SURE).length;
    while (here > 0 && now - seen[here] >= AGAIN) here--;
    if (now - at >= AGAIN) before = 0; // no pictures in between: the tab was hidden
    at = now;
    const sure = Math.min(count, before);
    before = count;
    for (let n = 1; n <= count; n++) seen[n] = now;
    if (sure <= here) return false;
    here = sure;
    return true;
  };
}

/** What goes out of the card, and to the AI. */
export function described(thing, found, at = new Date()) {
  const count = found.filter((f) => f.name === thing && f.score >= SURE).length;
  const others = [...new Set(found.filter((f) => f.name !== thing && f.score >= SURE).map((f) => f.name))];
  return [
    `**Seen on video: ${thing}${count > 1 ? ` (${count})` : ''}**`,
    [
      `- When: ${at.toLocaleString([], { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`,
      others.length ? `- Also in view: ${others.join(', ')}` : null,
    ]
      .filter(Boolean)
      .join('\n'),
  ].join('\n\n');
}

/**
 * h: { el }. base: where the finder's files are. watchView(p, …): a card that shows the video plugged into it (video.js).
 * pane(id), set(id, change): the pane and its settings. start(id, text): set off the chain plugged into it.
 * busyRow(p): the choice of what to do when the last chain is still going (ai.js). power(button, on): how an on/off button looks.
 */
export function makeSpot(h, { base, watchView, pane, set, start, busyRow, power, tell }) {
  const { el } = h;
  let worker = null,
    state = 'off',
    asking = null; // one finder for every card; asking: the card whose picture it has
  const cards = new Set();
  const say = () => {
    for (const c of cards) c.say();
  };
  function wake() {
    if (state !== 'off') return;
    state = 'loading';
    const broken = (e) => {
      console.error('look-for card:', e);
      state = 'broken';
      asking = null;
      worker?.terminate();
      worker = null;
      say();
    };
    worker = new Worker('/desk/video/spot-worker.js', { type: 'module' });
    worker.addEventListener('error', (e) => broken(e.message || 'the worker didn’t start'));
    worker.addEventListener('message', ({ data }) => {
      if (data.failed) return broken(data.failed);
      if (data.ready) {
        state = 'ready';
        return say();
      }
      const card = asking;
      asking = null;
      card?.found(data.found);
    });
    worker.postMessage({ load: base });
  }

  function view(p) {
    const now = () => pane(p.id) || p,
      thing = () => now().look || THINGS[0];
    const kind = el(
      'select',
      {
        'aria-label': 'What to look for',
        onchange: () => {
          set(p.id, { look: kind.value });
          fresh();
        },
      },
      THINGS.map((t) => el('option', { value: t }, t)),
    );
    const on = h.iconButton('power', 'Turn on', () => {
      set(p.id, { on: now().on ? undefined : true });
      fresh();
    });
    const said = el('span', { class: 'card-said', role: 'status' });
    const busy = busyRow(p);
    let root = null,
      boxes = [],
      sent = 0,
      trouble = '',
      last = '',
      appeared = watcher(thing());
    const fresh = () => {
      appeared = watcher(thing());
      trouble = '';
      last = '';
      card.say();
    };
    const card = {
      say() {
        kind.value = thing();
        power(on, now().on);
        h.turns(p.id, { on: !!now().on, flip: () => on.click() });
        if (root)
          tell(
            root,
            state === 'broken'
              ? 'Finding objects doesn’t work in this browser.'
              : trouble || (state === 'loading' ? 'Getting ready…' : last || (now().on ? 'Looking' : 'Off')),
            state === 'broken' || !!trouble,
            now().on && state === 'ready' && !trouble && !last ? 'It looks while this page is in view' : undefined,
          );
        busy.refresh();
      },
      async found(all) {
        if (!root.isConnected) return;
        boxes = all.filter((f) => f.score >= SURE);
        if (!now().on || !appeared(all, performance.now())) return;
        last = `Seen ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
        card.say();
        trouble = await start(p.id, described(thing(), all));
        card.say();
      },
    };
    root = watchView(p, {
      label: 'Live video, with what was found in it',
      unplugged: 'Plug a webcam, a screen or a file into the inlet on top.',
      bar: [on, kind, busy.more, said, busy.count, busy.root],
      // A new picture is on the canvas: send a small copy to the finder a few times a second, then draw what it found last.
      drawn: (canvas, c) => {
        wake();
        if (state === 'ready' && !asking && performance.now() - sent > 250) {
          sent = performance.now();
          asking = card;
          const k = Math.min(1, 640 / Math.max(canvas.width, canvas.height));
          createImageBitmap(canvas, {
            resizeWidth: Math.max(1, Math.round(canvas.width * k)),
            resizeHeight: Math.max(1, Math.round(canvas.height * k)),
          })
            .then((picture) => worker.postMessage({ picture }, [picture]))
            .catch(() => {
              asking = null;
            });
        }
        const line = Math.max(2, canvas.width / 240),
          size = Math.max(12, canvas.width / 32);
        c.lineWidth = line;
        c.font = `600 ${size}px system-ui, sans-serif`;
        c.textBaseline = 'top';
        for (const b of boxes) {
          const x = b.x * canvas.width,
            y = b.y * canvas.height,
            mine = b.name === thing();
          c.strokeStyle = c.fillStyle = mine ? '#ffd43b' : 'rgba(255, 255, 255, .7)';
          c.strokeRect(x, y, b.w * canvas.width, b.h * canvas.height);
          c.fillRect(x, y, c.measureText(b.name).width + size * 0.6, size * 1.4);
          c.fillStyle = '#000';
          c.fillText(b.name, x + size * 0.3, y + size * 0.2);
        }
      },
      gone: () => {
        boxes = [];
      },
      // Folded or scrolled away, only the pictures the finder gets are drawn.
      unseen: () => !!now().on && state !== 'broken' && !asking && performance.now() - sent > 250,
    });
    for (const c of cards) if (c.id === p.id) cards.delete(c);
    card.id = p.id;
    cards.add(card);
    card.say();
    return root;
  }
  /** Only these panes are still on the open board. */
  const keep = (ids) => {
    for (const c of cards) if (!ids.has(c.id)) cards.delete(c);
    if (!cards.size && worker) {
      worker.terminate();
      worker = null;
      state = 'off';
      asking = null;
    }
  };
  return { view, keep, show: say };
}
