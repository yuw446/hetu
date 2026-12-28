// The desk's own sounds, for what someone does or what waits for them. The sounds are in sounds.js.
//
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { soundRole } from './synth-rules.js';
import { get } from '../shared/parts.js';

export function makeSounding(desk) {
  const { board, flows, soundMaker, didIt, made, synth } = desk;
  // ---------- sounds (sounds.js) ----------
  /** The sound of something they did, or of something that waits for them. What a sync or an agent changes makes none. */
  function sfx(moment, kind) {
    desk.sounds?.play(moment, kind);
    if (['make', 'close', 'plug', 'unplug'].includes(moment)) didIt(moment);
  }
  function wireSounds() {
    // Never into a microphone, over a patch or a synth that plays, or into a recording.
    const quiet = () =>
      (!!board() &&
        flows().panes.some(
          (p) =>
            (['mic', 'pd'].includes(p.app) && soundMaker(p.id).hasSound(p.id)) ||
            (p.app === 'volume' && synth.loud(p.id) != null) ||
            (soundRole(p) && (synth.on(p.id) || made.here?.listens(p.id))),
        )) ||
      !!document.querySelector('.pane.recording') ||
      [...document.querySelectorAll('.pane :is(audio, video)')].some((x) => !x.paused && !x.muted); // a sound or video in a note
    get('sound/sounds.js').then(
      (m) => {
        desk.sounds = m.makeSounds({ quiet });
      },
      (e) => console.error(e),
    );
  }

  return { sfx, wireSounds };
}
