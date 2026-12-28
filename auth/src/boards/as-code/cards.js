/* The kinds of card that Hetu makes itself, as objects. How they look is in page.js. */
import { Card } from './board.js';

const TEXT = { type: 'text', label: 'Text' };

/** A note: gives its own words, then the ones that came in. */
export class Note extends Card {
  static in = { text: TEXT };
  static out = { text: TEXT };
  came = '';
  constructor({ text = '', ...rest }) {
    super(rest);
    this.text = text;
  }
  write(text) {
    this.text = text;
    this.say();
  }
  takes(_name, text) {
    this.came = text;
    this.say();
    this.drawn?.();
  }
  say() {
    this.out.text.give([this.text.trim(), this.came].filter(Boolean).join('\n\n'));
  }
  start() {
    this.say();
  }
}

export class Button extends Card {
  static out = { trigger: { type: 'trigger', label: 'Pressed' } };
  press() {
    this.out.trigger.give(true);
  }
}

export class Slider extends Card {
  static out = { level: { type: 'number', label: 'Level' } };
  constructor({ value = 0.5, low = 0, high = 1, step = 0.01, ...rest }) {
    super(rest);
    Object.assign(this, { value, low, high, step });
    Object.assign(this.out.level, { from: low, to: high });
  }
  set(value) {
    this.value = value;
    this.out.level.give(value);
  }
  start() {
    this.set(this.value);
  }
}
