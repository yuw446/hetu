// The sound of custom cards with a sound socket (made.js): one that only gives sound out takes it from a microphone, one that takes sound in plays it
// out loud. Their code never gets any of it. It sets how the sound is treated and hears how loud it is, and the sound itself is made with the
// synth cards' (synth.js).
//
// How loud a room is, over and over, tells who's in it and when they speak. So the code hears it only after a yes for that card, its code and its
// sockets, in this browser: before the microphone starts, and before a card further along hears a level that a microphone reaches. The row under the
// card is Hetu's own: it says whether the microphone is on, whatever the code draws, and which one it is, which the code isn't told.
import { LEFT } from '../sound/mixing.js';
import { micReaches, soundRole } from '../sound/synth-rules.js';
import { whyLine } from './why.js';

const EVERY = 33,
  BEEPS = 700,
  SOON = 250; // ms between two levels a card's code hears, between two test tones, and for a first press to be seen here
const store = {
  get(k) {
    try {
      return JSON.parse(localStorage.getItem(k));
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      if (v == null) localStorage.removeItem(k);
      else localStorage.setItem(k, JSON.stringify(v));
    } catch {}
  },
};
const yesKey = (id) => `hetu-made-hears:${id}`,
  micKey = (id) => `hetu-made-mic:${id}`,
  SPEAKER = 'hetu-speaker';
/** What a yes is for. The stamp is of the code alone, and another socket changes what the card is, or gives the loudness a new way out. */
const yesFor = (stamp, sockets) => `${stamp} ${sockets}`;
export const socketsOf = (p) =>
  ['in', 'out']
    .map((side) =>
      (p?.ports?.[side] || [])
        .map((x) => `${x.name}:${x.type}`)
        .sort()
        .join(),
    )
    .join('>');
const PROBLEMS = {
  NotAllowedError: 'The browser didn’t allow the microphone. Allow it for this site, then try again.',
  NotFoundError: 'There’s no microphone on this device.',
  NotReadableError: 'Another app is using the microphone. Close it there, then try again.',
};
const PRESS = 'Sound starts only when someone presses in the card.';
/** A peak in whole decibels, which is all the code gets. */
export const rounded = (db) => (Number.isFinite(db) && db > -100 ? Math.round(db) : -120);

/**
 * layout(), pane(id): the open board's. synth: the synth cards (synth.js), a part of the desk. mixing: who has the speaker and the microphone (mixing.js).
 * menu(button, items, title): opens a menu of Hetu's own at one of its buttons. sealed(): whether this browser can seal a card. late(go): a press that
 * counts only once its button has stood there a moment. asked(): a card asks for its yes here, or doesn't any more.
 */
