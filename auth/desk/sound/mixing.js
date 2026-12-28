// How Hetu's sound gets on with other apps on an iPad or a phone. Safari there lets a page say what its sound is for (navigator.audioSession,
// https://www.w3.org/TR/audio-session/). 'ambient' plays along with music from another app, so that's what the desk says from the start: its own
// short sounds, the synth and Pd cards never stop a song. Something that needs the speaker or the microphone to itself takes it, and lets go when it's done:
// then it's 'auto', and Safari decides, which stops other apps for a video with sound or a microphone. Other browsers have no such thing.
// While a microphone is on, an iPad records and plays at once: other apps stop, and Bluetooth headphones sound like a phone call. On 'auto' Safari stays that way
// after the microphone, for as long as something still plays (WebKit's MediaSessionManagerCocoa::updateSessionState), so it's told 'ambient' in between.
// And a microphone doesn't stay on in an iPad's or a phone's background, where it would do that to the app they went to.

const CALM = 1000; // ms after the last one: a video that's moved along or starts over doesn't let go in between, and Safari gets to close a microphone first

/** What a card says whose microphone went off that way. */
export const LEFT = 'The microphone stopped when you left Hetu.';

/**
 * take(who, mic), letGo(who): who is any object that stands for what plays or records, mic whether it's a microphone. session, page, win: the browser's own.
 * left(stop): stop() is called when they leave Hetu on an iPad or a phone, to turn microphones off.
 * site(node): whether a frame shows another site, which may play what it likes and can't be asked.
 */
export function makeMixing({
  session = globalThis.navigator?.audioSession,
  page = globalThis.document,
  win = globalThis.window,
  site = () => false,
  touch = globalThis.navigator?.maxTouchPoints > 0,
} = {}) {
  const none = () => {};
  if (!session) return { take: none, letGo: none, left: none };
  const taken = new Set(),
    mics = new Set(),
    known = new WeakSet();
  let timer = 0,
    recorded = false; // a microphone was on since it was last 'ambient'
  const say = (type) => {
    try {
      if (session.type !== type) session.type = type;
    } catch (e) {
      console.warn(e);
    }
  };
  /** Once what let go has closed. */
  const settle = () => {
    if (mics.size || (taken.size && !recorded)) return;
    recorded = false;
    say('ambient');
    if (taken.size) say('auto');
  };
  function take(who, mic = false) {
    taken.add(who);
    if (mic) {
      mics.add(who);
      recorded = true;
    }
    // A microphone that just stopped still has to be settled, also when a video starts right after it.
    if (mics.size || !recorded) clearTimeout(timer);
    say('auto');
  }
  function letGo(who) {
    const mic = mics.delete(who);
    if (taken.delete(who) && (!taken.size || (mic && !mics.size))) {
      clearTimeout(timer);
      timer = setTimeout(settle, CALM);
    }
  }
  const left = (stop) => {
    if (touch)
      page.addEventListener('visibilitychange', () => {
        if (page.hidden) stop();
      });
  };

  // A video or a sound someone plays, wherever it is on the desk. A webcam's picture is muted, so it takes nothing.
  const look = (e) => {
    const x = e.target;
    if (!x.paused && !x.ended && !x.muted) take(x);
    else letGo(x);
  };
  page.addEventListener(
    'play',
    (e) => {
      const x = e.target;
      // It's listened to itself: one whose card is closed stops off the page, where the page doesn't hear it.
      if (!known.has(x)) {
        known.add(x);
        for (const type of ['pause', 'ended', 'emptied', 'volumechange']) x.addEventListener(type, look);
      }
      look(e);
    },
    true,
  );

  // Another site is given it once they press into its frame, which is all that can be seen from here, until its card is closed.
  const sites = new Set();
  win.addEventListener('blur', () => {
    const f = page.activeElement;
    if (f && site(f)) {
      sites.add(f);
      take(f);
    }
  });
  page.addEventListener(
    'pointerup',
    () => {
      for (const f of sites)
        if (!f.isConnected) {
          sites.delete(f);
          letGo(f);
        }
    },
    true,
  );

  say('ambient');
  return { take, letGo, left };
}
