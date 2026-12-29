// The start of every custom card's page (src/custom/made.js puts it in, ahead of the card's own code). It gives that code window.hetu, its only way to the board:
// what is plugged in and what the card gives out go through it. The desk checks everything that arrives from here (made.js), so nothing in this file has to be trusted.
(() => {
  const LINES = 0; // how many lines of the page come before the card's code: src/custom/made.js puts the number in
  const { drawChart, makeSlider, wearChart, drawNotes, wearNotes } = {}; // kit.js, for the same cards
  const CHARTS = null; // shapes.js, for the same cards: charts people wrote themselves
  const SCHEME = null; // scheme.js: light or dark, as they chose for Hetu
  const DRIVEN = null; // driven.js: how a control shows that a cord moves it
  const SEEN = null; // seen.js, waits.js, changes.js and sdk.js: whether anyone can see the card, how many of its runs wait, what it saved changing elsewhere, and which calls stay
  const MARKS = null; // marks.js, for the same cards
  const SHEET = null; // sheet.js: a card that lies see-through over another
  const LIVE = null; // live-play.js: what friends see of the card while its owner uses it. visit.js comes along: a press on a Website card with its picture
  const DROPPED = null; // dropped.js: files held over the card
  const CLAMP = null; // clamp.js: on a board whose controls are locked, no press reaches the card
  const DATA_PART = null; // src/custom/made-data.js, as text, for a card with a data part: what runs it in a worker
  const SAVED = null; // src/custom/saved-part.js, for a card that states what it saves
  const SPACE = null; // view3d.js, for the cards that are in 3D
  const TINT = null; // shared/tint.js, for the cards that colour code in a field
  const EFFECTS = null; // video/gpu.js, for the cards that put effects on live video
  const MORE_ICONS = null; // and those it names of the rest (more-icons.js)
  const ICONS = null; // the desk's icons (icons.js), for a card written for Hetu: put in there too
  const frameSays = SCHEME.readName(window.name),
    setScheme = SCHEME.followScheme(window, frameSays.scheme);
  // Any page can post a message to any other in the same tab, whatever its origin, so one card could hand another what it was given, past the cords. So
  // this page hears only the desk and itself. document.open() takes every listener away, and so does a late document.write(), which opens first: the empty
  // one here brings that about before anything of the card's own is written.
  const desk = parent,
    onlyDesk = (e) => {
      if (e.isTrusted && e.source !== desk && e.source !== window) e.stopImmediatePropagation();
    },
    listen = window.addEventListener.bind(window),
    guard = () => {
      for (const type of ['message', 'messageerror']) listen(type, onlyDesk, true);
    };
  guard();
  for (const k of ['open', 'write', 'writeln']) {
    const does = Document.prototype[k],
      write = Document.prototype.write;
    Object.defineProperty(Document.prototype, k, {
      configurable: false,
      writable: false,
      value: function (...args) {
        if (k !== 'open') {
          write.call(this, '');
          guard();
        }
        const r = does.apply(this, args);
        guard();
        return r;
      },
    });
  }
  // The page may reach no address (its Content-Security-Policy), but that rule doesn't cover calls between browsers.
  // Nor may its code start workers: a card has this one thread, which the desk sees hang, and its data part, which is watched below. The data part's worker
  // starts here. Then the page's policy closes for good, before the card's code runs and for any frame it makes. Firefox asks the policy only once a worker
  // is starting, too late for that, so there the worker lives in a frame of its own with only these lines in it, which keeps the policy it began with.
  let dataHome = null;
  if (DATA_PART) {
    const start = (boot) => {
      const w = new Worker(URL.createObjectURL(new Blob([boot], { type: 'text/javascript' })));
      w.onerror = (e) => {
        e.preventDefault();
        w.failed?.(e.message);
      };
      return w;
    };
    const inFrame = (boot, start) => {
      const begin = ({ source, data, ports: [says, ...ports] }) => {
        if (source !== parent) return;
        removeEventListener('message', begin);
        const failed = (why) => says.postMessage({ failed: why });
        try {
          const w = start(boot);
          w.failed = failed;
          w.postMessage(data, ports);
        } catch (e) {
          failed(e.message);
        }
      };
      addEventListener('message', begin);
    };
    const shut = document.createElement('meta');
    shut.httpEquiv = 'Content-Security-Policy';
    shut.content = "worker-src 'none'";
    if ('mozInnerScreenX' in window) {
      const home = document.createElement('iframe'),
        tag = 'script';
      home.setAttribute('sandbox', 'allow-scripts');
      home.hidden = true;
      home.srcdoc = `<${tag}>(${inFrame})(${JSON.stringify(DATA_PART).replace(/</g, '\\u003c')}, ${start})</${tag}>`;
      const loaded = new Promise((done) => {
        home.onload = done;
      });
      document.head.append(home);
      const page = home.contentWindow;
      dataHome = {
        end: home.remove.bind(home),
        begin: (m, ports, says) => loaded.then(() => page.postMessage(m, '*', [says, ...ports])),
      };
    } else {
      try {
        const w = start(DATA_PART);
        dataHome = {
          end: () => w.terminate(),
          begin: (m, ports, says) => {
            w.failed = (why) => says.postMessage({ failed: why });
            w.postMessage(m, ports);
          },
        };
      } catch (e) {
        dataHome = { end() {}, begin: (m, ports, says) => says.postMessage({ failed: e.message }) };
      }
    }
    document.head.append(shut);
  }
  for (const k of [
    'RTCPeerConnection',
    'webkitRTCPeerConnection',
    'RTCIceGatherer',
    'WebTransport',
    'Worker',
    'SharedWorker',
  ]) {
    try {
      Object.defineProperty(window, k, { value: undefined, configurable: false });
    } catch {}
  }

  // A card nobody sees draws nothing. Not every browser stops its frames, so the desk says when (rest, made.js), and asks for each picture a card after it needs (nudge).
  const frames = new Map(),
    askFrame = window.requestAnimationFrame.bind(window),
    dropFrame = window.cancelAnimationFrame.bind(window);
  // One that gives out data only while it draws would go quiet there. The desk hears of it (framed), and has it draw on while a cord takes that data (keepsUp).
  let framed = 0,
    frameId = 0,
    resting = false,
    owed = false,
    gauge = null,
    drawing = false,
    mixed = false,
    aside = -1e9;
  const gave = (name) => {
    if (!drawing) aside = performance.now();
    else if (!mixed) {
      mixed = true;
      wire.postMessage({ framed: String(name) });
    }
  };
  const keepsUp = () => resting && performance.now() - aside > 500 && nudged();
  // Told to rest before it ever drew, it couldn't tell. So the desk asks for its first picture when a cord takes its data (first).
  const firstFrame = () => {
    owed = !framed;
    if (owed && resting && frames.size) nudged(true);
  };
  const runFrame = (id, t) => {
    const f = frames.get(id);
    if (!f) return;
    frames.delete(id);
    const from = (framed = performance.now());
    drawing = true;
    try {
      f.fn.call(window, t);
    } finally {
      drawing = false;
      if (gauge) {
        const took = performance.now() - from;
        if (t !== gauge.at) {
          gauge.at = t;
          gauge.frames++;
          gauge.now = 0;
        }
        gauge.ms += took;
        gauge.now += took;
        gauge.longest = Math.max(gauge.longest, gauge.now);
      }
    }
  };
  const queueFrame = (id) => {
    frames.get(id).real = askFrame((t) => runFrame(id, t));
  };
  window.requestAnimationFrame = (fn) => {
    const id = ++frameId;
    frames.set(id, { fn, real: 0 });
    if (!resting) queueFrame(id);
    else if (owed) Promise.resolve().then(firstFrame);
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    dropFrame(frames.get(id)?.real || 0);
    frames.delete(id);
  };
  function rest(on) {
    if (on === resting) return;
    resting = on;
    late = beaten = false;
    for (const [id, f] of frames)
      if (on) {
        dropFrame(f.real);
        f.real = 0;
      } else queueFrame(id);
  }
  // Its data keeps its pace out of sight. Safari holds back the timers of a page nobody sees: a card whose timers come late says so (slow), and gets a beat (made.js).
  const timers = new Map(),
    LATE = 200,
    SHORT = 500;
  let late = false,
    beaten = false;
  const timed =
    (set, again) =>
    (fn, ms, ...args) => {
      if (typeof fn !== 'function') return set(fn, ms, ...args);
      const every = Math.max(0, Number(ms) || 0),
        t = { fn, args, again, every, due: performance.now() + every };
      const id = set(() => {
        const now = performance.now();
        if (resting && !late && every < SHORT && now - t.due > LATE) {
          late = true;
          wire.postMessage({ slow: true });
        }
        if (again && beaten && now < t.due) return; // the beat ran it already
        runTimer(id, t, now);
      }, ms);
      timers.set(id, t);
      return id;
    };
  const runTimer = (id, t, now) => {
    if (t.again) t.due = now + t.every;
    else timers.delete(id);
    try {
      t.fn.apply(window, t.args);
    } finally {
      if (gauge) gauge.between += performance.now() - now;
    }
  };
  const stopTimeout = window.clearTimeout.bind(window); // it stops either kind
  for (const [k, again] of [
    ['setTimeout', false],
    ['setInterval', true],
  ])
    window[k] = timed(window[k].bind(window), again);
  window.clearTimeout = window.clearInterval = (id) => {
    timers.delete(Number(id));
    stopTimeout(id);
  };
  function beat() {
    if (!resting) return;
    beaten = true;
    const now = performance.now();
    for (const [id, t] of [...timers]) {
      if (now < t.due - 4 || timers.get(id) !== t) continue; // a beat a little early will do
      if (!t.again) stopTimeout(id);
      try {
        runTimer(id, t, now);
      } catch (e) {
        say(e);
      }
    }
  }
  /** While the desk's developer tools or the board's readout (boardload.js) look at this card: how long its frames took, and its timers between them,
   *  once a second, with the size of its canvases and, where the browser tells, what the scripts of all cards hold. */
  function gauged(on) {
    clearInterval(gauge?.timer);
    gauge = null;
    if (!on) return;
    const begin = () => ({ from: performance.now(), at: -1, frames: 0, ms: 0, now: 0, longest: 0, between: 0 }),
      timer = setInterval(() => {
        const { from, frames: n, ms, longest, between } = gauge,
          canvases = [...document.querySelectorAll('canvas')].reduce((sum, c) => sum + c.width * c.height * 4, 0);
        wire.postMessage({
          gauged: {
            per: performance.now() - from,
            frames: n,
            ms,
            longest,
            between,
            canvases,
            heap: performance.memory?.usedJSHeapSize || null,
          },
        });
        gauge = { ...begin(), timer };
      }, 1000);
    gauge = { ...begin(), timer };
  }
  function nudged(anyway) {
    const now = performance.now();
    if (now - framed < 25 && !anyway) return;
    framed = now;
    for (const id of [...frames.keys()]) {
      dropFrame(frames.get(id)?.real || 0);
      try {
        runFrame(id, now);
      } catch (e) {
        say(e);
      }
    }
  }

  const { port1: wire, port2: far } = new MessageChannel(),
    sight = SEEN.makeSeen((e) => say(e)),
    waits = SEEN.makeWaits((e) => say(e)),
    changes = SEEN.makeChanges(
      (e) => say(e),
      (m) => converts || wire.postMessage(m), // data of an older form is converted as the card starts
    );
  // The desk lets a card have the keyboard after a real press or Tab in it (keyboard in safe.js). That goes on a port of its own, which the card's code can't get at.
  const farProof = (() => {
    const { port1: proof, port2: farProof } = new MessageChannel(),
      prove = proof.postMessage.bind(proof),
      run = Reflect.apply, // kept from before the card's code runs, like all that's used here
      on = addEventListener.bind(window),
      keyOf = Object.getOwnPropertyDescriptor(KeyboardEvent.prototype, 'key').get;
    let pressed = -Infinity; // when it was last pressed
    proof.onmessage = () => prove('here'); // it answers, so it doesn't hang
    const clock = performance.now.bind(performance),
      focused = document.hasFocus.bind(document);
    addEventListener(
      'pointerdown',
      (e) => {
        if (e.isTrusted) {
          pressed = clock();
          prove('press');
        }
      },
      true,
    );
    addEventListener(
      'keydown',
      (e) => {
        if (!e.isTrusted) return;
        const key = run(keyOf, e, []).toLowerCase(),
          typing = e.target?.nodeType === 1 && run(near, e.target, [TYPES]);
        if (key === 'tab') prove('tab');
        if (typing || e.repeat) return;
        // Undo and Redo for this card are the desk's, unless the card's own code takes the keys: so that's looked at last.
        const again = (key === 'z' && e.shiftKey) || (key === 'y' && e.ctrlKey && !e.metaKey);
        if (!(e.metaKey || e.ctrlKey) || e.altKey || !(key === 'z' || again)) return prove('key');
        on(
          'keydown',
          (x) => {
            if (x !== e || x.defaultPrevented) return;
            x.preventDefault();
            prove(again ? 'redo' : 'undo');
          },
          { once: true },
        );
      },
      true,
    );
    for (const type of ['pointerup', 'pointercancel'])
      addEventListener(
        type,
        (e) => {
          if (e.isTrusted) prove('up');
        },
        true,
      );
    // A press on an empty part of the strip at the card's foot chooses the card, as one on its title bar does. foot.js has the same rules for Hetu's own cards.
    const FOOT = '.card-root .card-bar',
      BUSY =
        'button, a, input, select, textarea, label, summary, canvas, [role="button"], [role="slider"], [role="switch"], [role="checkbox"], [role="tab"], [role="link"], [tabindex], [contenteditable], .card-more, .card-tip';
    const TYPES =
      'input:not([type="range"], [type="checkbox"], [type="radio"], [type="color"], [type="button"]), textarea, [contenteditable]:not([contenteditable="false"])';
    const near = Element.prototype.closest,
      looks = window.getComputedStyle.bind(window);
    const onFoot = (t) => {
      const bar = t?.nodeType === 1 && run(near, t, [FOOT]),
        busy = bar && run(near, t, [BUSY]);
      return !!bar && !(busy && bar.contains(busy)) && looks(t).cursor !== 'pointer';
    };
    let down = null;
    addEventListener(
      'pointerdown',
      (e) => {
        if (e.isTrusted)
          down =
            e.button === 0 && e.isPrimary && onFoot(e.target)
              ? {
                  id: e.pointerId,
                  x: e.clientX,
                  y: e.clientY,
                  at: clock(),
                  typing: !!document.activeElement?.closest?.(TYPES),
                }
              : null;
      },
      true,
    );
    addEventListener(
      'pointercancel',
      () => {
        down = null;
      },
      true,
    );
    addEventListener(
      'pointerup',
      (e) => {
        const d = down;
        if (!e.isTrusted || !d || e.pointerId !== d.id) return;
        down = null;
        if (clock() - d.at < 400 && Math.hypot(e.clientX - d.x, e.clientY - d.y) < (e.pointerType === 'mouse' ? 3 : 10))
          prove({ foot: { shiftKey: e.shiftKey, metaKey: e.metaKey, ctrlKey: e.ctrlKey, typing: d.typing } });
      },
      true,
    );
    addEventListener(
      'focusin',
      (e) => {
        if (e.isTrusted) prove('in');
      },
      true,
    ); // so that Tab stayed in here
    addEventListener('blur', (e) => {
      if (e.isTrusted) {
        pressed = -Infinity;
        prove('left');
      }
    });
    // So a card that focuses a field as it starts, or as it draws itself again, does nothing while someone works elsewhere.
    for (const of of [HTMLElement.prototype, SVGElement.prototype, window]) {
      const real = of.focus;
      of.focus = function focus(...a) {
        if (focused() || clock() - pressed < 1000) return run(real, this, a);
      };
    }
    return farProof;
  })();
  const converts =
    SAVED &&
    (0, eval)(SAVED.code)({
      says: SAVED.says,
      say: (e) => say(e),
      problem: (text) => problem(text),
      save(now) {
        kept.value = now;
        keep();
      },
    });
  const takers = new Map(),
    nones = new Map(),
    latest = new Map(),
    asked = new Map(); // nones: inlet → who also hears that no number comes any more
  let asks = 0,
    begin,
    sending = false;
  const ready = new Promise((done) => {
    begin = done;
  });
  const problem = (text) => wire.postMessage({ problem: String(text).slice(0, 500) });
  // While a page loads, Firefox can hand it a pointer event meant for the page before it, and refuses every look at it: no fault of the card's code.
  const STRAY = /^Permission denied to access property "?[\w.]+"?$/;
  const say = (e, line = 0) => {
    // line: of the page, for a script that couldn't be read at all, whose error says no place
    if (STRAY.test(e?.message)) return;
    // A React file runs under a name of its own, with its own line numbers (libs/run.js); anything else is lines of this page.
    const lines = e?.stack?.split('\n') || [],
      own = lines.find((l) => /card\.tsx:\d+/.test(l)),
      spot = (own || lines.find((l) => /:\d+:\d+/.test(l)))?.match(/:(\d+):\d+\)?$/)?.[1];
    const at = own ? Number(spot) : (spot || line) - LINES;
    problem(`${e?.name || 'Error'}: ${e?.message ?? e}${at > 0 ? ` (line ${at} of the code)` : ''}`);
  };
  addEventListener('error', (e) => (e.error ? say(e.error, e.lineno) : e.message && problem(e.message)));
  addEventListener('unhandledrejection', (e) => say(e.reason));
  addEventListener('webglcontextlost', () => wire.postMessage({ lost: true }), true);
  // data: is no address: a chat may refuse a font that way, and the page does without it.
  addEventListener(
    'securitypolicyviolation',
    (e) =>
      e.blockedURI !== 'data' &&
      problem(
        `Blocked: ${e.effectiveDirective} ${String(e.blockedURI).slice(0, 200)}. A card can’t reach the network itself; hetu.fetch can.`,
      ),
  );

  // A form is for the card's own code to read. Sent for real, it would only replace the card with an error page.
  addEventListener('submit', (e) => e.preventDefault(), true);

  /** Without waiting for it, so one slow card function doesn't hold up the next. */
  function handTo(fn, what) {
    try {
      Promise.resolve(fn(what)).catch(say);
    } catch (e) {
      say(e);
    }
  }
  async function give(name, args) {
    for (const fn of takers.get(name) || []) {
      try {
        await fn(...args);
      } catch (e) {
        say(e);
      }
    }
  }
  wire.onmessage = async ({ data }) => {
    if (data.ping) return wire.postMessage({ alive: data.ping }); // code that never ends doesn't get here, and the desk says so
    if (data.frame) return nudged();
    if (data.live || 'watched' in data || data.visit) return; // live-play.js and visit.js hear these
    if (data.beat) return beat();
    if (data.keepUp) return void keepsUp();
    if (data.first) return firstFrame();
    if (data.measure) return wire.postMessage({ measured: { ...lacking(), n: data.measure } });
    if ('scheme' in data) {
      setScheme(data.scheme);
      return charts?.again();
    }
    if ('gauge' in data) return gauged(data.gauge);
    if ('look' in data) {
      wear(data.look);
      return charts?.again();
    }
    if ('draws' in data) return charts?.use(data.draws);
    if (data.drawn) return charts?.answer(data.drawn);
    if ('rest' in data) return (sight.turn(!data.rest), rest(data.rest));
    if ('brief' in data) return void document.documentElement.classList.toggle('brief', !!data.brief);
    if (data.run) return void (running = true);
    if (data.line) return waits.are(data.line);
    if (data.changed) return changes.came(data.changed.n, (kept.value = unwrap(data.changed.state)));
    // The desk freezes this card and wants its picture, which only this page can make: seen.js.
    if (data.still)
      return sight
        .pictured(data.still, askFrame, () => resting && nudged(true))
        .then((picture) => wire.postMessage({ still: { n: data.still.n, picture } }));
    if ('over' in data) return under(data.over);
    if (data.moves) return trace(data.moves);
    if ('start' in data) {
      let was = unwrap(data.start);
      glides.from(data.was, standsFor);
      if (converts) was = await converts.start(was, data.kind);
      inner.postMessage({ start: was });
      return begin(was);
    }
    if ('accent' in data) {
      zooms = !!data.zooms;
      page = data.page || null;
      menus = !!data.menus;
      still();
      // the colours chosen for this card and its board, and how wide a thin line is, so far zoomed out. A page brought from elsewhere keeps its own.
      for (const [name, v] of ICONS
        ? [
            ['--accent', data.accent],
            ['--theme', data.theme],
            ['--hair', data.hair],
          ]
        : [])
        if (v) document.documentElement.style.setProperty(name, v);
        else document.documentElement.style.removeProperty(name);
      return;
    }
    if (data.sound) {
      soundNow = data.sound;
      for (const fn of listeners) {
        try {
          fn(soundNow);
        } catch (e) {
          say(e);
        }
      }
      return;
    }
    if (data.reply) {
      const { n, error, status, type, body, base64, value } = data.reply,
        a = asked.get(n);
      asked.delete(n);
      if (!a) return;
      if (error) return a.fail(new Error(error));
      if (value !== undefined) return a.done(value);
      const bytes = base64 ? Uint8Array.from(atob(body), (c) => c.charCodeAt(0)) : body;
      try {
        a.done(
          new Response([204, 205, 304].includes(status) ? null : bytes, {
            status,
            headers: type ? { 'content-type': type } : {},
          }),
        );
      } catch (e) {
        a.fail(e);
      }
      return;
    }
    if (data.sent) return void (sending = false);
    if (data.room) return keepRoom(data.room);
    if ('menus' in data) return void (menus = !!data.menus);
    if (data.text && typeof data.text === 'object' && data.text.do) return inField(data.text);
    if (data.where) return tellControls();
    if (data.driven) return drive(data);
    if (data.own) return owns.use(data);
    if (data.glide) return glides.go(data.glide, standsFor);
    if (data.sheet) return sheet.heard(data.sheet);
    if (typeof data.hand === 'string') return hand(data.hand, data.value);
    if ('item' in data) return tellItem(data.item);
    if (typeof data.in === 'string' && data.in.startsWith('at-') && data.step)
      return stepOn(data.in.slice(3), data.step);
    if (typeof data.in === 'string' && data.in.startsWith('at-')) return turn(data.in.slice(3), data.number);
    if (data.picture) {
      await give(data.in, [data.picture]);
      data.picture.close();
      return wire.postMessage({ seen: true });
    }
    if (data.midi) {
      // each event as it comes: no waiting for slow code, which could put them out of order, and none kept
      for (const fn of takers.get(data.in) || []) handTo(fn, data.midi);
      return;
    }
    if (data.touch) {
      // like midi: each one as it comes
      for (const e of data.touch) for (const fn of takers.get(data.in) || []) handTo(fn, e);
      return;
    }
    if (data.power) {
      latest.set(data.in, [data.power]);
      return give(data.in, [data.power]);
    }
    if ('light' in data) {
      if (data.light) latest.set(data.in, [data.light]);
      else latest.delete(data.in);
      return give(data.in, [data.light]);
    }
    if (data.number === null) {
      latest.delete(data.in);
      for (const fn of nones.get(data.in) || []) handTo(fn, null);
      return;
    }
    if (typeof data.number === 'number') inlets.came(data.in, data.place ?? data.number);
    const args = data.trigger
      ? []
      : data.pictures || data.files
        ? [data.pictures || data.files]
        : 'number' in data
          ? [data.number, data.ends || { from: 0, to: 1 }]
          : [data.text, data.parts];
    if (!data.trigger) latest.set(data.in, args);
    await give(data.in, args);
    inlets.mark(data.in); // the card may have put its slider elsewhere
  };

  const wants = (key, about) =>
    new Promise((done, fail) => {
      const n = ++asks;
      asked.set(n, { done, fail });
      wire.postMessage({ [key]: { n, ...about } });
    });
  const pictures = (what, id) => wants('pictures', { what, ids: [id].flat().map(String) });
  // The card's sound (made-sound.js): what it says about it, and hears of it.
  let soundNow = null;
  const listeners = [],
    aboutSound = (sound) => wire.postMessage({ sound });
  const sound = Object.freeze({
    /** How it's treated: { gain, gate, lowCut, balance, ceiling, mute, side, clean }. What's left out stays as it was. */
    set(how) {
      const plain = {};
      for (const k of ['gain', 'gate', 'lowCut', 'balance', 'ceiling', 'mute', 'side', 'clean'])
        if (how && how[k] !== undefined) plain[k] = how[k];
      aboutSound(plain);
    },
    /** Take the microphone, or play out loud: only as someone presses in the card. */
    start() {
      aboutSound('start');
    },
    stop() {
      aboutSound('stop');
    },
    /** A soft tone on the left, then on the right. */
    beep() {
      aboutSound('beep');
    },
    /** Call fn with how it is, now and 30 times a second while it's on: { is, problem, peaks, mic, waits, rate, delay }. */
    on(fn) {
      listeners.push(fn);
      if (soundNow) {
        try {
          fn(soundNow);
        } catch (e) {
          say(e);
        }
      }
    },
  });
  // The card's comfortable size: what its code says (hetu.size), and how much of what's in it doesn't fit now. The desk asks (fitMade in desk.js).
  const LISTS = '.card-list, .card-table, .card-pick, .card-more, .card-chart, .card-space, textarea, pre',
    LEAST = 96; // what scrolls or draws at any height: it should show this much
  let own = null;
  /** { w, h }: how many pixels the card is too narrow and too low, 0 when it isn't. off: its page isn't laid out now, so nothing can be said. */
  function lacking() {
    if (!document.body || innerWidth < 40 || innerHeight < 40) return { off: true, size: own };
    const all = (what) => [...document.querySelectorAll(what)].filter((e) => e.clientHeight || e.scrollHeight),
      more = (n) => Math.max(0, Math.ceil(n - 1));
    let w = 0,
      h = 0;
    const page = document.documentElement,
      only = document.body.querySelectorAll(':scope > :not(script, style, template, link)'),
      whole = only.length === 1 ? [only[0]] : [];
    for (const e of new Set([page, document.body, ...whole, ...all('.card-root, .card-look:not(.full), .card-page')])) {
      if (e.closest('svg, canvas')) continue;
      h = Math.max(h, more(e.scrollHeight - e.clientHeight));
      w = Math.max(w, more(e.scrollWidth - e.clientWidth));
    }
    // What's held in the middle runs over at both ends, and above it can't be scrolled to.
    for (const e of all('.card-look:not(.full, .text)')) {
      const in_ = [...e.children]
        .filter((c) => !['absolute', 'fixed'].includes(getComputedStyle(c).position))
        .map((c) => c.getBoundingClientRect())
        .filter((r) => r.height);
      const s = getComputedStyle(e);
      if (in_.length)
        h = Math.max(
          h,
          more(
            Math.max(...in_.map((r) => r.bottom)) -
              Math.min(...in_.map((r) => r.top)) +
              parseFloat(s.paddingTop) +
              parseFloat(s.paddingBottom) -
              e.clientHeight,
          ),
        );
    }
    for (const e of all('.card-bar, .card-rows')) w = Math.max(w, more(e.scrollWidth - e.clientWidth));
    let short = 0;
    for (const e of all(LISTS))
      short = Math.max(
        short,
        more((e.matches('.card-chart, .card-space') ? LEAST : Math.min(e.scrollHeight, LEAST)) - e.clientHeight),
      );
    return { w, h: h + short, size: own, page: [innerWidth, innerHeight] };
  }
  const live = LIVE.makeLive({ wire, say, problem, page: window, frame: (fn) => window.requestAnimationFrame(fn) });
  const sheet = SHEET.makeSheet({ post: (m) => wire.postMessage(m), say, frame: askFrame, can: !!ICONS });
  window.hetu = Object.freeze({
    sdk: SEEN.SDK, // sdk.js
    /** For a card with a sound socket. The sound itself never comes here. */
    sound,
    /** Resolves to what the card last saved, or null. */
    ready,
    /** How data that older code saved becomes what this code saves: (old) => new. Called when it doesn't fit what the code states in its script of the type hetu/saves. */
    convert(fn) {
      if (converts) converts.take(fn);
      else problem('hetu.convert needs a script of the type hetu/saves, which says what the card saves.');
    },
    /** Call fn each time something comes into this inlet, and at once if something already has. A number comes with its ends, { from, to }. none: also with null once none comes any more. */
    on(name, fn, how) {
      if (how?.none) nones.set(name, [...(nones.get(name) || []), fn]);
      if (!takers.has(name)) takers.set(name, []);
      takers.get(name).push(fn);
      if (latest.has(name)) give(name, latest.get(name));
    },
    /** Give something out: text, a number from 0 to 1, a canvas for video, an object for touch, light or power, or nothing for a trigger. A trigger
     *  answers, once it went: why no Semantic card started, like before Start was pressed on the board, or ''.
     *  how.busy: what that does while its last one still runs, as a Button has it: queue, skip, replace or beside. */
    send(name, value, how) {
      if (value instanceof HTMLCanvasElement || (window.OffscreenCanvas && value instanceof OffscreenCanvas)) {
        if (sending || !value.width || !value.height) return; // the last picture is still on its way: this one is skipped
        sending = true;
        createImageBitmap(value)
          .then((picture) => wire.postMessage({ out: name, picture }, [picture]))
          .catch((e) => {
            sending = false;
            say(e);
          });
      } else if (value === undefined) {
        gave(name);
        const n = ++asks;
        return new Promise((done, fail) => {
          asked.set(n, { done, fail });
          wire.postMessage({ out: name, n, busy: how?.busy });
        });
      } else if (value && typeof value === 'object') {
        let plain;
        try {
          plain = JSON.parse(JSON.stringify(value));
        } catch (e) {
          return say(e);
        }
        gave(name);
        wire.postMessage({ out: name, value: plain });
      } else {
        gave(name);
        wire.postMessage({ out: name, value: typeof value === 'number' || value === null ? value : String(value) });
      }
    },
    /** Say between which numbers a number outlet of this one card goes now, when people set that on the card: { from, to }. Until then it's what the port states. */
    ends(name, { from, to } = {}) {
      wire.postMessage({ ends: { name: String(name), from: Number(from), to: Number(to) } });
    },
    /** Call fn, in a frame, with the newest state the card's data part gave (hetu.draw there). Out of sight it rests, and back in sight it draws what's true then. */
    draw(fn) {
      drawers.push(fn);
      if (drawn) drawSoon();
    },
    /** Whether anyone can see the card now, and a call each time it comes back into sight (seen.js). Out of sight it needn't draw its own face. */
    get seen() {
      return sight.now();
    },
    whenSeen: (fn) => sight.when(fn),
    waiting: (fn) => waits.on(fn), // waits.js
    changed: (fn) => changes.on(fn), // changes.js: what the card saved changed elsewhere, by Undo or on another page. Without it the card starts again
    /** Tell the card's data part something, like what a hand did here. */
    tell(value) {
      try {
        inner.postMessage({ tell: value });
      } catch (e) {
        say(e);
      }
    },
    /** Ask a service in the card's hosts, with Fran's key for it, as fetch does. The desk sends it once Fran has allowed the card. */
    fetch(url, { method = 'GET', headers = {}, body } = {}) {
      return new Promise((done, fail) => {
        const n = ++asks;
        asked.set(n, { done, fail });
        wire.postMessage({
          ask: {
            n,
            url: String(url),
            method: String(method),
            headers: Object.fromEntries(new Headers(headers)),
            body:
              body === undefined || body === null ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
          },
        });
      });
    },
    /** A picture from an image inlet, by its id, as a Blob, and a file from a file inlet, as a File. */
    picture: (id) => pictures('get', id),
    file: (id) => wants('file', { id: String(id) }),
    /** Hold on to one, so it stays when the card that made it has made many more. Answers whether there was room. */
    keep: (id) => pictures('keep', id),
    /** Let go of one, or of a list of them. */
    drop: (ids) => pictures('drop', ids),
    /** Give a button another of the desk's icons and its name. about: a longer line to show on hover. */
    icon(button, name, label, about = label) {
      button.dataset.icon = name;
      if (label) {
        button.setAttribute('aria-label', label);
        button.title = about;
        if (about === label) named.set(button, label);
        else named.delete(button);
      }
      drawIcon(button);
    },
    /** Let a cord move a slider, play a pad or step through a list in the card. el: it, or a selector for it. type: 'number', 'trigger', 'list' or 'text' (a field to show on a stack's front; no cord goes into one). set: does it, with a number from 0 to 1, how many places to go in a list, or the text, or null once the cord is out (not for a list). value: a function that says where it is now, for one without an input of its own. Null in place of all that takes the control away. */
    control(name, how) {
      control(String(name), how);
    },
    /** Say that a part of the card is a display: something it draws or shows, like a dial's face. el: it, or a selector for it. label: what
     *  people call it. It changes nothing on the card; the desk knows its name and where it is. Null in place of both takes that back. */
    display(name, how) {
      display(String(name), how);
    },
    /** Make this card a mod: something that changes Hetu itself, once the switch on the card is on. { cursor: { arrow, hand, grab, grabbing },
     *  move(p), press(p) }: the last two answer with marks to draw near the pointer. On the card itself it works at once, to try it. */
    mod: (how) => mod(how),
    /** Offer a look for all of Hetu: { all, light, dark, parts } (looks.js), or null for none. The desk draws the button for it under the card, and only they press it. */
    look(how) {
      if (!ICONS) return problem('hetu.look is for cards written for Hetu, not for pages brought from elsewhere.');
      let text = 'null';
      try {
        text = JSON.stringify(how ?? null);
      } catch (e) {
        return say(e);
      }
      if (text === undefined || text.length > 8192)
        return problem('hetu.look takes { all, light, dark, parts }, up to 8,192 characters as JSON.');
      wire.postMessage({ look: text });
    },
    /** Draw numbers as a line or bars in a <div class="card-chart"> (kit.js), or in a chart somebody wrote, when one is in use or named with as (shapes.js). */
    chart(box, values, how) {
      return charts ? charts.chart(box, values, how) : drawChart(box, values, how);
    },
    /** Draw notes of music on a canvas, in the look every card's notes have (kit.js). x: its 2d context. */
    notes: (x, list) => drawNotes(x, list),
    /** Give a slider marks, points that hold it, fine steps and a value to type (kit.js). el: it, or a selector for it. */
    slider: (el, how) => makeSlider(typeof el === 'string' ? document.querySelector(el) : el, how),
    code: (el, how) => TINT?.tintField(el, how), // colour the code in a textarea (shared/tint.js)
    /** A view of a small space in 3D, plan and elevation, in a <div class="card-space"> (view3d.js). */
    space: (box, how) => SPACE.makeSpace(box, how),
    /** Handles that move, turn and size what's picked, over any drawing (view3d.js). */
    gumball: (box, how) => SPACE.makeGumball(box, how),
    axes: (turn) => SPACE.turnedAxes(turn), // the three directions of a thing that's turned, in degrees, for a gumball
    effects: (canvas) => EFFECTS.makeEffects(canvas), // on the pictures of a video inlet, shown on this canvas (video/gpu.js)
    /** Call fn with the item this card stands for, now and each time something about it changes, or with null when it has none. Only a
     *  type of card from a package that takes an item is ever given one: { name, qty, box, tags, notes, photo, gone, facts }. */
    item(fn) {
      itemTakers.push(fn);
      if (item !== undefined) toItem(fn);
    },
    /** Where the item's photo goes: an element, or null for nowhere. Hetu draws it there, over the card; the code never gets it. */
    photo(place) {
      photoAt = place;
      tellPhoto();
    },
    /** Tick a box in a note that's plugged into a text inlet, or untick it: { part: which of the inlet's parts, line: of that part's text, from 0, on }.
     *  Only as they press something in the card, and once they allowed it. Answers why it didn't, or ''. */
    tick(name, { part = 0, line, on = true } = {}) {
      return new Promise((done, fail) => {
        const n = ++asks;
        asked.set(n, { done, fail });
        wire.postMessage({ tick: { n, in: String(name), part, line, on: !!on } });
      });
    },
    /** Have Hetu draw a picture of such a note over an element: { in: the inlet, part, line: the picture's }. Null for nothing. The code never gets it. */
    show(place, from) {
      showAt(place, from);
    },
    /** What this one card shows, as its name on the board. Nothing gives it the artifact's name again. */
    name(text) {
      wire.postMessage({ name: String(text ?? '').slice(0, 1000) });
    },
    /** This card can lie see-through over another on a stack's front (sheet.js): fn(on). And the places that take a press then, [{ x, y, w, h, cursor? }]. */
    ...sheet.api,
    ...live,
    /** The size at which this card is comfortable: { width, height } in pixels, the whole card with its title bar, as for artifact_make. A new
     *  card gets it when it first opens, and any card from its menu. Null takes it back. */
    size(how) {
      const n = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v)) : null),
        width = n(how?.width),
        height = n(how?.height);
      own = width || height ? { width, height } : null;
      wire.postMessage({ size: own });
    },
    /** Ask for room to keep more than save takes, in MB, up to 20. The desk asks once, on the card. Answers whether the card has that much. */
    room(megabytes) {
      return stored('ask', { mb: Number(megabytes) });
    },
    /** What the card keeps in that room: pieces, each under a name, of up to 200,000 characters as JSON. */
    store: Object.freeze({
      /** Keep a piece in place of the one by that name. Fails with why it wasn't kept. */
      set: async (name, value) => {
        const text = JSON.stringify(value ?? null);
        if (text.length > MAX) throw new Error(`hetu.store: a piece holds ${MAX} characters. Split it.`);
        await stored('set', { name: String(name), value: text });
      },
      /** A piece, or null when there's none by that name. */
      get: async (name) => JSON.parse((await stored('get', { name: String(name) })) ?? 'null'),
      delete: async (name) => {
        await stored('delete', { name: String(name) });
      },
      /** { used, most, pieces: [{ name, size, at }] }, in bytes. */
      list: () => stored('list'),
    }),
    /** Keep something with this card, as JSON, for when it opens again. */
    save(value) {
      kept.value = value ?? null;
      keep();
    },
  });

  // The card's data part (src/custom/made-data.js): a script of the type hetu/data, run in a worker, with a channel of its own to the desk and one to this page.
  const { port1: inner, port2: innerFar } = new MessageChannel(),
    drawers = [];
  let drawn = null,
    drawAt = 0,
    dataMissed = 0;
  const drawSoon = () => {
    drawAt ||= window.requestAnimationFrame(() => {
      drawAt = 0;
      for (const fn of drawers) {
        try {
          fn(drawn.state);
        } catch (e) {
          say(e);
        }
      }
    });
  };
  inner.onmessage = ({ data }) => {
    dataMissed = 0;
    if ('state' in data) {
      drawn = data;
      inner.postMessage({ took: true });
      if (drawers.length) drawSoon();
    }
  };
  addEventListener('DOMContentLoaded', () => {
    const parts = [...document.querySelectorAll('script[type="hetu/data"]')];
    if (!parts.length) return dataHome?.end();
    if (parts.length > 1) problem('A card has one data part. Only the first one runs.');
    const failed = (why) => problem(`The data part didn’t start: ${why}`);
    if (!dataHome) return failed('it has to stand in the card’s own code, not be added later.');
    const { port1: out, port2: outFar } = new MessageChannel(),
      { port1: hears, port2: says } = new MessageChannel(),
      code = parts[0].textContent;
    hears.onmessage = ({ data }) => failed(data.failed || 'the browser gave no reason.');
    dataHome.begin({ code }, [out, innerFar], says);
    wire.postMessage({ data: true }, [outFar]);
    // Code in it that never ends stops nothing but itself, and is ended here.
    const watch = setInterval(() => {
      if (++dataMissed > 4) {
        clearInterval(watch);
        dataHome.end();
        return problem('The data part stopped answering, so it was ended. Its code may never end.');
      }
      inner.postMessage({ ping: true });
    }, 3000);
  });

  // The item this card stands for (things.js), and the place for its photo.
  const itemTakers = [];
  let item,
    photoAt = null,
    photoTold = '',
    photoSeen = null;
  const toItem = async (fn) => {
    try {
      await fn(item && structuredClone(item));
    } catch (e) {
      say(e);
    }
  };
  function tellItem(now) {
    item = now;
    itemTakers.forEach(toItem);
  }
  ready.then(() =>
    setTimeout(() => {
      if (item === undefined) tellItem(null);
    }, 3000),
  ); // tried out somewhere that knows of no items
  function tellPhoto() {
    if (photoAt && !photoSeen) {
      photoSeen = new ResizeObserver(tellPhoto);
      photoSeen.observe(document.documentElement);
      addEventListener('scroll', tellPhoto, true);
    }
    if (photoAt) photoSeen.observe(photoAt);
    const r = photoAt?.isConnected ? photoAt.getBoundingClientRect() : null,
      at = r?.width && r.height ? [r.x, r.y, r.width, r.height] : null,
      now = JSON.stringify(at);
    if (now !== photoTold) {
      photoTold = now;
      wire.postMessage({ photo: at });
    }
  }

  // The places for a note's pictures, each with the line it's on.
  const showing = new Map();
  let showTold = '[]',
    showSeen = null;
  function showAt(place, from) {
    if (!(place instanceof Element)) return problem('hetu.show takes an element, and which picture goes there.');
    if (from) showing.set(place, { in: String(from.in), part: from.part ?? 0, line: from.line });
    else showing.delete(place);
    if (!showSeen) {
      showSeen = new ResizeObserver(tellShows);
      showSeen.observe(document.documentElement);
      addEventListener('scroll', tellShows, true);
    }
    if (from) showSeen.observe(place);
    else showSeen.unobserve(place);
    tellShows();
  }
  function tellShows() {
    const all = [...showing].flatMap(([place, from]) => {
        const r = place.isConnected ? place.getBoundingClientRect() : null;
        return r?.width && r.height ? [{ ...from, at: [r.x, r.y, r.width, r.height] }] : [];
      }),
      now = JSON.stringify(all);
    if (now !== showTold) {
      showTold = now;
      wire.postMessage({ shows: all });
    }
  }

  // The look in use in all of Hetu (looks.js), written by the desk. It comes after the page's own styles and before the card's, so what a card sets itself wins.
  const HETUS = document.currentScript?.previousElementSibling; // card.css: made.js writes it right before this script
  let worn = null,
    chartLook = null;
  const charts =
    CHARTS &&
    CHARTS.makeCharts({
      draw: drawChart,
      send: (ask) => wire.postMessage({ draw: ask }),
      problem,
      now: () => ({
        look: chartLook,
        dark: document.documentElement.dataset.scheme
          ? document.documentElement.dataset.scheme === 'dark'
          : matchMedia('(prefers-color-scheme: dark)').matches,
        still: matchMedia('(prefers-reduced-motion: reduce)').matches,
      }),
    });
  function wear(look) {
    chartLook = look?.chart || null;
    if (!ICONS) return;
    wearNotes(look?.notes || null);
    if (!worn) {
      if (!look?.css) return void wearChart(look?.chart || null);
      worn = document.createElement('style');
      (HETUS?.isConnected
        ? HETUS
        : document.head.querySelector('style') || document.head.appendChild(document.createElement('style'))
      ).after(worn);
    }
    if (worn.textContent !== (look?.css || '')) worn.textContent = look?.css || '';
    wearChart(look?.chart || null);
  }

  // A mod (mods.js). In use, this page is out of sight: the desk tells it where the pointer is, and draws what it answers. On its card it does the same
  // for itself. A card that isn't one says where the pointer is in it while some mod is in use.
  let running = false,
    its = null,
    over = null,
    trail = null,
    cursors = null,
    was = null,
    framing = 0,
    lately = [];
  function mod(how) {
    if (!MARKS) return problem('hetu.mod is for cards written for Hetu, not for pages brought from elsewhere.');
    if (!how || typeof how !== 'object') return problem('hetu.mod takes { cursor, move, press }.');
    its = how;
    ready.then(() => {
      if (its !== how) return;
      let plain = null;
      try {
        plain = JSON.parse(JSON.stringify(how.cursor ?? null));
      } catch (e) {
        say(e);
      }
      const good = MARKS.cleanCursor(plain);
      for (const k of Object.keys(plain || {}))
        if (!good[k])
          problem(
            `hetu.mod: the cursor "${String(k).slice(0, 20)}" can’t be used. It takes picture (rows of letters), colors (each #rrggbb) and at, the [column, row] of its point, which has to be a coloured one.`,
          );
      if (running) return wire.postMessage({ cursor: plain });
      wire.postMessage({ mod: true });
      (cursors ||= MARKS.makeCursors(document)).set(good);
      feel();
    });
  }
  const answers = (p) => {
    const fn = p.press ? its?.press : its?.move;
    if (typeof fn !== 'function') return [];
    try {
      const got = fn(p);
      return Array.isArray(got) ? got : [];
    } catch (e) {
      say(e);
      return [];
    }
  };
  function trace(moves) {
    let marks = [];
    for (const p of moves) marks = marks.concat(answers(p));
    try {
      wire.postMessage({ marks: marks.slice(0, MARKS?.AT_ONCE) });
    } catch (e) {
      say(e);
      wire.postMessage({ marks: [] });
    }
  }
  function under(now) {
    over = now;
    if (!MARKS || its) return;
    if (now?.cursor || cursors) (cursors ||= MARKS.makeCursors(document)).set(now?.cursor || null);
    if (now) feel();
  }
  const quiet = matchMedia('(prefers-reduced-motion: reduce)'),
    night = matchMedia('(prefers-color-scheme: dark)');
  let feeling = false;
  function feel() {
    if (feeling || running) return;
    feeling = true;
    const go = (e, press) => {
      if (!e.isPrimary || !(its || over?.trail)) return;
      const at = { x: e.clientX, y: e.clientY, kind: e.pointerType, down: e.buttons > 0, press };
      if (!its) return wire.postMessage({ at: [at.x, at.y], kind: at.kind, down: at.down, press });
      if (quiet.matches) return;
      if (!trail) {
        const c = document.createElement('canvas');
        c.hidden = true;
        c.setAttribute('aria-hidden', 'true');
        c.style.cssText =
          'position:fixed;inset:0;width:100vw;height:100vh;max-width:none;z-index:2147483647;pointer-events:none;image-rendering:pixelated';
        document.documentElement.append(c);
        trail = MARKS.makeTrail(c, { frame: askFrame });
      }
      const p = { ...at, px: was?.x ?? at.x, py: was?.y ?? at.y, dark: night.matches },
        now = performance.now();
      was = at;
      lately = [...lately.filter((x) => now - x.at < 1000), { ...p, at: now }];
      trail.add(MARKS.cleanMarks(answers(p), lately));
    };
    let last = null;
    addEventListener(
      'pointermove',
      (e) => {
        last = e;
        framing ||= askFrame(() => {
          framing = 0;
          go(last, false);
        });
      },
      { capture: true, passive: true },
    );
    addEventListener(
      'pointerdown',
      (e) => {
        if (e.pointerType === 'touch') was = null;
        go(e, true);
      },
      { capture: true, passive: true },
    );
    document.documentElement.addEventListener('pointerleave', () => {
      was = null;
    });
  }

  // Controls a cord can go into, each with a socket on the card's side (sides.js). The desk asks where they are, to light them up.
  const controls = new Map(),
    displays = new Map(),
    given = new Map();
  const turning = new Set();
  const inlets = DRIVEN.makeInlets(),
    glides = DRIVEN.makeGlides(),
    standsFor = (name) => elOf(controls.get(name) || {}),
    owns = DRIVEN.makeOwn(standsFor, (m) => wire.postMessage(m));
  let [driven, played, colours, telling] = [new Set(), [], {}, 0]; // colours: by name, of the cards their cords come from
  const elOf = (c) => (typeof c.el === 'string' ? document.querySelector(c.el) : c.el),
    isList = (e) => !!e?.matches?.('select:not([multiple])'),
    isRange = (e) => e?.matches?.('input[type="range"]'),
    isText = (e) => !!e?.matches?.('textarea, input:not([type]), input[type="text"], input[type="search"]');
  let following = false;
  /** Tell the desk again whenever one of them may have moved. */
  function follow() {
    if (following) return;
    following = true;
    addEventListener('resize', tellControls);
    addEventListener('scroll', tellControls, true);
    new ResizeObserver(tellControls).observe(document.documentElement);
  }
  function display(name, how) {
    if (!/^[a-z0-9_]{1,19}$/.test(name))
      return problem(
        `hetu.display: "${name.slice(0, 40)}" can’t be a display’s name: use up to 19 lowercase letters, digits or _.`,
      );
    if (!how) {
      displays.delete(name);
      return tellControls();
    }
    const d = { label: String(how.label || name), el: how.el };
    if (!elOf(d)) return problem(`hetu.display: "${name}" needs el, the element that shows it.`);
    displays.set(name, d);
    follow();
    tellControls();
  }
  function control(name, how) {
    if (!/^[a-z0-9_]{1,19}$/.test(name))
      return problem(
        `hetu.control: "${name.slice(0, 40)}" can’t be a control’s name: use up to 19 lowercase letters, digits or _.`,
      );
    if (!controls.size && how) {
      const style = document.createElement('style');
      style.textContent =
        ':where([data-driven]:not(input[type="range"])) { outline: 2px solid var(--by, var(--accent, #3f6fd1)); }';
      document.head.append(style);
      addEventListener('input', tellControls);
      addEventListener('change', tellControls);
      follow();
    }
    if (!how) {
      controls.delete(name);
      return tellControls();
    }
    const c = { label: String(how.label || name), el: how.el, set: how.set, value: how.value },
      e = elOf(c);
    c.type =
      how.type ||
      (e && !isRange(e) && e.matches('button') ? 'trigger' : isList(e) ? 'list' : isText(e) ? 'text' : 'number');
    if (typeof c.set !== 'function' && !e)
      return problem(`hetu.control: "${name}" needs el, the element it is, or set, what it does.`);
    if (c.type === 'list' && typeof c.set !== 'function' && !isList(e))
      return problem(
        `hetu.control: "${name}" is a list, so its el has to be a <select>, or it needs set, which gets how many places to go.`,
      );
    const was = controls.get(name);
    if (was?.own !== undefined && elOf(was) === e) c.own = was.own;
    controls.set(name, c);
    glides.came(name, e);
    mark(name);
    // Not when the card says it again because of the value it's just getting: that would go round for ever.
    if (driven.has(name) && given.has(name) && !turning.has(name)) turn(name, given.get(name));
    tellControls();
  }
  function tellControls() {
    telling ||= setTimeout(() => {
      telling = 0;
      owns.mark(); // what's in the card may be new
      wire.postMessage({
        controls: [...controls].map(([name, c]) => {
          const e = elOf(c);
          return { name, type: c.type, label: c.label, value: valueOf(c, e), ...DRIVEN.boxOf(e) };
        }),
        displays: [...displays].map(([name, d]) => ({ name, label: d.label, ...DRIVEN.boxOf(elOf(d)) })),
      });
    }, 30);
  }
  /** Where a control is now: 0 to 1, or a field's text. Null when the card doesn't say. */
  function valueOf(c, e) {
    try {
      if (typeof c.value === 'function') return c.value() ?? null;
      if (c.type === 'text') return isText(e) ? e.value.slice(0, 4000) : (c.last ?? '');
      if (isRange(e)) return DRIVEN.placeOf(e);
    } catch (err) {
      say(err);
    }
    return c.last ?? null;
  }
  /** A hand moved it on a stack's front: as if it did so here, so it stays. */
  async function hand(name, value) {
    const c = controls.get(name),
      e = c && elOf(c);
    if (!c || driven.has(name)) return;
    try {
      if (value === undefined) {
        if (typeof c.set === 'function') await c.set();
        else e?.click();
      } else {
        c.last = value;
        if (typeof c.set === 'function') await c.set(value);
        else if (e) {
          if (isRange(e)) e.value = DRIVEN.valueAt(e, value);
          else if (c.type === 'text') e.value = String(value);
          else return;
          e.dispatchEvent(new Event('input', { bubbles: true }));
        }
      }
    } catch (err) {
      say(err);
    }
    tellControls();
  }
  function mark(name) {
    const c = controls.get(name),
      e = c && elOf(c);
    if (!e) return;
    DRIVEN.showDriven(e, driven.has(name) || played.includes(name) ? c.type : '', colours[`at-${name}`]);
  }
  /** Something came along a cord into a control. Without a number it's a trigger. */
  async function turn(name, n) {
    if (n === null) return; // it stopped: drive() puts it back
    if (n !== undefined) given.set(name, n);
    const c = controls.get(name),
      e = c && elOf(c);
    if (!c) return;
    mark(name);
    turning.add(name);
    try {
      if (typeof c.set === 'function') return await (n === undefined ? c.set() : c.set(n));
      if (n === undefined) return e?.click();
      if (!isRange(e)) return;
      c.own ??= e.value; // where the hand had it
      e.value = DRIVEN.valueAt(e, n);
      mark(name);
      e.dispatchEvent(new Event('input', { bubbles: true }));
    } catch (err) {
      say(err);
    } finally {
      turning.delete(name);
    }
  }
  /** A step came along a cord into a list: on by n places among those that can be chosen, going round at its ends. The card hears of it as if a hand did it. */
  async function stepOn(name, n) {
    const c = controls.get(name),
      e = c && elOf(c);
    if (c?.type !== 'list') return;
    try {
      if (typeof c.set === 'function') return await c.set(n);
      if (!isList(e) || e.matches(':disabled')) return;
      const all = [...e.options].filter((o) => !o.disabled && !o.hidden && !o.parentElement.disabled),
        at = all.indexOf(e.selectedOptions[0]);
      if (!all.length) return;
      const to = all[((((at < 0 && n < 0 ? 0 : at) + n) % all.length) + all.length) % all.length];
      if (to.selected) return;
      to.selected = true;
      for (const type of ['input', 'change']) e.dispatchEvent(new Event(type, { bubbles: true }));
    } catch (err) {
      say(err);
    }
  }
  /** A number comes into these now, and into those inlets something. One that a cord moved and that gets none any more goes back to where the hand had it.
   *  played: those with a cord that only presses them or steps them on, which the hand may do too. */
  function drive(now) {
    const had = driven,
      names = [...had, ...played, ...now.driven, ...now.played];
    [driven, played, colours] = [new Set(now.driven), now.played, now.colours];
    for (const name of names) mark(name);
    inlets.use(Object.fromEntries(now.inlets.map((name) => [name, colours[name]])));
    for (const name of had) {
      if (driven.has(name) || !given.has(name)) continue;
      given.delete(name);
      const c = controls.get(name),
        e = c && elOf(c);
      if (!c) continue;
      if (typeof c.set === 'function')
        Promise.resolve()
          .then(() => c.set(null))
          .catch(say);
      else if (c.own !== undefined) {
        e.value = c.own;
        delete c.own;
        e.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
  }

  // A press on one that's held does nothing in here: the desk says which card moves it.
  DRIVEN.onHeld(
    (e) => [...controls].find(([name, c]) => driven.has(name) && elOf(c) === e)?.[0],
    (whose, at) => wire.postMessage({ whose, at }),
  );

  // A <button data-icon="play" aria-label="Play"> gets that icon, and its name on hover, also when it's added or changed later.
  const unknown = new Set(),
    named = new WeakMap();
  function drawIcon(b) {
    const name = b.dataset.icon,
      d =
        ICONS && Object.hasOwn(ICONS, name)
          ? ICONS[name]
          : MORE_ICONS && Object.hasOwn(MORE_ICONS, name)
            ? MORE_ICONS[name]
            : null,
      had = b.querySelector(':scope > svg[data-drawn]');
    if (ICONS && !d && !unknown.has(name)) {
      unknown.add(name);
      problem(
        `There’s no icon called "${name}". The icons: ${Object.keys(ICONS).join(', ')}. One of the others, from card_icons, comes only if its whole name is in quotes in the card’s code.`,
      );
    }
    if (had && had.dataset.drawn !== name) had.remove();
    if (d && had?.dataset.drawn !== name) {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
        path = document.createElementNS(svg.namespaceURI, 'path');
      // Drawn as lines here, so an icon looks right whatever the card's own styles are.
      for (const [k, v] of Object.entries({
        viewBox: '0 0 24 24',
        width: 20,
        height: 20,
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': 2,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        'aria-hidden': 'true',
        'data-drawn': name,
      }))
        svg.setAttribute(k, v);
      path.setAttribute('d', d);
      svg.append(path);
      b.prepend(svg);
    }
    const label = b.getAttribute('aria-label');
    if (label && (!b.title || b.title === named.get(b)) && b.title !== label) {
      b.title = label;
      named.set(b, label);
    }
  }
  // Two fingers on the card pinch its board (pinch.js), unless the card takes the touch, says touch-action: none, or has a slider under one.
  let zooms = false,
    fingers = null,
    page = null; // page: how the desk's page is, { big, phone }. Null where the card isn't on a desk
  const uses = (n) => {
    for (; n instanceof Element; n = n.parentElement)
      if (n.matches('input[type="range"]') || getComputedStyle(n).touchAction === 'none') return true;
    return false;
  };
  const tell = (at, two) =>
    wire.postMessage({
      pinch: {
        at,
        two: two.map((t) => [t.screenX, t.screenY]),
        mid: [(two[0].clientX + two[1].clientX) / 2, (two[0].clientY + two[1].clientY) / 2],
      },
    });
  const theirs = (e) => [...e.touches].filter((t) => fingers.includes(t.identifier));
  const letGo = () => {
    fingers = null;
    wire.postMessage({ pinch: { at: 'end' } });
  };
  addEventListener(
    'touchstart',
    (e) => {
      if (fingers && theirs(e).length < 2) letGo();
      const two = [...e.touches].slice(0, 2);
      if (fingers || !zooms || two.length < 2 || e.defaultPrevented || two.some((t) => uses(t.target))) return;
      if (e.cancelable) e.preventDefault();
      fingers = two.map((t) => t.identifier);
      tell('start', two);
    },
    { passive: false },
  );
  addEventListener(
    'touchmove',
    (e) => {
      if (!fingers) return;
      if (e.cancelable) e.preventDefault();
      const two = theirs(e);
      if (two.length === 2) tell('move', two);
    },
    { passive: false },
  );
  for (const type of ['touchend', 'touchcancel'])
    addEventListener(
      type,
      (e) => {
        if (fingers && theirs(e).length < 2) {
          if (e.cancelable) e.preventDefault();
          letGo();
        }
      },
      { passive: false },
    );
  // The same with a trackpad's pinch, or Ctrl or ⌘ and the wheel, and never the whole page's (still.js). One magnified all the same goes back by it.
  const BACK = 250;
  let turned = -BACK,
    back = false,
    spread = 0,
    native = false,
    calm = null,
    down = 0;
  addEventListener(
    'wheel',
    (e) => {
      if (!page || !e.ctrlKey || !e.isTrusted) return;
      if (e.timeStamp - turned > BACK) back = false;
      back ||= page.big;
      turned = e.timeStamp;
      if (back) {
        e.stopImmediatePropagation();
        if (e.deltaY < 0) e.preventDefault();
      }
    },
    { capture: true, passive: false },
  );
  addEventListener(
    'wheel',
    (e) => {
      if (!page || !(e.ctrlKey || e.metaKey) || e.defaultPrevented) return;
      e.preventDefault();
      if (zooms)
        wire.postMessage({ pinch: { at: 'turn', by: Math.exp(-e.deltaY * 0.01), mid: [e.clientX, e.clientY] } });
    },
    { passive: false },
  );
  // The wheel alone, and the middle button held, are the board's too (wheel.js), unless the card scrolls there or takes them itself.
  const CALM = 250;
  let run = -CALM,
    mine = false,
    grab = null; // mine: this run of the wheel is the card's
  const scrolls = (e) => {
    const root = document.scrollingElement;
    for (let n = e.target; n instanceof Element; n = n.parentElement) {
      const s = getComputedStyle(n),
        can = (v) => v === 'auto' || v === 'scroll' || (v === 'visible' && n.localName === 'textarea'), // Firefox says visible of a text field
        open = n === root,
        tall = n.scrollHeight > n.clientHeight + 1,
        wide = n.scrollWidth > n.clientWidth + 1;
      if (
        (e.deltaY && !e.shiftKey && tall && (open ? s.overflowY !== 'hidden' : can(s.overflowY))) ||
        ((e.deltaX || e.shiftKey) && wide && (open ? s.overflowX !== 'hidden' : can(s.overflowX)))
      )
        return true;
    }
    return false;
  };
  addEventListener(
    'wheel',
    (e) => {
      if (!page || !zooms || e.ctrlKey || e.metaKey) return;
      const turn = [e.deltaMode, e.deltaX, e.deltaY, e.wheelDeltaX ?? 0, e.wheelDeltaY ?? 0]; // in this order: Firefox counts lines once it's asked
      if (e.timeStamp - run > CALM) mine = scrolls(e);
      run = e.timeStamp;
      if (mine || e.defaultPrevented) return;
      e.preventDefault();
      wire.postMessage({ pinch: { at: 'wheel', turn, shift: e.shiftKey, mid: [e.clientX, e.clientY] } });
    },
    { passive: false },
  );
  const holds = (at) => tell(at, [grab.now, grab.now]),
    drop = () => {
      if (!grab) return;
      clearInterval(grab.still);
      grab = null;
      wire.postMessage({ pinch: { at: 'end' } });
    };
  const taken = new WeakSet(); // presses that the card has its own use for
  addEventListener('pointerdown', (e) => {
    if (e.button !== 1 || !page || !zooms) return;
    if (e.defaultPrevented) return void taken.add(e.target);
    drop();
    taken.delete(e.target);
    grab = { id: e.pointerId, now: e, still: setInterval(() => holds('move'), 1000) }; // the desk lets go of what says nothing
    try {
      e.target.setPointerCapture(e.pointerId);
    } catch {}
    holds('start');
  });
  addEventListener('pointermove', (e) => {
    if (!grab || grab.id !== e.pointerId) return;
    if (!(e.buttons & 4)) return drop();
    grab.now = e;
    holds('move');
  });
  for (const type of ['pointerup', 'pointercancel'])
    addEventListener(type, (e) => {
      if (grab && grab.id === e.pointerId) drop();
    });
  for (const type of ['mousedown', 'mouseup', 'auxclick'])
    addEventListener(type, (e) => {
      if (e.button === 1 && page && zooms && !taken.has(e.target)) e.preventDefault();
    });
  // Safari's word for it, handed on as the wheel that other browsers make of it, so a card's own zoom works there too.
  addEventListener('gesturestart', (e) => {
    native = !page || page.big || (page.phone && down > 0);
    spread = 0;
    if (!native) {
      e.preventDefault();
      if (!down) spread = 1;
    }
  });
  addEventListener('gesturechange', (e) => {
    if (native) return;
    e.preventDefault();
    if (!spread || !(e.scale > 0)) return;
    const by = e.scale / spread;
    spread = e.scale;
    e.target.dispatchEvent(
      new WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        ctrlKey: true,
        deltaY: -100 * Math.log(by),
        clientX: e.clientX,
        clientY: e.clientY,
      }),
    );
  });
  for (const type of ['touchstart', 'touchend', 'touchcancel'])
    addEventListener(
      type,
      (e) => {
        down = e.touches.length;
      },
      { capture: true, passive: true },
    );
  /** Two fingers or a double tap don't magnify the page from in here either, unless the card says what they do. It's said of everything, since in Safari whatever scrolls begins afresh. Ahead of the card's own styles, and weaker than any of them. */
  function still() {
    if (!calm?.isConnected) {
      calm = document.createElement('style');
      calm.textContent = ':where(*) { touch-action: pan-x pan-y; }';
      (document.head || document.documentElement)?.prepend(calm);
    } // a card's code may have emptied its head
    if (calm.sheet) calm.sheet.disabled = !page || page.big || page.phone;
  }

  const locked = CLAMP?.makeClamp(wire); // ahead of the card's own listeners
  DROPPED?.makeDropped(wire, locked);
  // A right click in a text field: the desk draws the menu and holds the clipboard (textmenu.js). Shift gives the browser's own, and a card's own stays.
  let menus = false,
    field = null,
    chosen = null,
    finger = false;
  addEventListener(
    'pointerdown',
    (e) => {
      finger = e.pointerType === 'touch';
      if (e.isTrusted && e.isPrimary && e.button === 0) wire.postMessage({ press: true });
    },
    true,
  ); // a press brings the card to the top
  addEventListener('contextmenu', (e) => {
    const f = e.target.closest?.(
      'textarea, input:not([type]), input:is([type="text"], [type="search"], [type="url"], [type="email"], [type="tel"], [type="number"], [type="password"]), [contenteditable]:not([contenteditable="false"])',
    );
    const keys = !e.clientX && !e.clientY;
    if (!menus || !f || finger || e.defaultPrevented || (e.shiftKey && !keys)) return;
    e.preventDefault();
    const rich = f.isContentEditable,
      at = getSelection(),
      r = f.getBoundingClientRect();
    field = f;
    chosen = rich && at.rangeCount && f.contains(at.anchorNode) ? at.getRangeAt(0).cloneRange() : null;
    let picked = '';
    try {
      picked = rich
        ? String(chosen || '')
        : f.selectionStart === null
          ? String(at)
          : f.value.slice(f.selectionStart, f.selectionEnd);
    } catch {}
    const secret = f.type === 'password';
    wire.postMessage({
      menu: {
        at: keys ? [r.left + 16, r.bottom - 4] : [e.clientX, e.clientY],
        write: !f.readOnly && !f.disabled,
        secret,
        picked: secret ? '' : picked.slice(0, 100_000),
        any: !!(rich ? f.textContent : f.value),
      },
    });
  });
  function inField({ do: what, value }) {
    if (!field?.isConnected) return;
    const at = getSelection(),
      rich = field.isContentEditable;
    field.focus({ preventScroll: true });
    if (chosen && field.contains(chosen.startContainer)) {
      at.removeAllRanges();
      at.addRange(chosen);
    }
    if (what === 'all') {
      if (rich) at.selectAllChildren(field);
      else field.select();
    }
    if (what === 'cut') document.execCommand('delete');
    if (what === 'paste') {
      // the card's code hears a paste, as from the keyboard, and may take it its own way
      const data = new DataTransfer();
      data.setData('text/plain', String(value));
      if (field.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })))
        document.execCommand('insertText', false, String(value));
    }
  }

  // In a chat (chat.html), "Send to Claude" sits at the right end of the card's bar. This keeps room for it and says how high the bar is, or 0 with none at the bottom.
  let room = false,
    told;
  const sizes = new ResizeObserver(() => findBar()),
    sized = new WeakSet();
  function findBar() {
    if (!room || document.readyState === 'loading') return;
    const bars = [...document.querySelectorAll('.card-root > .card-bar')];
    // Once each: watching one again would report it again, and that would come back here for good.
    for (const b of bars)
      if (!sized.has(b)) {
        sized.add(b);
        sizes.observe(b);
      }
    const r = bars
      .map((b) => b.getBoundingClientRect())
      .find((b) => b.height && Math.abs(b.bottom - innerHeight) < 2 && innerWidth - b.right < 2);
    const bar = r ? Math.round(r.height) : 0;
    if (bar !== told) wire.postMessage({ bar: (told = bar) });
  }
  function keepRoom(size) {
    room = true;
    document.documentElement.style.setProperty('--room', size);
    if (document.readyState === 'loading') addEventListener('DOMContentLoaded', findBar);
    else findBar();
    addEventListener('resize', findBar);
  }
  // A thin line the card draws for itself gets wider with the desk's own as the board gets smaller (--hair, camera.js): a card's 1px would drop out.
  const thin = (rules) => {
    for (const r of rules) {
      if (r.style && /\b1px (?:solid|dashed|dotted)\b/.test(r.style.cssText))
        r.style.cssText = r.style.cssText.replace(/\b1px (?=solid|dashed|dotted)/g, 'var(--hair) ');
      if (r.cssRules) thin(r.cssRules);
    }
  };
  if (ICONS)
    addEventListener('DOMContentLoaded', () => {
      for (const s of document.styleSheets) {
        try {
          thin(s.cssRules);
        } catch {}
      }
    });
  if (ICONS)
    new MutationObserver((all) => {
      findBar();
      const buttons = new Set();
      for (const { target, addedNodes } of all) {
        if (target.matches?.('button[data-icon]')) buttons.add(target);
        for (const n of addedNodes) {
          if (n.matches?.('button[data-icon]')) buttons.add(n);
          n.querySelectorAll?.('button[data-icon]').forEach((b) => buttons.add(b));
        }
      }
      buttons.forEach(drawIcon);
    }).observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-icon', 'aria-label'],
    });

  // ---------- what pages made for Claude or ChatGPT expect ----------
  // This page has no origin, so it gets no localStorage. One is made here and kept with the card. It comes in the frame's name, before any message could arrive.
  const MARK = 'hetu:kept',
    kept = { value: null, local: {}, claude: {} };
  const unwrap = (s) => (s && typeof s === 'object' && s[MARK] ? (s[MARK].value ?? null) : s);
  try {
    const s = JSON.parse(frameSays.state || 'null');
    if (s?.[MARK]) Object.assign(kept, s[MARK]);
    else kept.value = s;
  } catch {}
  window.name = '';
  const whole = () =>
    JSON.stringify(Object.keys(kept.local).length || Object.keys(kept.claude).length ? { [MARK]: kept } : kept.value);
  let soon = 0;
  const stored = (what, more) =>
    new Promise((done, fail) => {
      const n = ++asks;
      asked.set(n, { done, fail });
      wire.postMessage({ store: { n, do: what, ...more } });
    });
  const keep = () => {
    if (!soon) {
      soon = 1;
      queueMicrotask(() => {
        soon = 0;
        wire.postMessage({ save: whole(), untouched: owns.untouched(kept.value) });
      });
    }
  };
  const MAX = 200_000; // SAVES in room.js
  /** Put something in one of the stores, unless that's more than a card may keep. */
  function put(store, k, v) {
    const had = kept[store][k];
    kept[store][k] = v;
    if (whole().length > MAX) {
      if (had === undefined) delete kept[store][k];
      else kept[store][k] = had;
      throw new DOMException(`A card can keep ${MAX} characters.`, 'QuotaExceededError');
    }
    keep();
  }
  const storage = (all, set, drop) =>
    new Proxy(
      {
        getItem: (k) => (Object.hasOwn(all(), String(k)) ? all()[String(k)] : null),
        setItem: (k, v) => set(String(k), String(v)),
        removeItem: (k) => drop(String(k)),
        clear: () => Object.keys(all()).forEach(drop),
        key: (i) => Object.keys(all())[i] ?? null,
      },
      {
        get: (o, k) => (k === 'length' ? Object.keys(all()).length : k in o ? o[k] : all()[k]),
        set: (o, k, v) => {
          set(String(k), String(v));
          return true;
        },
        deleteProperty: (o, k) => {
          drop(String(k));
          return true;
        },
        has: (o, k) => k in o || Object.hasOwn(all(), k),
        ownKeys: () => Object.keys(all()),
        getOwnPropertyDescriptor: (o, k) =>
          Object.hasOwn(all(), k)
            ? { value: all()[k], enumerable: true, configurable: true, writable: true }
            : undefined,
      },
    );
  const session = {};
  const define = (name, value) => {
    try {
      Object.defineProperty(window, name, { value, configurable: true, writable: true });
    } catch {}
  };
  define(
    'localStorage',
    storage(
      () => kept.local,
      (k, v) => put('local', k, v),
      (k) => {
        delete kept.local[k];
        keep();
      },
    ),
  );
  define(
    'sessionStorage',
    storage(
      () => session,
      (k, v) => {
        session[k] = v;
      },
      (k) => {
        delete session[k];
      },
    ),
  );

  // Claude's artifacts: window.storage keeps things, and window.claude.complete or a request to api.anthropic.com asks Claude.
  define('storage', {
    get: async (key) => {
      if (!Object.hasOwn(kept.claude, key)) throw new Error(`Nothing is kept as "${key}".`);
      return { key, value: kept.claude[key], shared: false };
    },
    set: async (key, value) => {
      put('claude', String(key), String(value));
      return { key, value, shared: false };
    },
    delete: async (key) => {
      const deleted = Object.hasOwn(kept.claude, key);
      delete kept.claude[key];
      keep();
      return { key, deleted, shared: false };
    },
    list: async (prefix = '') => ({
      keys: Object.keys(kept.claude).filter((k) => k.startsWith(prefix)),
      prefix,
      shared: false,
    }),
  });
  const CLAUDE = 'claude-sonnet-5-6',
    GONE = /^claude-(3|(sonnet|opus)-4-20250514)/; // models those pages name that have been retired
  /** fetch, by way of the desk (hetu.fetch): any key or sign-in the page sends is left out, since the server adds Fran's. */
  const real = window.fetch;
  window.fetch = async (input, init = {}) => {
    const asked = input instanceof Request ? input : null,
      url = String(asked?.url ?? input);
    if (!/^https:/i.test(url)) return real(input, init);
    const headers = new Headers(init.headers ?? asked?.headers),
      method = init.method ?? asked?.method ?? 'GET';
    for (const k of ['authorization', 'x-api-key', 'x-goog-api-key', 'anthropic-dangerous-direct-browser-access'])
      headers.delete(k);
    let body = init.body ?? (asked && !['GET', 'HEAD'].includes(method) ? await asked.text() : undefined);
    if (new URL(url).hostname === 'api.anthropic.com') {
      if (!headers.has('anthropic-version')) headers.set('anthropic-version', '2023-06-01');
      try {
        const b = JSON.parse(body);
        if (GONE.test(b.model)) body = JSON.stringify({ ...b, model: CLAUDE });
      } catch {}
    }
    return window.hetu.fetch(url, { method, headers, body });
  };
  define('claude', {
    complete: async (prompt) => {
      const r = await window.fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          body: JSON.stringify({
            model: CLAUDE,
            max_tokens: 4096,
            messages: [{ role: 'user', content: String(prompt) }],
          }),
        }),
        a = await r.json();
      if (!r.ok) throw new Error(a.error?.message || `Claude answered ${r.status}.`);
      return a.content
        .filter((x) => x.type === 'text')
        .map((x) => x.text)
        .join('');
    },
    // Newer artifacts ask for what they need, and take null to mean it isn't here.
    use: async () => null,
  });
  parent.postMessage({ hetu: 'hello' }, '*', [far, farProof]);
})();
