/* A custom card made in Hetu, as an object. Its code (card.html) is just as it was on the board, and runs in a sealed frame of its own (page.js),
   which reaches the other cards only through what's here. In its code `hetu.on`, `hetu.send` and `hetu.save` lead to takes(), hears() and keep(). */
import { Card } from './board.js';

const OFTEN = 600; // what one card may send in a second, pictures aside: a card that sends without end doesn't stop the page
const NO = 'This works only in Hetu. Here the card has no server to ask.';

export class HetuCard extends Card {
  wire = null; // the way to its frame, once that has started
  problems = [];
  tell(message, move = []) {
    this.wire?.postMessage(message, move);
  }
  takes(name, value, parts) {
    const { type, from = 0, to = 1 } = this.in[name];
    if (type === 'text') this.tell({ in: name, text: value, parts: parts.map((text) => ({ title: '', text })) });
    else if (type === 'trigger') this.tell({ in: name, trigger: true });
    else if (type === 'number')
      this.tell({
        in: name,
        number: value,
        ...(value === null || (from === 0 && to === 1) ? {} : { place: (value - from) / (to - from) }),
      });
    else if (type === 'video' && this.wire)
      createImageBitmap(value).then(
        (picture) => this.tell({ in: name, picture }, [picture]),
        () => {}, // a newer picture took its place
      );
  }
  /** Its frame is there. look: { accent, theme }. */
  begin(wire, look) {
    this.wire = wire;
    wire.onmessage = (e) => this.hears(e.data);
    this.tell({ start: this.saved });
    this.tell({ ...look, zooms: false, page: { big: false, phone: false } });
    for (const inlet of Object.values(this.in)) if (inlet.cords.length) inlet.arrive();
  }
  answer(n, what) {
    this.tell({ reply: { n: Number(n), ...what } });
  }
  hears(m) {
    if (!m || typeof m !== 'object') return;
    if ('out' in m) this.gave = true;
    if (m.slow) this.slow = true;
    else if (typeof m.problem === 'string') {
      this.problems.push(m.problem);
      console.error(`${this.name}: ${m.problem}`);
    } else if ('save' in m) this.keep(m.save);
    else if (m.ask) this.answer(m.ask.n, { error: NO });
    else if (m.pictures) this.answer(m.pictures.n, m.pictures.what === 'get' ? { error: NO } : { value: false });
    else if (m.store)
      this.answer(
        m.store.n,
        m.store.do === 'set'
          ? { error: NO }
          : { value: { ask: false, get: null, delete: true }[m.store.do] ?? { used: 0, most: 0, pieces: [] } },
      );
    else if (m.tick) this.answer(m.tick.n, { value: NO });
    else if (typeof m.out === 'string') this.gives(m);
  }
  gives({ out, n, value, picture }) {
    const outlet = Object.hasOwn(this.out, out) ? this.out[out] : null;
    if (picture) {
      if (outlet?.type === 'video') outlet.give(picture);
      this.tell({ sent: true });
      return;
    }
    const now = performance.now();
    if (!(now - this.since < 1000)) Object.assign(this, { since: now, sent: 0 });
    const may = ++this.sent <= OFTEN;
    if (Number.isInteger(n)) {
      if (may && outlet?.type === 'trigger') outlet.give(true);
      this.answer(n, { value: '' });
    } else if (may && (outlet?.type === 'text' || outlet?.type === 'number')) outlet.give(value);
  }
  /** What it wants to find again next time. */
  keep(text) {
    try {
      this.saved = JSON.parse(text);
    } catch {
      return;
    }
    this.kept?.(this.saved);
  }
}
