// A custom card's data part: the code it keeps in a script of the type hetu/data. It runs in a worker of the card's own, so no drawing
// holds it up, neither the card's nor another's, and no browser slows it when the card is out of view (desk/custom/made-frame.js starts it there).
// It talks with the desk over a channel of its own (desk/custom/made.js), which checks what comes as it does what comes from the card's page. It has
// no page: what's to be seen it hands to the card's drawing, the newest only, and gets back what a hand did there.
(() => {
  // It gets the card's policy, which reaches no address. These would only be ways around that.
  for (const k of ['Worker', 'SharedWorker', 'WebTransport', 'BroadcastChannel', 'indexedDB', 'caches']) {
    try {
      Object.defineProperty(self, k, { value: undefined, configurable: false });
    } catch {}
  }
  addEventListener(
    'message',
    ({ data, ports: [desk, page] }) => {
      const takers = new Map(),
        nones = new Map(),
        latest = new Map(),
        told = [],
        waiting = [];
      let busy = false,
        owed = false,
        state,
        begin;
      const ready = new Promise((done) => {
        begin = done;
      });
      const problem = (text) => desk.postMessage({ problem: String(text).slice(0, 500) });
      const say = (e) => {
        const at = /data-part\.js:(\d+)/.exec(e?.stack || '')?.[1];
        problem(
          `${e?.name || 'Error'}: ${e?.message ?? e}${at ? ` (line ${at} of the data part)` : ' (in the data part)'}`,
        );
      };
      addEventListener('error', (e) => {
        e.preventDefault();
        say(e.error || e.message);
      });
      addEventListener('unhandledrejection', (e) => {
        e.preventDefault();
        say(e.reason);
      });
      const give = (fns, args) => {
        for (const fn of fns || []) {
          try {
            Promise.resolve(fn(...args)).catch(say);
          } catch (e) {
            say(e);
          }
        }
      };
      desk.onmessage = ({ data: m }) => {
        const to = takers.get(m.in);
        if (m.midi) return give(to, [m.midi]);
        if (m.touch) {
          for (const e of m.touch) give(to, [e]);
          return;
        }
        if (m.trigger) return give(to, []);
        if (m.number === null) {
          latest.delete(m.in);
          return give(nones.get(m.in), [null]);
        }
        const args =
          'power' in m
            ? [m.power]
            : 'light' in m
              ? [m.light]
              : 'number' in m
                ? [m.number, m.ends || { from: 0, to: 1 }]
                : [m.text, m.parts];
        if (args[0] === null) latest.delete(m.in);
        else latest.set(m.in, args);
        give(to, args);
      };
      page.onmessage = ({ data: m }) => {
        if (m.ping) return page.postMessage({ alive: true });
        if ('start' in m) return begin(m.start);
        if (m.took) {
          busy = false;
          if (owed) draw(state);
          return;
        }
        if ('tell' in m) {
          if (told.length) give(told, [m.tell]);
          else if (waiting.length < 100) waiting.push(m.tell);
        }
      };
      /** One state at a time: while the page is busy the next ones take each other's place, so none pile up. */
      function draw(now) {
        state = now;
        owed = busy;
        if (busy) return;
        busy = true;
        try {
          page.postMessage({ state });
        } catch (e) {
          busy = false;
          say(e);
        }
      }
      self.hetu = Object.freeze({
        /** What the card last saved (hetu.save, in its page), or null. */
        ready,
        /** Call fn each time something comes into this inlet, and at once if something already has. none: for a number, also with null once none comes any more. */
        on(name, fn, how) {
          if (how?.none) nones.set(name, [...(nones.get(name) || []), fn]);
          if (!takers.has(name)) takers.set(name, []);
          takers.get(name).push(fn);
          if (latest.has(name)) give([fn], latest.get(name));
        },
        /** Give something out, as in the page. Not video: that's a drawing. */
        send(name, value) {
          try {
            desk.postMessage(
              value === undefined
                ? { out: String(name) }
                : {
                    out: String(name),
                    value:
                      typeof value === 'number' || value === null
                        ? value
                        : value && typeof value === 'object'
                          ? JSON.parse(JSON.stringify(value))
                          : String(value),
                  },
            );
          } catch (e) {
            say(e);
          }
        },
        /** Hand the drawing what's true now. */
        draw,
        /** Call fn with what the page told (hetu.tell there): what a hand did on the card. */
        tell(fn) {
          told.push(fn);
          for (const x of waiting.splice(0)) give([fn], [x]);
        },
      });
      try {
        (0, eval)(`${data.code}\n//# sourceURL=data-part.js`);
      } catch (e) {
        say(e);
      }
    },
    { once: true },
  );
})();
