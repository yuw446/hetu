/* A board: cards, and the cords between their sockets. Nothing in here needs a browser, so `npm test` can run it.

   A card is an object. What it takes in and gives out are its sockets, card.in.<name> and card.out.<name>, and nothing else of it reaches another card.
   A cord goes from an outlet to an inlet of the same kind:   palette.out.colors.plug(words.in.colors)

   How the cords carry things, as on the board in Hetu:
     text      each outlet keeps the text it gave last, and the same text twice counts once. Several cords into one inlet arrive together, left to right as their cards stand.
     number    the latest one, held between the ends of the outlet and of the inlet (0 and 1 unless they say so).
     trigger   an event, never kept.
     video     a picture (ImageBitmap), never kept. */
const LONGEST = 200_000; // characters of one text

export const held = (n, { from = 0, to = 1 } = {}) => Math.max(from, Math.min(to, n));

export class Outlet {
  cords = [];
  listeners = [];
  last = undefined;
  constructor(card, name, is) {
    Object.assign(this, { card, name, ...is });
  }
  /** Join it to an inlet. */
  plug(inlet) {
    if (inlet?.type !== this.type)
      throw new Error(`${this.card.name}: “${this.name}” gives a ${this.type}, and that socket takes something else.`);
    this.cords.push(inlet);
    inlet.cords.push(this);
    return this;
  }
  /** For your own code: fn(value) with each thing it gives, the latest one first. */
  listen(fn) {
    this.listeners.push(fn);
    if (this.last !== undefined) fn(this.last);
    return this;
  }
  give(value) {
    if (this.type === 'text') value = String(value ?? '').slice(0, LONGEST);
    if (this.type === 'number') value = Number.isFinite(value) ? held(value, this) : null;
    if (this.type === 'text' || this.type === 'number') {
      if (value === this.last) return;
      this.last = value;
    }
    for (const inlet of this.cords) inlet.arrive(value);
    for (const fn of this.listeners) fn(value);
  }
}

export class Inlet {
  cords = [];
  constructor(card, name, is) {
    Object.assign(this, { card, name, ...is });
  }
  /** The texts plugged in, left to right. */
  get parts() {
    return this.cords
      .toSorted((a, b) => a.card.place.x - b.card.place.x)
      .map((o) => o.last)
      .filter((t) => typeof t === 'string' && t.trim());
  }
  /** What a cord brought, or what's there now for a card that has just started. */
  arrive(value = this.cords.find((o) => o.last !== undefined)?.last) {
    if (this.type === 'text') this.card.takes(this.name, this.parts.join('\n\n'), this.parts);
    else if (value === undefined) return;
    else if (this.type === 'number') this.card.takes(this.name, value === null ? null : held(value, this));
    else this.card.takes(this.name, value);
  }
}

/** What every card is. A kind of card says its sockets (static in, static out) and what it does with what arrives (takes). */
export class Card {
  static in = {};
  static out = {};
  place = { x: 0, y: 0, w: 360, h: 240 };
  /** sockets: ones that only this card has, such as a knob in it that a cord sets. */
  constructor({ name = '', saved = null, colour = '', sockets = {} } = {}) {
    Object.assign(this, { name: name || this.constructor.called || this.constructor.name, saved, colour });
    const all = (Kind, list) =>
      Object.fromEntries(Object.entries(list).map(([key, is]) => [key, new Kind(this, key, is)]));
    this.in = all(Inlet, { ...this.constructor.in, ...sockets });
    this.out = all(Outlet, this.constructor.out);
  }
  /** Something arrived at an inlet. parts: the texts one by one. */
  takes(_name, _value, _parts) {}
  /** The board is whole: give what's there from the beginning. */
  start() {}
}

/** What comes in from outside the stack. Give it something with board.in.<name>.give(…). */
class Opening extends Card {
  constructor(name, is, x) {
    super({ name });
    this.place = { x, y: 0, w: 0, h: 0 };
    this.end = new Outlet(this, name, is);
  }
}

export class Board {
  cards = [];
  in = {}; // its open ends
  out = {}; // what it gives
  named = {}; // its cards, by their names in the code
  constructor(name) {
    this.name = name;
  }
  add(card, place) {
    card.place = place;
    this.cards.push(card);
    return card;
  }
  /** An open end: something from outside goes in here. x: where the card it came from stood, which decides the order of several texts. */
  opening(name, is, x = 0) {
    return (this.in[name] = new Opening(name, is, x).end);
  }
  start() {
    for (const c of this.cards) c.start();
  }
  /** Every card that leads to one of these, and themselves. */
  before(cards) {
    const all = new Set(cards);
    for (const c of all)
      for (const i of Object.values(c.in)) for (const o of i.cords) if (this.cards.includes(o.card)) all.add(o.card);
    return all;
  }
}
