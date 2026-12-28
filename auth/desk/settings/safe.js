// Safe mode, for a computer they'd rather not have much running on, like the one at work. It's a switch of this browser, not of them
// account. While it's on, no code opens by itself here: a custom card, a web page, a PDF or 3D model, an app's page and an agent's test each wait for a press, and say
// what they would do. Everything else that starts something (a camera, a mic, MIDI, a Pd patch) waits for a press anyway.
//
// A yes is for one card with the code and the cords it had then, and the cards those lead on to. It's kept with this tab (a copy of the tab
// brings it along), for 12 hours at most, and never on the server.
// "/?safe" turns it on before any card is drawn, so a new computer runs nothing first.
const KEY = 'hetu-safe',
  YES = 'hetu-safe-yes',
  LASTS = 12 * 60 * 60_000;
const asked = () => {
  try {
    return new URLSearchParams(location.search).has('safe');
  } catch {
    return false;
  }
};

/** disk: where the switch is kept. tab: where the yeses are. */
export function makeSafe({
  disk = () => localStorage,
  tab = () => sessionStorage,
  address = asked,
  now = Date.now,
} = {}) {
  let here = {}; // the yeses, also where the browser keeps nothing
  const read = () => {
    try {
      const x = JSON.parse(tab().getItem(YES));
      if (x && typeof x === 'object' && !Array.isArray(x)) here = x;
    } catch {}
    return here;
  };
  const write = (all) => {
    here = all;
    try {
      tab().setItem(YES, JSON.stringify(all));
    } catch {}
  };
  const keep = (yes) => {
    try {
      if (yes) disk().setItem(KEY, '1');
      else disk().removeItem(KEY);
    } catch {}
  };
  let on = address();
  if (on) keep(true);
  else
    try {
      on = disk().getItem(KEY) === '1';
    } catch {}
  const kept = () => {
      try {
        return disk().getItem(KEY);
      } catch {
        return null;
      }
    },
    was = kept();
  const live = () => Object.entries(read()).filter(([, y]) => y && y.at <= now() && now() - y.at < LASTS);
  return {
    on: () => on,
    /** Whether the switch was turned since this page loaded, as in another tab. Where nothing can be kept, it can't have been. */
    turned: () => kept() !== was,
    /** Takes effect when the page loads again: what runs can't be put back to not having run. */
    set(yes) {
      keep(yes);
      write({});
    },
    /** Let one thing run. code: which code it was asked for. reach: what's plugged into it, and what it's plugged into. */
    agree(id, { code = '', reach = [], name = '' } = {}) {
      write({ ...Object.fromEntries(live()), [id]: { code, reach, name, at: now() } });
    },
    /** Add one thing to a yes they gave to this very code, for a press that said just that. Without such a yes, nothing. */
    widen(id, { code = '', more = [] } = {}) {
      const all = Object.fromEntries(live()),
        y = all[id];
      if (y && y.code === code) write({ ...all, [id]: { ...y, reach: [...new Set([...y.reach, ...more])] } });
    },
    /** Whether it may run as it is now: the same code, with nothing at its cords that wasn't there when they were asked. */
    may(id, { code = '', reach = [] } = {}) {
      if (!on) return true;
      const y = live().find(([k]) => k === id)?.[1];
      return !!y && y.code === code && reach.every((x) => y.reach.includes(x));
    },
    /** The names of what they let run. */
    names: () => live().map(([, y]) => y.name),
    clear: () => write({}),
  };
}
export const safe = makeSafe();

/** Which sites a card may ask, in words, by what each takes. ways: how it gets to each now (leave in made.js). mode: when a card asks about a new site (Settings, Sites). */
export function canAsk(ways, mode) {
  const says = (x) =>
    x.blocked
      ? x.there
        ? 'which this board doesn’t let it ask'
        : 'blocked in Settings'
      : !x.ok
        ? x.ask
          ? 'if you allow it'
          : 'with a key you allow'
        : !x.bare
          ? 'at once: you allowed its key'
          : x.own
            ? 'at once: you allowed it'
            : x.here
              ? 'at once, for reading: it’s on this board’s list'
              : mode === 'any'
                ? 'at once, for reading: Settings lets cards read from any site'
                : 'at once, for reading: it’s open to all cards in Settings';
  const by = new Map();
  for (const x of ways) by.set(says(x), [...(by.get(says(x)) || []), x.host]);
  return [...by].map(([how, hosts]) => `${hosts.join(', ')}, ${how}`).join('. ');
}
/** What of that a yes in safe mode covers by name: the sites open to it only because Settings opens them to all cards. One more of those asks again. */
export const openToAll = (ways) => ways.filter((x) => x.ok && x.bare && !x.own).map((x) => forAll(x.host));
export const forAll = (host) => `=${host}`;

