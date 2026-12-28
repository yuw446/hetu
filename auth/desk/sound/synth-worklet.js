// Runs a board's synth cards on the browser's sound thread (synth-dsp.js makes the sound, synth.js the cards).
import { BLOCK, makeSynth } from './synth-dsp.js';

class SynthCards extends AudioWorkletProcessor {
  constructor() {
    super();
    this.synth = makeSynth(sampleRate);
    this.taps = [];
    this.blocks = 0;
    this.over = false;
    this.port.onmessage = ({ data: m }) => {
      if (m.stop) this.over = true;
      if (m.wire) this.synth.wire(m.wire);
      if (m.turn) this.synth.turn(...m.turn);
      if (m.hear) this.synth.hear(...m.hear);
      if (m.strike) this.synth.strike(m.strike);
      if (m.load) this.synth.load(...m.load);
      if (m.record) this.synth.record(...m.record);
      if (m.listen) this.synth.listen(m.listen);
      if (m.taps) this.taps = m.taps;
      if (m.set) this.synth.set(...m.set);
      if (m.beep) this.synth.beep(m.beep);
    };
  }
  /** Inputs: sounds from outside, both sides of each. Outputs: the speakers, what's tapped from cards for others that take sound, and last what custom cards play, left and right. */
  process(inputs, outputs) {
    if (this.over) return false;
    const sound = this.synth.run(inputs.map((i) => (i[0] ? [i[0], i[1] || i[0]] : null)));
    for (const ch of outputs[0]) ch.set(sound);
    outputs.at(-1).forEach((ch, i) => ch.set(this.synth.sides()[i]));
    this.taps.forEach((id, i) => {
      const out = outputs[i + 1]?.[0];
      if (out && id) this.synth.tap(id, out);
    });
    // Browsers draw 60 times a second at most.
    if (++this.blocks * BLOCK >= sampleRate / 45) {
      this.blocks = 0;
      const look = this.synth.look();
      this.port.postMessage(
        look,
        [...look.seen, ...look.taken].map(([, s]) => s.buffer),
      );
    }
    return true;
  }
}
registerProcessor('hetu-synth', SynthCards);
