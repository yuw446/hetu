/* global CHAIN, SHAPES, SIDES, STEP, WIRES */
/* Plays a chain of Hetu cards in the visitor's own browser. Each card runs its own code, unchanged, in a corner of its own, and the last one's picture is the page. CHAIN, SIDES, STEP and SHAPES are written in by ../site.js. */
(() => {
  const stage = document.getElementById('stage'),
    calm = matchMedia('(prefers-reduced-motion: reduce)'),
    cards = [],
    sides = [];
  let paused = false,
    rest = 0,
    held = [],
    shown = false,
    still = null,
    picture = null, // the last one the last card gave
    spans = [],
    was = 0;
  // Pausing, and resting between pictures on a slow device, work through the clock the cards ask for
  const frame = (fn) =>
    paused ? held.push(fn) : rest ? setTimeout(() => requestAnimationFrame(fn), rest) : requestAnimationFrame(fn);
  // A page from a Website card has the cords its owner plugged in there: [from, out, to, in, type], from '' for what the visitor does. Nothing else happens
  // on a click then. What comes back to a cord it's still on its way along stops there.
  const wires = typeof WIRES === 'undefined' ? null : WIRES,
    going = new Set();
  const pass = (from, out, v) => {
    wires.forEach(([a, b, to, inlet, type], i) => {
      if (a !== from || b !== out || going.has(i)) return;
      going.add(i);
      try {
        const take = (to[0] === 's' ? sides : cards)[to.slice(1)]?.ins[inlet];
        if (type !== 'trigger' && to[0] !== 's')
          came(
            cards[to.slice(1)],
            inlet,
            type === 'text' ? [String(v ?? ''), [{ title: '', text: String(v ?? '') }]] : [v],
          );
        if (type === 'trigger') take?.();
        else if (type === 'text') take?.(String(v ?? ''), [{ title: '', text: String(v ?? '') }]);
        else take?.(v);
      } finally {
        going.delete(i);
      }
    });
  };
  const plugged = (out) => !!wires?.some(([from, x]) => !from && x === out);
  /** What came into a card last, for the one that takes its place when the screen turns. */
  const came = (card, inlet, args) => card?.last.set(inlet, args);
  /** shape: whose values it starts with, '' for those every shape shares. */
  function open(c, i, all, shape = '') {
    const side = all === SIDES; // it only gives a text to one of the chain
    const box = document.createElement('div'),
      root = box.attachShadow({ mode: 'open' }),
      ins = {},
      me = { ins, root, box, shape, on: true, held: [], last: new Map() }; // on: it's the one that plays, and not another shape's
    stage.append(box);
    root.innerHTML = `<style>:host { position: absolute; inset: 0; visibility: ${!side && i === CHAIN.length - 1 ? 'visible' : 'hidden'}; } main, .card-look { position: absolute; inset: 0; } .card-bar, .card-more, .card-off, .card-said, [hidden] { display: none !important; } canvas { position: absolute; } ${c.css} #view { background: none !important; }</style>${c.html}`;
    const doc = {
      getElementById: (id) => root.getElementById(id),
      querySelector: (q) => root.querySelector(q),
      querySelectorAll: (q) => root.querySelectorAll(q),
      createElement: (t) => document.createElement(t),
      createElementNS: (n, t) => document.createElementNS(n, t),
      addEventListener() {},
      get activeElement() {
        return root.activeElement;
      },
      documentElement: box,
      body: box,
    };
    const own = {
      on: (n, fn) => {
        ins[n] = fn;
      },
      send: (n, v) => {
        if (side && ins.play && (wires || n === c.gives)) heard(v);
        if (side && wires) {
          pass(`s${i}`, n, v);
          return;
        }
        if (n !== c.gives || !me.on) return;
        if (side) {
          came(cards[c.to], c.takes, [v, [{ title: '', text: v }]]);
          cards[c.to]?.ins[c.takes]?.(v, [{ title: '', text: v }]);
          return;
        }
        if (cards[i + 1]) {
          came(cards[i + 1], CHAIN[i + 1].takes, [v]);
          cards[i + 1].ins[CHAIN[i + 1].takes]?.(v);
        } else feed(v);
      },
      save() {},
      control() {},
      icon() {},
      name() {},
      ready: Promise.resolve(shape ? { ...c.saved, ...c.shapes[shape] } : c.saved),
    };
    const hetu = new Proxy(own, { get: (o, k) => (k in o ? o[k] : () => {}) }); // what else a card may ask of Hetu does nothing here
    (side ? sides : cards)[i] = me;
    me.tell = () => {
      for (const [n, parts] of Object.entries(c.texts)) ins[n]?.(parts.map((x) => x.text).join('\n\n'), parts);
    };
    me.frame = (fn) => frame((t) => (me.on ? fn(t) : me.held.push(fn)));
    c.run(hetu, doc, me.frame);
  }
  /** Each picture the last card gives. */
  function feed(view) {
    picture = view;
    if (!shown) {
      shown = true;
      document.body.classList.add('plays');
    }
    if (still) {
      const to = still;
      still = null;
      to(view);
    }
    const now = performance.now();
    if (!paused && !calm.matches && !document.hidden) {
      if (was && now - was < 1000) spans.push(now - was);
      was = now;
      if (spans.length === 40) {
        const mean = spans.reduce((a, b) => a + b, 0) / 40;
        spans = [];
        if (mean > 110 && rest < 120) rest += 60;
      }
    }
  }
  const field = (i, id, value) => {
    const f = cards[i].root.getElementById(id);
    if (!f) return;
    if (f.tagName === 'SELECT' && ![...f.options].some((o) => o.value === value)) f.add(new Option('', value));
    f.value = value;
    f.dispatchEvent(new Event('input'));
  };

  // The shape this screen has, when cards have values of their own for some: the closest one, among those that are upright as it is or not (closest in desk/cards/shape-rules.js)
  const shapes = typeof SHAPES === 'undefined' ? [] : SHAPES,
    spare = CHAIN.map(() => new Map()); // the cards that played in another shape, by whose values they have, and wait to be needed again
  const shapeNow = () => {
    const r = innerWidth / innerHeight,
      far = ([, x]) => Math.abs(Math.log(x / r)),
      side = shapes.filter(([, x]) => x < 1 === r < 1);
    return side.length ? side.reduce((a, b) => (far(b) < far(a) ? b : a))[0] : '';
  };
  const ownFor = (c, shape) => (c.shapes?.[shape] ? shape : '');
  /** The screen has another shape now: each card with other values there gives its place to one that has them. Answers whether the first one did. */
  function turn() {
    const shape = shapeNow(),
      went = [];
    CHAIN.forEach((c, i) => {
      const was = cards[i],
        to = ownFor(c, shape);
      if (was.shape === to) return;
      was.on = false;
      was.box.style.display = 'none';
      spare[i].set(was.shape, was);
      const had = spare[i].get(to);
      if (had) {
        had.on = true;
        had.box.style.display = '';
        cards[i] = had;
      } else open(c, i, CHAIN, to);
      went.push([was, cards[i]]);
    });
    for (const [was, now] of went) {
      now.tell();
      for (const [inlet, args] of was.last) {
        now.last.set(inlet, args);
        now.ins[inlet]?.(...args);
      }
      for (const fn of now.held.splice(0)) now.frame(fn);
    }
    return went.some(([, now]) => now === cards[0]);
  }

  // On a tall screen the letters are set again to fill it, a word to a row: a wide strip would be tiny there
  let tall = false,
    picked = ''; // the colors a visitor's click brought
  const fit = () => {
    const t = innerHeight > innerWidth;
    if (paused && shapes.length) return; // it turns when it plays again
    const anew = shapes.length > 0 && turn(),
      own = CHAIN[0].shapes?.[cards[0].shape] ?? {};
    if (anew && picked) field(0, 'colors', picked);
    if (!t && !tall) return;
    if (t !== tall || anew) {
      const w = CHAIN[0].texts.words?.map((x) => x.text).join('\n\n') ?? '';
      cards[0].ins.words?.(t ? w.trim().split(/\s+/).join('\n') : w);
    }
    tall = t;
    field(
      0,
      'format',
      own.format ??
        (t ? String(Math.round((innerWidth / stage.clientHeight) * 100) / 100) : (CHAIN[0].saved?.format ?? '')),
    );
  };

  // A card beside the chain that has `play`, such as a music card, gets a button here, since a browser starts sound only from a press on the page itself.
  // The card says whether it plays: { kind: 'music', on }. Its `change` is told of each press on the picture.
  // One with several kinds of music says which it plays and which there are, { channel: 'tape', channels: ['tape', 'drive'] }, and gets the chosen one in `channel`.
  const sound = document.getElementById('sound'),
    channel = document.getElementById('channel');
  function choices(m) {
    const names = Array.isArray(m.channels) ? m.channels.filter((x) => typeof x === 'string' && x).slice(0, 20) : [];
    if (names.join('\n') !== [...channel.options].map((o) => o.value).join('\n'))
      channel.replaceChildren(...names.map((x) => new Option(x.slice(0, 24), x)));
    channel.value = m.channel;
    channel.hidden = m.on !== true || names.length < 2 || !sides.some((s) => s.ins.channel);
  }
  function heard(v) {
    let m;
    try {
      m = JSON.parse(v);
    } catch {}
    if (m?.kind !== 'music') return;
    sound.setAttribute('aria-pressed', m.on === true);
    choices(m);
  }
  sound.addEventListener('click', () => {
    for (const s of sides) s.ins.play?.();
  });
  channel.addEventListener('change', () => {
    for (const s of sides) s.ins.channel?.(channel.value, [{ title: '', text: channel.value }]);
  });

  // A click sets off the cards beside the chain, such as a Palette, or else goes to the next colors of the first card. Both with a fade from the picture there was
  const turns = () => sides.filter((s) => s.ins.next),
    list = () => [...(cards[0]?.root.getElementById('colors')?.options || [])].map((o) => o.value);
  const acts = () => (wires ? plugged('click') : !!(list().length || turns().length));
  const next = () => {
    if (!wires) for (const s of sides) s.ins.change?.(); // on a Website card's page only what's plugged in happens
    if (!acts()) return;
    const own = list();
    const go = () => {
      if (wires) pass('', 'click');
      else if (turns().length) for (const s of turns()) s.ins.next();
      else {
        picked = own[(own.indexOf(cards[0].root.getElementById('colors').value) + STEP + own.length * 9) % own.length];
        field(0, 'colors', picked);
      }
    };
    if (!shown || calm.matches || paused) {
      go();
      return;
    }
    still = (view) => {
      const c = document.createElement('canvas'),
        r = view.getBoundingClientRect();
      c.width = view.width;
      c.height = view.height;
      c.getContext('2d').drawImage(view, 0, 0);
      c.className = 'was';
      stage.append(c);
      setTimeout(go);
      c.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 600, easing: 'ease-in-out' }).onfinish = () => c.remove();
    };
  };
  const button = document.getElementById('pause');
  button.addEventListener('click', () => {
    paused = !paused;
    button.textContent = paused ? 'Play' : 'Pause';
    if (!paused) {
      was = 0;
      for (const fn of held.splice(0)) frame(fn);
      if (shapes.length) fit();
    }
  });
  button.hidden = calm.matches;
  calm.addEventListener('change', () => location.reload());
  // On the stage and not on the window: an iPad or iPhone makes a click of a tap only on something that listens for one itself, below the body.
  // A drag with the mouse isn't a click. A finger always moves a little, and the browser has told its taps from its swipes already.
  let down = null;
  stage.addEventListener('pointerdown', (e) => {
    down = e.pointerType === 'mouse' ? [e.clientX, e.clientY] : null;
  });
  stage.addEventListener('click', (e) => {
    if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
    next();
  });
  document.getElementById('next').addEventListener('click', next);
  // Where the pointer or a finger is on the picture, as the Website card gives it: at is across, press is down, and beside the picture it's away. Once for each
  // picture drawn, and not while the page is hidden.
  if (plugged('mouse')) {
    stage.style.touchAction = 'pinch-zoom'; // else a browser takes a finger's way for scrolling, and lets go of it
    let on = null,
      last = null,
      seen = null, // where it was on the picture, while it's there
      asked = 0;
    const place = (e) => {
      const own = picture?.getBoundingClientRect(),
        r = own?.width ? own : stage.getBoundingClientRect(),
        w = picture?.width || r.width,
        h = picture?.height || r.height,
        k = Math.min(r.width / w, r.height / h),
        at = (e.clientX - r.left - (r.width - w * k) / 2) / (w * k),
        press = (e.clientY - r.top - (r.height - h * k) / 2) / (h * k);
      return at >= 0 && at <= 1 && press >= 0 && press <= 1 ? { at, press } : null;
    };
    const tell = (gone) => {
      const now = gone ? null : last && place(last),
        kind = !now ? 'up' : seen ? 'move' : 'down';
      if ((now || seen) && (kind === 'up' || !document.hidden)) {
        pass('', 'mouse', { v: 1, bar: 0, id: '0', kind, ...(now || { at: seen.at, press: 0 }), t: Date.now() });
        seen = now;
      }
    };
    const come = (e) => {
      if (on !== null) return;
      on = e.pointerId;
      last = e;
      tell();
    };
    const go = (e) => {
      if (on !== e.pointerId) return;
      tell(true);
      on = last = null;
    };
    stage.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && come(e));
    stage.addEventListener('pointerdown', come);
    stage.addEventListener('pointermove', (e) => {
      if (on !== e.pointerId) return;
      last = e;
      asked ||= requestAnimationFrame(() => {
        asked = 0;
        if (on !== null) tell();
      });
    });
    for (const type of ['pointerleave', 'pointercancel']) stage.addEventListener(type, go);
  }

  try {
    CHAIN.forEach((c, i) => open(c, i, CHAIN, ownFor(c, shapeNow())));
    SIDES.forEach((c, i) => open(c, i, SIDES));
    Promise.resolve().then(() => {
      for (const x of [...cards, ...sides]) x.tell();
      fit();
      addEventListener('resize', fit);
    });
  } catch (e) {
    console.error(e);
  }
  if (sides.some((s) => s.ins.play)) {
    sound.hidden = false;
    document.querySelector('footer')?.append(channel, sound); // in line with the links, if there are any
  }
  if (!acts()) document.getElementById('next').hidden = true;
})();