/** The lock in the top bar, and what it opens. leave(): save what's unsaved, then load the page again, at "/" with home. */
export function makeSafePanel({ el, fill, icon, iconButton }, { button, panel, leave }) {
  const close = () => {
    toggle(false);
    button().focus();
  };
  function draw() {
    const names = safe.names();
    fill(
      panel(),
      el('div', { class: 'spend-head' }, el('h2', {}, 'Safe mode is on'), iconButton('close', 'Close', close)),
      el(
        'p',
        { class: 'spend-all' },
        'In this browser, custom cards, web pages, PDFs, 3D models and apps open only when you press. A yes is for this tab, for 12 hours at most. New code or a new cord asks again.',
      ),
      el('h3', {}, names.length ? 'You let these run' : 'You haven’t let anything run'),
      names.length
        ? el(
            'ul',
            { class: 'safe-list' },
            names.map((n) => el('li', {}, n)),
          )
        : null,
      el('h3', {}, 'What it doesn’t do'),
      el(
        'p',
        { class: 'spend-all' },
        'Timers and chains run on Hetu’s server, so they go on, and so do your other devices. It hides nothing: a workplace can see that you open Hetu, and on a computer it manages maybe also what’s on the screen.',
      ),
      el(
        'div',
        { class: 'spend-foot' },
        names.length
          ? el(
              'button',
              {
                type: 'button',
                onclick: () => {
                  safe.clear();
                  leave();
                },
              },
              'Stop them all',
            )
          : null,
        el(
          'button',
          {
            type: 'button',
            onclick: () => {
              safe.set(false);
              leave({ home: true });
            },
          },
          'Turn off safe mode',
        ),
      ),
    );
  }
  function toggle(open = panel().hidden) {
    panel().hidden = !open;
    button().setAttribute('aria-expanded', String(open));
    if (!open) return;
    draw();
    panel().querySelector('.icon').focus();
    panel().onkeydown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      }
    };
  }
  // Turned on or off in another tab: this one follows, also when it slept through that.
  let left = false;
  const follow = () => {
    if (!left && safe.turned()) {
      left = true;
      leave({ home: safe.on() });
    }
  };
  addEventListener('storage', follow);
  addEventListener('pageshow', follow);
  document.addEventListener('visibilitychange', follow);
  const b = button();
  b.hidden = !safe.on();
  b.title = 'Safe mode is on';
  b.setAttribute('aria-label', 'Safe mode is on');
  fill(b, icon('lock'));
  return { toggle };
}

/** What stands in a card's place until they let it run. rows: [[what, words]], those without words left out. */
export function waitsHere({ el }, { says, rows = [], button, onclick, more = null }) {
  const drawn = performance.now(); // it can take a card's place just as they press there
  const lines = rows.filter(([, words]) => words);
  return el(
    'div',
    { class: 'gone made-held safe-held', 'data-asks': '' },
    el(
      'div',
      {},
      el('p', {}, says),
      more,
      lines.length
        ? el(
            'dl',
            {},
            lines.flatMap(([what, words]) => [el('dt', {}, what), el('dd', {}, words)]),
          )
        : null,
    ),
    el(
      'div',
      { class: 'made-choose' },
      el(
        'button',
        {
          type: 'button',
          class: 'card-start',
          onclick: (e) => {
            if (performance.now() - drawn > 600) onclick(e);
          },
        },
        button,
      ),
    ),
  );
}

// Who has the keyboard. A page in a frame may ask the browser for it at any time, so here it goes to one only by a press in it, by Tab, or when the desk
// hands it on (give). Anything else is taken back at once, and a page that goes on is stopped. While a key or another secret is typed, no such page is there at all.
/** A field for something secret. A secret that shows as it's typed carries data-secret. */
const SECRET = 'input[type="password"], [data-secret]',
  AREA = 'dialog, [role="dialog"], form, .pane';