export function makeMadeSound(
  { el, fill, icon, iconButton, turns = () => {} },
  { layout, pane, synth, mixing, menu, sealed, late, asked = () => {} },
) {
  const cards = new Map(); // card → what's below, while its code runs
  const roleOf = (id) => soundRole(pane(id)),
    sockets = (id) => socketsOf(pane(id)),
    strip = () => synth.here?.strip; // there once the synth cards are

  /** Whether a card has its yes for this code, whether it runs now or not. */
  const has = (id, stamp) => !!stamp && !!roleOf(id) && store.get(yesKey(id)) === yesFor(stamp, sockets(id));
  /** They take that yes back: a microphone that's on stops at once, and it asks again when someone presses in the card. */
  function refuse(id) {
    store.set(yesKey(id), null);
    const c = cards.get(id);
    if (c) ended(c);
  }
  function ended(c) {
    c.refused = true;
    if (c.role === 'mic') stop(c.id);
    hush(c);
    draw(c);
    fresh(c);
  }
  /** A yes was given or taken back in another tab. Taken back there, the microphone stops here too. key: null when all that's kept was cleared. */
  function elsewhere({ key }) {
    let any = false;
    for (const c of [...cards.values()])
      if (key === null || key === yesKey(c.id)) {
        any = true;
        if (allowed(c)) {
          hush(c);
          draw(c);
          fresh(c);
        } else ended(c);
      }
    if (any) asked();
  }
  globalThis.addEventListener?.('storage', elsewhere);

  /**
   * A card's code runs. card: { id, name(), stamp(), trial(), may(), pressed(): someone just pressed in it, send(message), row, asks: where Hetu draws, why(): what its maker says it's for }.
   */
  function join(card) {
    leave(card.id);
    if (!roleOf(card.id)) return;
    const c = {
      ...card,
      role: roleOf(card.id),
      sockets: sockets(card.id),
      is: 'off',
      problem: '',
      tops: null,
      at: 0,
      turn: 0,
      clean: false,
      mic: false,
      refused: false,
      beeped: 0,
      said: '',
      asked: '',
      reach: null,
      device: '',
    };
    cards.set(c.id, c);
    synth.come().then(
      () => {
        if (cards.get(c.id) !== c) return;
        strip().join(c.id, { tops: (t) => heard(c, t), changed: () => fresh(c) });
        if (c.set) strip().set(c.id, c.set);
        const s = store.get(SPEAKER);
        if (s?.id && c.role === 'through' && strip().canPick() && strip().speaker() !== s.id) strip().pick(s.id);
        fresh(c);
        draw(c);
      },
      () => {
        c.problem = 'The sound couldn’t be loaded just now. Reload the page and try again.';
        fresh(c);
      },
    );
    draw(c);
  }
  /** Its code is gone, or it may have nothing any more. */
  function leave(id) {
    const c = cards.get(id);
    if (!c) return;
    cards.delete(id);
    c.turn++;
    strip()?.leave(id);
    mixing?.letGo(c);
    fill(c.row);
    c.row.hidden = true;
    hush(c);
    if (c.role === 'mic') {
      c.row.closest?.('.pane')?.classList.remove('recording');
      turns(id, { on: false, busy: false, problem: '', flip: null });
    }
  }
  const hush = (c) => {
    const had = c.asked;
    c.asked = '';
    fill(c.asks);
    if (had) asked();
  };
  const allowed = (c) => !!c.stamp() && store.get(yesKey(c.id)) === yesFor(c.stamp(), c.sockets);

  // ---------- what its code says ----------
  function take(id, m, since = performance.now()) {
    const c = cards.get(id);
    if (!c) return;
    if (sockets(id) !== c.sockets) return void join(c); // its sockets were changed
    if (m && typeof m === 'object') {
      c.set = { ...c.set, ...m };
      strip()?.set(id, m);
      if (typeof m.clean === 'boolean' && m.clean !== c.clean) {
        c.clean = m.clean;
        if (c.is === 'on' && c.role === 'mic') listen(c);
      }
      return;
    }
    if (m === 'stop') return stop(id);
    if (m !== 'start' && m !== 'beep') return;
    // What a card says can come before the browser tells this page that the press took the focus there, so the first press in a card gets a moment.
    if (!c.trial() && !c.pressed() && performance.now() - since < SOON)
      return void setTimeout(() => {
        if (cards.get(id) === c) take(id, m, since);
      }, 40);
    const no = c.trial() ? 'A card can use sound once its code is saved.' : !c.pressed() ? PRESS : '';
    if (no) {
      c.problem = no;
      return fresh(c);
    }
    if (!c.may()) return;
    c.problem = '';
    if (m === 'beep') {
      if (c.role === 'through' && performance.now() - c.beeped > BEEPS) {
        c.beeped = performance.now();
        synth.come().then(() => strip().beep(id));
      }
      return;
    }
    if (c.role === 'mic' && !allowed(c)) {
      fresh(c);
      return ask(c, () => listen(c));
    }
    if (c.role === 'mic') listen(c);
    else
      synth.come().then(() => {
        if (cards.get(id) === c) strip().start(id);
      });
  }
  function stop(id) {
    const c = cards.get(id);
    if (!c) return;
    c.turn++;
    c.is = 'off';
    c.problem = '';
    mixing?.letGo(c);
    strip()?.stop(id);
    fresh(c);
    draw(c);
  }

  /** Ask for the yes that lets its code hear how loud a microphone is. go(): what waits for it. */
  function ask(c, go) {
    const { role } = c,
      stamp = c.stamp(),
      key = yesFor(stamp, c.sockets);
    if (c.asked === key || !stamp) return;
    c.asked = key;
    const yes = el(
      'button',
      {
        type: 'button',
        class: 'video-start',
        onclick: late(() => {
          if (cards.get(c.id) !== c || c.stamp() !== stamp || sockets(c.id) !== c.sockets) return;
          store.set(yesKey(c.id), key);
          hush(c);
          draw(c);
          fresh(c);
          go();
        }),
      },
      'Allow',
    );
    yes.addEventListener('keydown', (e) => {
      if (e.repeat) e.preventDefault();
    }); // a key that was held down before this came isn't an answer to it
    fill(
      c.asks,
      el(
        'p',
        {},
        `${role === 'mic' ? `Let “${c.name()}” use the microphone?` : `A microphone leads to “${c.name()}”. Let its code see how loud that is?`} It runs in your browser. The sound goes only to the cards you plug it into, which can record it or turn it into text. The card’s code gets only how loud it is.${sealed() ? '' : ' This browser can’t fully seal a card, so its code could send that loudness out.'}`,
      ),
      role === 'mic' ? whyLine(el, c.why()) : null,
      yes,
      el(
        'button',
        {
          type: 'button',
          class: 'plain',
          onclick: () => {
            c.refused = true;
            hush(c);
            fresh(c);
          },
        },
        'Not now',
      ),
    );
    asked();
  }

  // ---------- the microphone ----------
  async function listen(c) {
    const turn = ++c.turn,
      still = () => c.turn === turn && cards.get(c.id) === c,
      picked = store.get(micKey(c.id));
    c.problem = '';
    c.is = 'starting';
    mixing?.take(c, true);
    fresh(c);
    draw(c);
    const failed = (text) => {
      if (!still()) return;
      c.is = 'off';
      c.problem = text;
      mixing?.letGo(c);
      strip().stop(c.id);
      fresh(c);
      draw(c);
    };
    if (!navigator.mediaDevices?.getUserMedia) return failed('This browser can’t use a microphone here.');
    // As the room sounds, unless its clean-up is asked for: that's meant for calls, and flattens music and quiet sounds.
    const how = (id) => ({
      audio: {
        echoCancellation: c.clean,
        noiseSuppression: c.clean,
        autoGainControl: c.clean,
        channelCount: { ideal: 2 },
        ...(id ? { deviceId: { exact: id } } : {}),
      },
    });
    let stream,
      gone = false;
    try {
      await synth.come();
      if (!still()) return;
      strip().start(c.id); // while the press still counts
      try {
        stream = await navigator.mediaDevices.getUserMedia(how(picked?.id));
      } catch (e) {
        if (!picked?.id || !['OverconstrainedError', 'NotFoundError'].includes(e.name)) throw e;
        gone = true;
        stream = await navigator.mediaDevices.getUserMedia(how(''));
      }
    } catch (e) {
      return failed(PROBLEMS[e.name] || 'The microphone couldn’t start. Check that it’s connected, then try again.');
    }
    // Stopped, closed or changed while the browser was asking: this one isn't wanted.
    if (!still() || !allowed(c)) {
      for (const t of stream.getTracks()) t.stop();
      if (still()) stop(c.id);
      return;
    }
    const track = stream.getAudioTracks()[0];
    c.device = track.label || '';
    c.is = 'on';
    if (gone) c.problem = 'The microphone you picked isn’t here, so this is the usual one.';
    track.addEventListener('ended', () => {
      if (still()) {
        stop(c.id);
        c.problem = 'The microphone was disconnected.';
        fresh(c);
      }
    });
    strip().feed(c.id, stream);
    fresh(c);
    draw(c);
  }

  /** Every microphone off, and why. */
  function silence(why) {
    for (const c of cards.values())
      if (c.role === 'mic' && c.is !== 'off') {
        stop(c.id);
        c.problem = why;
        fresh(c);
        draw(c);
      }
  }
  mixing?.left?.(() => silence(LEFT));

  // ---------- what its code hears ----------
  /** Whether a microphone reaches it. Looked at again whenever a cord changes (flow). */
  const reached = (c) => (c.reach ??= c.role === 'mic' || micReaches(layout(), c.id));
  function heard(c, tops) {
    c.tops = c.tops ? c.tops.map((x, i) => Math.max(x, tops[i])) : tops;
    if (performance.now() - c.at >= EVERY) fresh(c, true);
  }
  function fresh(c, level = false) {
    if (cards.get(c.id) !== c) return;
    const s = strip()?.now(c.id) || { is: 'off', problem: '', rate: 0, delay: 0 };
    // The microphone and the sound it goes into are two things: it's on once both are.
    if (c.role === 'mic' && c.is === 'on' && s.is === 'off') {
      c.turn++;
      c.is = 'off';
      mixing?.letGo(c);
      strip().feed(c.id, null);
      draw(c);
    }
    const is = c.role === 'mic' ? (c.is === 'on' && s.is !== 'on' ? 'starting' : c.is) : s.is,
      wants = is === 'on' && c.role === 'through' && reached(c) && !allowed(c);
    if (wants && !c.refused && !c.trial()) ask(c, () => {});
    if (!wants && c.role === 'through' && c.asked) hush(c);
    const says = {
        is,
        problem: c.problem || s.problem,
        mic: reached(c),
        waits: wants,
        rate: s.rate,
        delay: Math.round(s.delay * 1000) / 1000,
      },
      key = JSON.stringify(says),
      some = level && is === 'on' && !wants;
    if (!some && key === c.said) {
      if (level) c.tops = null;
      return;
    }
    if (!c.may()) return;
    c.said = key;
    c.at = performance.now();
    c.send({ sound: { ...says, peaks: some && c.tops ? c.tops.map(rounded) : [-120, -120] } });
    c.tops = null;
  }
  /** Cords or cards have changed. */
  function flow() {
    for (const c of [...cards.values()]) {
      if (sockets(c.id) !== c.sockets) {
        join(c);
        continue;
      }
      const had = c.reach;
      c.reach = null;
      if (reached(c) !== had) {
        if (!had) c.refused = false;
        fresh(c);
      }
    }
  }

  // ---------- the row under the card, which is Hetu's own ----------
  function draw(c) {
    if (cards.get(c.id) !== c) return;
    const mic = c.role === 'mic',
      on = c.is !== 'off';
    if (mic) {
      // also where the card is folded away, or small
      c.row.closest?.('.pane')?.classList.toggle('recording', on);
      turns(c.id, {
        on: c.is === 'on',
        busy: c.is === 'starting',
        problem: c.problem,
        flip: () =>
          c.is !== 'off' ? stop(c.id) : c.trial() || !c.may() ? null : allowed(c) ? listen(c) : ask(c, () => listen(c)),
      });
    }
    const can = mic ? !!navigator.mediaDevices?.enumerateDevices : !!strip()?.canPick();
    c.row.hidden = c.trial() || (!mic && !can && !allowed(c));
    if (c.row.hidden) return fill(c.row);
    const picked = store.get(mic ? micKey(c.id) : SPEAKER),
      name = (mic && on && c.device) || picked?.name || `Usual ${mic ? 'microphone' : 'speaker'}`;
    const which = !can
      ? el('span', { class: 'sound-which' }, icon('mic'), el('span', {}, 'Sees how loud the microphone is'))
      : el(
          'button',
          {
            type: 'button',
            class: 'sound-which',
            'aria-haspopup': 'menu',
            title: mic ? 'Choose the microphone' : 'Choose the speaker, for all the sound cards on this board',
            onclick: () => choose(c, which),
          },
          icon(mic ? 'mic' : 'speaker'),
          el('span', {}, name),
        );
    c.row.classList.toggle('on', mic && on);
    fill(
      c.row,
      which,
      mic && on ? el('span', { class: 'sound-on', role: 'status' }, c.is === 'on' ? 'On' : 'Starting') : null,
      mic && on
        ? iconButton('stop', 'Stop the microphone', () => stop(c.id))
        : allowed(c)
          ? iconButton(
              'close',
              mic
                ? 'Don’t let this card use the microphone any more'
                : 'Don’t let this card see how loud a microphone is any more',
              () => {
                refuse(c.id);
                asked();
              },
            )
          : null,
    );
  }
  async function choose(c, button) {
    const mic = c.role === 'mic',
      kind = mic ? 'audioinput' : 'audiooutput',
      key = mic ? micKey(c.id) : SPEAKER,
      now = store.get(key)?.id || '';
    const all = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter(
      (d) => d.kind === kind && d.deviceId && !['default', 'communications'].includes(d.deviceId),
    );
    if (cards.get(c.id) !== c || !button.isConnected) return;
    const pick = async (d) => {
      if (!mic) {
        const no = await strip().pick(d?.deviceId || '');
        if (no) {
          c.problem = no;
          return fresh(c);
        }
      }
      store.set(key, d ? { id: d.deviceId, name: d.label } : null);
      for (const x of cards.values()) if (x === c || !mic) draw(x);
      if (mic && c.is !== 'off') listen(c);
    };
    menu(
      button,
      [
        { label: `The usual ${mic ? 'microphone' : 'speaker'}`, checked: !now, onSelect: () => pick(null) },
        ...all.map((d, i) => ({
          label: d.label || `${mic ? 'Microphone' : 'Speaker'} ${i + 1}`,
          checked: d.deviceId === now,
          onSelect: () => pick(d),
        })),
        ...(all.length
          ? []
          : ['sep', { label: 'The browser names the others once a microphone was allowed here.', hint: true }]),
      ],
      mic ? 'Microphone' : 'Speaker',
    );
  }

  return {
    join,
    leave,
    take,
    flow,
    has,
    refuse,
    asks: (id) => !!cards.get(id)?.asked,
    draw: (id) => {
      const c = cards.get(id);
      if (c) draw(c);
    },
    /** Whether this card's microphone is on. */
    listens: (id) => cards.get(id)?.role === 'mic' && cards.get(id).is !== 'off',
    /** An agent isn't trusted any more: the microphones of cards that opened by that trust stop. lean(id): whether one did. */
    untrusted(lean) {
      for (const c of cards.values()) if (c.role === 'mic' && c.is !== 'off' && lean(c.id)) stop(c.id);
    },
    /** Whether any microphone is on, and all of them off: this page isn't signed in any more. */
    hears: () => [...cards.values()].some((c) => c.role === 'mic' && c.is !== 'off'),
    signedOut: () => silence('It stopped because you’re signed out.'),
  };
}
