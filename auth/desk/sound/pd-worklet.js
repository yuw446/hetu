// Runs one Pure Data patch on the browser's sound thread, for a Pd card (pd.js). This thread has no page, no network and
// no files, so a patch from a stranger can make sound and numbers and nothing else. A patch that never ends stops only its own card.
import create from '/desk/pd/1/pd.js';

const TICK = 64,
  DIR = '/patch';

// What Pd's loader looks for in a worker, which this thread doesn't have. It only wants its own address, and has no use for it here.
globalThis.self ??= globalThis;
globalThis.location ??= { href: '' };
globalThis.URL ??= class {
  constructor(at) {
    this.href = String(at);
  }
};

class PdCard extends AudioWorkletProcessor {
  constructor({ processorOptions: { wasm, files, main, listen } }) {
    super();
    this.lines = [];
    this.said = new Map();
    this.bangs = [];
    this.frames = 0;
    this.pd = null;
    this.over = false;
    this.top = 0;
    this.port.onmessage = ({ data }) => {
      try {
        this.take(data);
      } catch (e) {
        this.fail(e);
      }
    };
    create({
      instantiateWasm: (imports, done) => {
        WebAssembly.instantiate(wasm, imports)
          .then(({ instance, module }) => done(instance, module))
          .catch((e) => this.fail(e));
        return {};
      },
      said: (to, value) => (value === null ? this.bangs.push(to) : this.said.set(to, value)),
      printed: (text) => this.print(text),
      print: () => {},
      printErr: () => {},
    })
      .then((pd) => {
        if (!pd._hetu_start(sampleRate, 128)) throw new Error('Pd didn’t start');
        pd.FS.mkdir(DIR);
        for (const [name, text] of Object.entries(files)) pd.FS.writeFile(`${DIR}/${name}`, text);
        for (const name of listen) pd.ccall('libpd_bind', 'number', ['string'], [name]);
        this.lines = [];
        this.half = '';
        const ok = pd.ccall('hetu_open', 'number', ['string', 'string'], [main, DIR]);
        this.pd = pd;
        this.port.postMessage({ open: !!ok, lines: this.lines.slice(0, 200) });
        this.lines = [];
      })
      .catch((e) => this.fail(e));
  }
  fail(e) {
    this.over = true;
    this.port.postMessage({ failed: String(e?.message || e) });
  }
  /** Pd prints a line in pieces. */
  print(text) {
    const all = ((this.half || '') + text).split('\n');
    this.half = all.pop().slice(-2000);
    for (const l of all) if (l && this.lines.length < 200) this.lines.push(l.slice(0, 300));
  }
  take(m) {
    const pd = this.pd;
    if (m.stop) {
      this.over = true;
      return;
    }
    if (!pd || this.over) return;
    if ('value' in m) pd.ccall('libpd_float', 'number', ['string', 'number'], [m.to, m.value]);
    else if (m.bang) pd.ccall('libpd_bang', 'number', ['string'], [m.to]);
    else if (m.midi) {
      const [what, ch, a, b] = m.midi;
      if (what === 'note') pd._libpd_noteon(ch, a, b);
      else if (what === 'knob') pd._libpd_controlchange(ch, a, b);
      else if (what === 'bend') pd._libpd_pitchbend(ch, a);
      else if (what === 'press') pd._libpd_aftertouch(ch, a);
      else if (what === 'press one') pd._libpd_polyaftertouch(ch, a, b);
    }
  }
  process([sound], [out]) {
    if (this.over) return false;
    if (!this.pd) return true;
    const frames = out[0].length;
    try {
      const into = this.pd._hetu_in() >> 2,
        from = this.pd._hetu_out() >> 2;
      for (let ch = 0; ch < 2; ch++) {
        const s = sound?.[ch] || sound?.[0];
        for (let i = 0; i < frames; i++) this.pd.HEAPF32[into + 2 * i + ch] = s ? s[i] : 0;
      }
      this.pd._hetu_run(frames / TICK);
      const heap = this.pd.HEAPF32; // read again: it's another one once Pd has asked for more memory
      // Never past full, and never a number that isn't one: that would silence the browser's sound for good.
      for (let ch = 0; ch < out.length; ch++)
        for (let i = 0; i < frames; i++) {
          const s = heap[from + 2 * i + (ch & 1)],
            v = s > -1 ? (s < 1 ? s : 1) : s <= -1 ? -1 : 0;
          out[ch][i] = v;
          const a = Math.abs(v);
          if (a > this.top) this.top = a;
        }
    } catch (e) {
      this.fail(e);
      return false;
    }
    // What it says goes to the page about 60 times a second: only the last of each number, but every trigger.
    this.frames += frames;
    if (this.frames >= sampleRate / 60) {
      this.frames = 0;
      this.port.postMessage({
        said: [...this.said],
        bangs: this.bangs.slice(0, 20),
        level: this.top,
        lines: this.lines.splice(0),
      });
      this.said.clear();
      this.bangs.length = 0;
      this.top = 0;
    }
    return true;
  }
}
registerProcessor('hetu-pd', PdCard);