const LOOK = 100,
  GRACE = 40,
  TABBED = 300,
  LATE = 1000,
  SPELL = 10_000, // ms
  SILENT = 20; // looks, LOOK apart: about 2 s in which the desk itself ran

/**
 * Frames are told apart by who says what happens in them:
 *  card: a custom card. The script that runs ahead of its code (made-frame.js) says of real presses, on a port the code can't reach (prove).
 *  page: any other sealed or strange page. Nothing in it can vouch, so it goes by the browser, the pointer and the time.
 *  never: one that nobody works in, as a mod.
 *  A frame nobody named is a page when it's sealed, and otherwise one of Hetu's own apps, which may have it.
 */
export function makeKeyboard({
  win = globalThis,
  doc = globalThis.document,
  nav = globalThis.navigator,
  now = () => performance.now(),
  later = (go, ms) => setTimeout(go, ms),
  every = (go, ms) => setInterval(go, ms),
  end = (t) => clearInterval(t),
} = {}) {
  const its = new WeakMap(); // frame → { kind, stop, out, back, slips, since, port, doubts, hung, looks, due }
  let holder = null; // the frame that has the keyboard rightly, until something happens on the desk itself
  let field = null; // what had it last on the desk
  let had = null; // the frame that had it rightly and hasn't let go of it since
  let taken = null; // { frame, at, slip }: what it was just taken from, and whether that was held against it
  let typed = -Infinity,
    tab = null,
    tabbed = -Infinity,
    looks = 0,
    begun = false,
    away = 0; // away: since when the window says that it hasn't got it
  let secret = null,
    area = null,
    watch = 0,
    gone = [],
    waiting = [];
  const shut = (f) => !!f.closest?.('[inert]'); // on a board that goes on in the background: never
  const isFrame = (n) => n?.tagName === 'IFRAME',
    of = (f) => its.get(f) || { kind: f.hasAttribute('sandbox') ? 'page' : 'own', slips: [] };
  const active = () => !nav.userActivation || nav.userActivation.isActive;
  const touch = () => nav.maxTouchPoints > 0; // a finger in a frame isn't over it, as far as the desk hears

  function accept(f) {
    holder = f;
    tabbed = -Infinity;
    tab = null;
    const x = its.get(f);
    if (x) x.since = 0;
  }
  /** It has it already, and may. */
  function rightly(f) {
    accept(f);
    had = f;
  }
  /** Look who has it. Told by the window's blur, and looked at while a frame has it or the window hasn't: from one frame to the next nothing is said. */
  function look() {
    const f = doc.activeElement;
    if (isFrame(f) || away || !doc.hasFocus()) looks ||= every(look, LOOK);
    else {
      end(looks);
      looks = 0;
    }
    // Chromium can go on naming a field of the desk while a frame has it. Firefox does so only for a moment after a press.
    if (!isFrame(f)) {
      had = null;
      if (away && !holder && now() - away > 2 * GRACE && doc.hasFocus()) {
        win.focus();
        if (field?.isConnected && doc.activeElement !== field) field.focus({ preventScroll: true });
      }
      return;
    }
    if (f === holder && !shut(f)) {
      of(f).due = 0;
      had = f;
      return;
    }
    if (shut(f)) {
      holder = null;
      return back(f, of(f), false);
    }
    const x = of(f),
      t = now(),
      near = touch() || f.matches(':hover');
    if (x.kind === 'own') return rightly(f);
    if (x.kind !== 'never') {
      if (t - tabbed < TABBED && !tab?.defaultPrevented) return rightly(f);
      if (x.kind === 'page' && near && active() && t - typed > LATE) return rightly(f);
      // The word of a press comes a moment after the focus. One that was wrong before isn't waited for.
      if (x.kind === 'card' && near && active() && !recent(x).length && !x.doubts.length) {
        if (!x.since) {
          x.since = t;
          later(look, GRACE);
        }
        if (t - x.since < GRACE) return;
      }
    }
    back(f, x, near);
  }
  const recent = (x) => x.slips.filter((at) => now() - at < SPELL);
  /** Take it back, to where it was. */
  function back(f, x, near) {
    // After a press in another card this one can still have it: the word of a press comes before the browser moves the keyboard, and a card that drags
    // keeps it from moving at all. This one took nothing then, so that isn't held against it.
    // Nor is what a real press brings when the desk stutters: it hears of that press and of the next one elsewhere at once, and sees the first only then. Once for each press.
    const slip = f !== had && !(x.due && now() - x.due < LATE);
    had = null;
    x.due = 0;
    x.since = 0;
    // A card that hangs can't say that it was pressed. So whether it took the keyboard is judged only once it answers: what it says of a press comes first.
    const doubt = slip && !!x.port;
    if (doubt) {
      if (x.doubts.push(now()) === 1) awaits(f, x);
      x.port.postMessage('there?');
    }
    taken = { frame: f, at: now(), slip };
    const to = holder?.isConnected ? holder : field?.isConnected ? field : null,
      sel = to && !isFrame(to) && !('value' in to) ? doc.getSelection() : null,
      range = sel?.rangeCount && to.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
    f.blur();
    if (doc.hasFocus()) win.focus(); // blur() alone doesn't do it in Safari's engine
    to?.focus({ preventScroll: true });
    if (range && to.contains(range.startContainer)) {
      sel.removeAllRanges();
      sel.addRange(range);
    }
    // Where a press may still be on its way, a few more are let go before it's stopped, and for a website, which may do it as it loads.
    x.most = x.kind === 'page' ? 6 : near ? 4 : 2;
    if (slip && !doubt) judge(x, now());
  }
  /** at: when it took it. What counts is how close together the takes were, however late the card says so. */
  function judge(x, at) {
    x.slips = [...x.slips.filter((was) => at - was < SPELL), at];
    if (x.slips.length >= x.most && x.stop) {
      x.slips = [];
      x.stop();
    }
  }
  /** The card answers: what it took and hasn't said a press of counts now. */
  function answers(x) {
    const at = x.doubts.shift();
    x.looks = 0;
    if (at !== undefined) judge(x, at);
  }
  /** One that never answers is ended, without being blamed for the keyboard. Looks are counted, not time, so a desk that hung itself isn't held against it. */
  function awaits(f, x) {
    x.looks = 0;
    const wait = () => {
      if (!x.doubts.length || its.get(f) !== x || !f.isConnected) return;
      if (++x.looks < SILENT) return void later(wait, LOOK);
      x.doubts = [];
      x.hung?.();
    };
    later(wait, LOOK);
  }

  // ---------- secrets ----------
  const put = (f, x) => {
    if (gone.some((y) => y.x === x)) return;
    gone.push({ x });
    if (x.out) x.out();
    else f.remove();
  };
  function hide(n) {
    secret = n;
    area = n.closest(AREA) || n;
    holder = null;
    for (const f of doc.querySelectorAll('iframe')) {
      const x = its.get(f);
      if (x) put(f, x);
    }
    watch ||= every(over, 300);
  }
  function over() {
    const at = doc.activeElement;
    if (
      secret.isConnected &&
      secret.getClientRects().length &&
      (!at || at === doc.body || isFrame(at) || area.contains(at))
    )
      return;
    end(watch);
    watch = 0;
    secret = area = null;
    const were = gone,
      all = waiting;
    gone = [];
    waiting = [];
    for (const go of all) go();
    for (const { x } of were) x.back?.();
  }

  function own(e) {
    if (e.isTrusted) {
      typed = now();
      holder = null;
      tab = null;
      tabbed = -Infinity;
    }
  }
  function name(kind, f, { stop = null, hung = null, out = null, back = null, foot = null, did = null } = {}) {
    const x = { kind, stop, hung, out, back, foot, did, slips: [], doubts: [], looks: 0, since: 0, due: 0 };
    its.set(f, x);
    if (secret)
      queueMicrotask(() => {
        if (secret && f.isConnected) put(f, x);
      });
    return f;
  }
  return {
    begin() {
      if (begun) return;
      begun = true;
      // Only after that: Firefox names the frame then, and what's taken back earlier Chromium gives to the frame all the same.
      win.addEventListener('blur', () => {
        away = now();
        later(look, 0);
      });
      win.addEventListener('focus', () => {
        away = 0;
      });
      doc.addEventListener('visibilitychange', look);
      win.addEventListener(
        'keydown',
        (e) => {
          own(e);
          if (e.isTrusted && e.key === 'Tab') {
            tab = e;
            tabbed = now();
          }
          settle();
        },
        true,
      );
      for (const type of ['beforeinput', 'paste']) win.addEventListener(type, own, true);
      win.addEventListener(
        'pointerdown',
        (e) => {
          if (e.isTrusted) {
            holder = null;
            settle();
          }
        },
        true,
      );
      doc.addEventListener(
        'focusin',
        ({ target }) => {
          if (isFrame(target)) return;
          field = target;
          holder = null;
          tab = null;
          tabbed = -Infinity;
          if (target.matches?.(SECRET) && !target.readOnly) hide(target);
        },
        true,
      );
      /** A press beside every field, or a key that leaves one, and none has it any more. */
      function settle() {
        later(() => {
          if (doc.activeElement === doc.body && doc.hasFocus()) field = null;
        }, 0);
      }
      look();
    },
    /** f: the frame. stop(): end its page, since it keeps taking the keyboard. hung(): end it, since it took it and doesn't answer. out() and back(): take it out of the desk's page while a secret is typed (else it's removed), and afterwards.
     *  foot(how): a real press on the empty part of a custom card's foot, with the keys held and whether it ended typing there.
     *  did(what): a real 'press' and its end ('up'), a 'key', or an 'undo' or 'redo' that its code left alone. */
    card: (f, how) => name('card', f, how),
    page: (f, how) => name('page', f, how),
    never: (f, how) => name('never', f, how),
    /** port: where the script ahead of the card's code says what really happened there. */
    prove(f, port) {
      if (!port) return;
      if (its.has(f)) its.get(f).port = port;
      port.onmessage = ({ data }) => {
        const x = its.get(f);
        if (!x) return;
        if (data === 'here') return void later(() => answers(x), GRACE); // the word of a press may still be on its way
        if (shut(f)) return;
        if (data === 'tab') {
          if (f === holder) {
            tab = null;
            tabbed = now();
          }
          return;
        }
        if (data === 'in') {
          if (f === holder) {
            tab = null;
            tabbed = -Infinity;
          }
          return;
        }
        if (data?.foot) return x.foot?.(data.foot);
        if (data === 'up' || data === 'left' || data === 'press') x.did?.(data === 'press' ? data : 'up');
        if (data === 'up') return;
        if (['key', 'undo', 'redo'].includes(data)) return void (this.holds(f) && x.did?.(data));
        if (data === 'left' && f === had) had = null;
        if (data !== 'press') return look();
        accept(f);
        x.due = now();
        const doubted = x.doubts.length > 0;
        x.doubts = [];
        if (taken?.frame === f && now() - taken.at < LATE) {
          if (taken.slip && !doubted) x.slips.pop();
          taken = null;
          later(() => {
            if (holder === f && doc.activeElement !== f) f.focus({ preventScroll: true });
          }, GRACE);
        } // the press may still bring it there itself
        look();
      };
    },
    /** The desk itself hands the keyboard to a frame. */
    give(f) {
      accept(f);
      f.focus({ preventScroll: true });
      look();
    },
    /** The desk takes it back from a frame after a press in it that was meant for the desk. */
    leave(f) {
      if (doc.activeElement === f) {
        f.blur();
        win.focus();
      }
      later(() => {
        if (holder === f && doc.activeElement !== f) holder = null;
      }, GRACE);
    },
    /** Whether a frame has it rightly. */
    holds: (f) => !!f && f === holder && doc.activeElement === f,
    /** Whether there are pages that close while a secret is typed. Where one is asked for, that's said first (PAUSES), and the field waits for a press. */
    pauses: () =>
      gone.length > 0 || [...doc.querySelectorAll('iframe')].some((f) => ['card', 'page'].includes(its.get(f)?.kind)),
    /** Whether a secret is being typed, and when that's over. */
    asking: () => !!secret,
    clear: () => (secret ? new Promise((go) => waiting.push(go)) : Promise.resolve()),
  };
}
export const keyboard = makeKeyboard();
export const PAUSES =
  'Your custom cards and web pages pause while you type here. What they haven’t saved, such as a game in progress, starts over.';
