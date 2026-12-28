// A Listen card turns the sound plugged into it into text, and sets off a chain each time someone finishes talking. The
// browser does it on this device (processLocally); one that would send the sound to its maker's servers isn't used.

/** What it can listen for, when the browser has it: its code and its own name. */
export const LANGUAGES = [
  ['en-US', 'English'],
  ['zh-CN', '中文（普通话）'],
  ['zh-TW', '中文（國語）'],
  ['es-ES', 'Español'],
  ['fr-FR', 'Français'],
  ['de-DE', 'Deutsch'],
  ['it-IT', 'Italiano'],
  ['pt-BR', 'Português'],
  ['ja-JP', '日本語'],
  ['ko-KR', '한국어'],
];
export const languageOf = (pane, mine = globalThis.navigator?.language || '') =>
  (LANGUAGES.find(([code]) => code === pane?.lang) ||
    LANGUAGES.find(([code]) => code === mine) ||
    LANGUAGES.find(([code]) => code.slice(0, 2) === mine.slice(0, 2)) ||
    LANGUAGES[0])[0];

const PAUSE = 700,
  SURE = 2000,
  END = 1000,
  FLUSH = 4000,
  SLOW = 10_000,
  MOST = 15_000,
  LOUD = 0.25;
/**
 * Gathers what was heard until there's a pause, so one thought makes one run. heard(parts, now) takes all the recogniser has
 * made out so far, settled or not. A recogniser holds back the last word until more is said or it's told to finish, so next(now, quiet)
 * answers 'finish' soon after the talking stops, and 'pass' once nothing more has come. finished(now) says the recogniser gave
 * all it had, and what a new one hears goes after that; take() gives the whole. quiet: whether the sound itself is quiet.
 */
export function gatherer(lang = 'en-US') {
  const gap = /^(zh|ja)/.test(lang) ? '' : ' ',
    join = (parts) =>
      parts
        .map((x) => x.trim())
        .filter(Boolean)
        .join(gap);
  let before = '',
    words = '',
    at = 0,
    whole = false;
  return {
    heard(parts, now) {
      const all = join([before, ...parts]);
      if (all !== words) {
        words = all;
        at = now;
        whole = false;
      }
    },
    now: () => words,
    next(now, quiet) {
      if (!words || (words.length < MOST && now - at < (quiet ? (whole ? END : PAUSE) : SURE))) return '';
      return whole ? 'pass' : 'finish';
    },
    finished(now) {
      before = words;
      whole = true;
      at = now;
    },
    take() {
      const all = words.slice(0, MOST);
      before = words = '';
      whole = false;
      return all;
    },
  };
}

const PROBLEMS = {
  'not-allowed': 'The browser didn’t allow listening.',
  'service-not-allowed': 'This language isn’t ready on this device. Turn it off and on again.',
  'language-not-supported': 'This browser can’t listen in this language.',
  'audio-capture': 'There’s no sound from the microphone.',
};
const ON = 'Asking the browser for this language',
  LATE = 'The browser hasn’t answered yet. If this stays, reload the page.',
  TRIES = 3;
/** Why listening keeps ending, by the browser's last word on it. It goes on trying meanwhile. */
const KEEPS = {
  aborted:
    'The browser keeps stopping it. Turn off other Listen cards, and close other tabs that listen. Still trying…',
  network: 'The browser says it has no connection for listening. Still trying…',
  '': 'Listening keeps ending as soon as it starts. Still trying…',
};
const Speech = () => globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
const works = () => {
  const S = Speech();
  return !!S && 'processLocally' in S.prototype && !!S.available && !!S.install;
};

/**
 * h: { el }. pane(id), set(id, change): the pane and its settings. source(id): the card whose sound is plugged in. soundInto(id): a track of the sound plugged in, to stop
 * when done, or null. sounding(id): whether there is one. loud(id): how loud it is, 0 to 1. leads(id): whether the text goes anywhere. plugged(id): whether anything is. start(id, text): set off the chain. last(id): what it heard last.
 * busyRow(p): the choice of what to do when the last chain is still going (ai.js). power(button, on): how an on/off button looks. tell(root, text, bad, about): how it's going (both ai.js).
 */
export function makeListen(
  h,
  { pane, set, source, soundInto, sounding, loud, leads, plugged, start, last, busyRow, power, tell },
) {
  const { el } = h;
  const cards = new Map(); // pane id → card
  let ticking = null;

  function view(p) {
    cards.get(p.id)?.stop();
    const now = () => pane(p.id) || p,
      lang = () => languageOf(now());
    let rec = null,
      track = null,
      words = gatherer(lang()),
      trouble = '',
      getting = '',
      ready = '',
      turn = 0,
      ending = 0,
      passed = '',
      unsent = '',
      from = null,
      began = 0,
      stuck = '',
      fails = 0,
      fault = '',
      got = false,
      wait = 0; // passed: what it gave out last; unsent: why that started nothing; stuck: what holds it up while it goes on trying, after so many fails in a row, the next not before wait; fault, got: the last error of this try, and whether it heard anything
    const pick = el(
      'select',
      {
        'aria-label': 'Language',
        onchange: () => {
          set(p.id, { lang: pick.value });
          again();
        },
      },
      LANGUAGES.map(([code, name]) => el('option', { value: code }, name)),
    );
    const on = h.iconButton('power', 'Turn on', () => {
      set(p.id, { on: now().on ? undefined : true });
      again();
    });
    const said = el('span', { class: 'card-said', role: 'status' }),
      out = el('div', { class: 'card-look text ai-out' }),
      busy = busyRow(p);
    busy.root.prepend(el('label', {}, 'Language ', pick));
    const root = el(
      'div',
      { class: 'card-root' },
      out,
      busy.root,
      el('div', { class: 'card-bar' }, on, busy.more, said, busy.count),
    );

    const say = () => {
      pick.value = lang();
      power(on, now().on);
      on.disabled = !works();
      h.turns(p.id, { on: !!now().on, cant: !works(), problem: trouble, flip: () => on.click() });
      busy.refresh();
      const fine = works() && !trouble,
        sound = plugged(p.id);
      tell(
        root,
        !works()
          ? 'Not in this browser'
          : trouble ||
              stuck ||
              unsent ||
              (getting && (getting === ON ? 'Turning on…' : 'Getting the language ready…')) ||
              (!now().on
                ? 'Off'
                : rec || (ready && sounding(p.id))
                  ? 'Listening'
                  : sound
                    ? 'Start the Mic'
                    : 'No sound yet'),
        !!(trouble || stuck || unsent) && works(),
        getting || (fine && rec && leads(p.id) ? 'A chain starts when you pause' : undefined),
      );
      const heard = words.now() || passed || last(p.id);
      const text = !works()
        ? 'Turning speech into text on this device needs a recent Chrome on a computer.'
        : heard ||
          (sound
            ? now().on && ready && !rec && !trouble && !stuck && !sounding(p.id)
              ? 'Press Start on the Mic, then talk.'
              : 'What it hears shows here.'
            : 'Plug a Mic’s Sound into the top.');
      if (out.textContent !== text) {
        out.replaceChildren(heard && works() ? text : el('p', { class: 'card-empty' }, text));
        out.scrollTop = out.scrollHeight;
      }
    };
    function stop() {
      turn++;
      ending = 0;
      const r = rec;
      rec = null;
      track?.stop();
      track = null;
      if (r) {
        r.onend = r.onresult = r.onerror = null;
        try {
          r.abort();
        } catch {
          /* it had ended */
        }
      }
    }
    function again() {
      stop();
      pass();
      words = gatherer(lang());
      trouble = unsent = getting = ready = stuck = '';
      fails = wait = 0;
      if (now().on) get();
      say();
    }
    /** The browser's own language files, fetched once for each language. */
    async function get() {
      const code = lang(),
        mine = turn,
        ask = { langs: [code], processLocally: true };
      if (!works()) return;
      try {
        getting = ON;
        say();
        const late = setTimeout(() => {
          if (mine === turn) {
            stuck = LATE;
            say();
          }
        }, SLOW);
        let has;
        try {
          has = await Speech().available(ask);
        } finally {
          clearTimeout(late);
          if (mine === turn) stuck = '';
        }
        if (has !== 'available' && has !== 'unavailable') {
          if (mine === turn) {
            getting = 'Getting this language ready, which can take a minute…';
            say();
          }
          has = (await Speech().install(ask)) ? 'available' : 'failed';
        }
        if (mine !== turn) return;
        getting = '';
        if (has === 'available') ready = code;
        else
          trouble =
            has === 'failed'
              ? 'The language couldn’t be downloaded. Turn it off and on again.'
              : PROBLEMS['language-not-supported'];
      } catch (e) {
        console.error('listen card:', e);
        if (mine === turn) {
          getting = '';
          trouble = 'Listening didn’t start. Turn it off and on again.';
        }
      }
      say();
    }
    function hear() {
      const sound = soundInto(p.id);
      if (!sound) return;
      const r = new (Speech())();
      r.lang = lang();
      r.continuous = true;
      r.interimResults = true;
      r.processLocally = true;
      r.onresult = (e) => {
        got = true;
        stuck = '';
        words.heard(
          Array.from(e.results, (x) => x[0].transcript),
          performance.now(),
        );
        say();
      };
      r.onerror = (e) => {
        fault = e.error;
        if (!['no-speech', 'aborted', 'network'].includes(e.error)) {
          trouble = PROBLEMS[e.error] || 'Listening stopped. Turn it off and on again.';
          ready = '';
        }
      };
      // It was told to finish, or the browser ended it, as they do after a while: keep all it heard and listen on.
      r.onend = () => {
        const told = ending;
        rec = null;
        ending = 0;
        track?.stop();
        track = null;
        words.finished(performance.now());
        const failed =
          !told &&
          !got &&
          (['aborted', 'network'].includes(fault) || (fault !== 'no-speech' && performance.now() - began < 1000));
        fails = failed ? fails + 1 : 0;
        wait = failed ? performance.now() + Math.min(5000, 250 * 2 ** fails) : 0; // tick() tries again then
        stuck = fails >= TRIES ? KEEPS[fault] || KEEPS[''] : '';
        if (!failed && now().on && ready) hear();
        say();
      };
      try {
        r.start(sound);
        rec = r;
        track = sound;
        began = performance.now();
        fault = '';
        got = false;
        from = source(p.id);
      } catch (e) {
        console.error('listen card:', e);
        sound.stop();
        trouble = 'Listening didn’t start. Turn it off and on again.';
        ready = '';
      }
      say();
    }
    async function pass() {
      const text = words.take();
      if (!text) return say();
      passed = text;
      unsent = await start(p.id, text);
      say();
    }
    const card = {
      stop,
      say,
      tick() {
        if (!root.isConnected) return;
        // The Mic was stopped, unplugged or changed for another: let go of its sound, and pass on what was said.
        if (rec && (!sounding(p.id) || source(p.id) !== from || track?.readyState !== 'live')) {
          stop();
          pass();
        }
        const t = performance.now();
        if (stuck && ready && !sounding(p.id)) {
          stuck = '';
          fails = wait = 0;
          say();
        }
        if (now().on && !rec && ready && t >= wait) hear();
        // It has gone on long enough to say it works.
        if (stuck && rec && t - began > 6000) {
          stuck = '';
          fails = 0;
          say();
        }
        const next = ending ? '' : words.next(t, loud(p.id) < LOUD);
        if (next === 'finish' && rec) {
          ending = t;
          rec.stop();
        } else if (next === 'pass') pass();
        else if (ending && t - ending > FLUSH) {
          stop();
          pass();
        }
      },
    };
    cards.set(p.id, card);
    if (now().on) get();
    say();
    ticking ||= setInterval(() => {
      for (const c of cards.values()) c.tick();
    }, 100);
    return root;
  }
  const drop = (id) => {
    cards.get(id).stop();
    cards.delete(id);
    if (!cards.size) {
      clearInterval(ticking);
      ticking = null;
    }
  };
  /** Only these panes are still on the open board. */
  const keep = (ids) => {
    for (const id of [...cards.keys()]) if (!ids.has(id)) drop(id);
  };
  return {
    view,
    keep,
    show: () => {
      for (const c of cards.values()) c.say();
    },
  };
}
