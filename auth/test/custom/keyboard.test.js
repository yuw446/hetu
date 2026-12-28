// Who has the keyboard on the desk (makeKeyboard in desk/settings/safe.js), on a page that's hardly there, with a clock of its own.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeKeyboard } from '../../desk/settings/safe.js';

function stand({ fingers = 0 } = {}) {
  let clock = 5000,
    timers = [],
    every = null;
  const on = { win: {}, doc: {} },
    active = { isActive: true };
  const listen = (who) => (type, go) => (on[who][type] ||= []).push(go),
    fire = (who, type, e = {}) => {
      for (const go of on[who][type] || []) go({ isTrusted: true, ...e });
    };
  const body = { tagName: 'BODY' },
    frames = [];
  const doc = {
    body,
    activeElement: body,
    hasFocus: () => true,
    addEventListener: listen('doc'),
    querySelectorAll: () => [...frames],
    getSelection: () => null,
  };
  const leave = () => {
    if (doc.activeElement.tagName !== 'IFRAME') fire('win', 'blur');
  };
  const node = (tagName, more = {}) => ({
    tagName,
    value: '',
    isConnected: true,
    hover: false,
    shown: true,
    matches(q) {
      return q === ':hover' ? this.hover : !!this.secret;
    },
    hasAttribute: () => false,
    closest: () => null,
    contains(x) {
      return x === this;
    },
    getClientRects() {
      return this.shown ? [1] : [];
    },
    focus() {
      if (tagName === 'IFRAME') leave();
      else if (doc.activeElement.tagName === 'IFRAME') fire('win', 'focus');
      doc.activeElement = this;
      if (tagName !== 'IFRAME') fire('doc', 'focusin', { target: this });
    },
    blur() {
      if (doc.activeElement === this) doc.activeElement = body;
    },
    remove() {
      this.isConnected = false;
      frames.splice(frames.indexOf(this), 1);
      this.blur();
    },
    ...more,
  });
  const k = makeKeyboard({
    win: {
      addEventListener: listen('win'),
      focus() {
        fire('win', 'focus');
      },
    },
    doc,
    nav: { userActivation: active, maxTouchPoints: fingers },
    now: () => clock,
    later: (go, ms) => timers.push({ go, at: clock + ms }),
    every: (go, ms) => {
      every = { ...every, [ms]: go };
      return ms;
    },
    end: (ms) => {
      if (every) delete every[ms];
    },
  });
  k.begin();
  const frame = (kind, how = {}) => {
    const f = node('IFRAME');
    f.stopped = f.ended = 0;
    frames.push(f);
    k[kind](f, {
      stop: () => {
        f.stopped++;
      },
      hung: () => {
        f.ended++;
      },
      ...how,
    });
    // Its script answers at once, unless the card hangs: then all it has to say comes when it's over, in order.
    let kept = null;
    const port = { postMessage: () => f.says('here') };
    f.says = (data) => (kept ? kept.push(data) : port.onmessage({ data }));
    f.hangs = () => {
      kept = [];
    };
    f.wakes = () => {
      const all = kept;
      kept = null;
      for (const data of all) f.says(data);
    };
    if (kind === 'card') k.prove(f, port);
    return f;
  };
  const pass = (ms) => {
    for (const until = clock + ms; clock < until;) {
      clock += 5;
      const due = timers.filter((t) => t.at <= clock);
      timers = timers.filter((t) => t.at > clock);
      for (const t of due) t.go();
      if (clock % 100 === 0) every?.[100]?.();
      if (clock % 300 === 0) every?.[300]?.();
    }
  };
  return {
    k,
    doc,
    body,
    node,
    frame,
    pass,
    /** Time goes by while the desk itself hangs: nothing of its own runs. */
    freeze: (ms) => {
      clock += ms;
    },
    active,
    key: (key, more) => fire('win', 'keydown', { key, ...more }),
    press: () => fire('win', 'pointerdown'),
  };
}

test('a card that takes the keyboard gives it back, and is stopped the second time', () => {
  const s = stand(),
    field = s.node('INPUT'),
    card = s.frame('card');
  field.focus();
  s.key('a');
  card.focus();
  s.pass(5);
  assert.equal(s.doc.activeElement, field);
  assert.equal(card.stopped, 0);
  s.pass(3000);
  card.focus();
  s.pass(5);
  assert.equal(s.doc.activeElement, field);
  s.pass(50); // a moment for the word of a press
  assert.equal(card.stopped, 1);
  s.pass(20_000);
  card.focus();
  s.pass(60);
  assert.equal(card.stopped, 1, 'once in a long while isn’t going on');
});

test('a press in a card gives it the keyboard, until something happens on the desk', () => {
  const s = stand(),
    field = s.node('INPUT'),
    card = s.frame('card');
  field.focus();
  s.key('a');
  card.hover = true;
  card.focus();
  card.says('press');
  s.pass(500);
  assert.equal(s.doc.activeElement, card);
  assert.equal(s.k.holds(card), true);
  card.focus();
  s.pass(500);
  assert.equal(card.stopped, 0);
  field.focus();
  assert.equal(s.k.holds(card), false);
  card.hover = false;
  card.focus();
  s.pass(5);
  assert.equal(s.doc.activeElement, field, 'an old press doesn’t count');
  card.focus();
  card.says('press');
  s.key('b');
  s.pass(200);
  assert.equal(s.k.holds(card), false, 'typing on the desk ends it');
});

test('a press whose word comes late still counts, also by finger', () => {
  const s = stand(),
    field = s.node('INPUT'),
    card = s.frame('card');
  field.focus();
  card.focus();
  s.pass(20);
  assert.equal(s.doc.activeElement, field);
  card.says('press');
  s.pass(100);
  assert.equal(s.doc.activeElement, card);
  field.focus();
  card.focus();
  s.pass(20);
  card.says('press');
  s.pass(100);
  assert.deepEqual(
    [s.doc.activeElement === card, card.stopped],
    [true, 0],
    'and the first time wasn’t held against it',
  );
  const t = stand({ fingers: 5 }),
    other = t.frame('card'),
    was = t.node('INPUT');
  was.focus();
  other.focus();
  t.pass(20);
  assert.equal(t.doc.activeElement, other, 'the desk doesn’t hear where a finger is, so it waits a moment');
  t.pass(100);
  assert.equal(t.doc.activeElement, was);
});

test('presses on a card that hangs aren’t held against it, and takes are, by when they were', () => {
  const s = stand(),
    field = s.node('INPUT'),
    card = s.frame('card');
  card.hover = true;
  field.focus();
  card.hangs();
  for (let i = 0; i < 6; i++) {
    card.focus();
    s.pass(300);
    assert.equal(s.doc.activeElement, field, 'it doesn’t get the keyboard meanwhile');
    card.says('press');
  }
  card.wakes();
  s.pass(500);
  assert.deepEqual([card.stopped, card.ended], [0, 0]);
  s.key('a');
  card.hangs();
  for (let i = 0; i < 6; i++) {
    card.focus();
    s.pass(300);
  }
  assert.equal(card.stopped, 0, 'nobody knows yet');
  card.wakes();
  s.pass(500);
  assert.deepEqual([card.stopped, card.ended], [1, 0]);
});

test('two takes close together count, also when the answer to the second comes 9 seconds later', () => {
  const s = stand(),
    field = s.node('INPUT'),
    card = s.frame('card');
  field.focus();
  card.focus();
  s.pass(8000);
  card.hangs();
  card.focus();
  s.pass(5); // the desk sees it
  s.freeze(9000); // the desk hung too, so it isn't ended for its silence
  card.wakes();
  s.pass(100);
  assert.deepEqual([card.stopped, card.ended], [1, 0]);
  // Takes further apart don't, however close their answers are.
  const far = s.frame('card');
  far.focus();
  s.pass(11_000);
  far.focus();
  s.pass(100);
  assert.equal(far.stopped, 0);
});

test('a card that takes it and keeps itself busy is ended while it’s silent, without that blame', () => {
  const s = stand(),
    field = s.node('INPUT'),
    never = s.frame('card'),
    busy = s.frame('card');
  field.focus();
  never.hangs();
  never.focus();
  s.pass(1500);
  assert.equal(never.ended, 0);
  s.pass(700);
  assert.deepEqual([never.stopped, never.ended], [0, 1]);
  s.pass(5000);
  assert.equal(never.ended, 1, 'once');
  // Busy for 6 seconds five times over, as if nothing ended it: each time it would be.
  for (let i = 0; i < 5; i++) {
    busy.hangs();
    busy.focus();
    s.pass(6000);
    busy.wakes();
    s.pass(100);
  }
  assert.equal(busy.ended, 5);
  // The desk hung for as long: that says nothing of the card.
  const fine = s.frame('card');
  fine.hangs();
  fine.focus();
  s.pass(5); // the desk sees it
  s.freeze(20_000);
  fine.wakes();
  s.pass(3000);
  assert.deepEqual([fine.stopped, fine.ended], [0, 0]);
});

test('a card of a board in the background that takes it answers too, so it isn’t ended for silence', () => {
  const s = stand(),
    card = s.frame('card');
  s.node('INPUT').focus();
  card.closest = (q) => (q === '[inert]' ? card : null);
  card.focus();
  s.pass(3000);
  assert.deepEqual([card.stopped, card.ended], [0, 0]);
  card.focus();
  s.pass(100);
  assert.equal(card.stopped, 1);
});

test('Tab leads into a card, and from one card to the next', () => {
  const s = stand(),
    field = s.node('INPUT'),
    a = s.frame('card'),
    b = s.frame('card');
  field.focus();
  s.key('Tab');
  a.focus();
  s.pass(200);
  assert.equal(s.doc.activeElement, a);
  assert.equal(s.k.holds(a), true);
  a.says('tab');
  s.doc.activeElement = b;
  a.says('left');
  s.pass(200);
  assert.equal(s.k.holds(b), true);
  a.says('tab');
  s.doc.activeElement = a;
  s.pass(200);
  assert.equal(s.doc.activeElement, b, 'only the card that has it can hand it on');
  b.says('tab');
  b.says('in');
  s.doc.activeElement = a;
  s.pass(200);
  assert.equal(s.doc.activeElement, b, 'a Tab that stays in the card leads nowhere else');
  field.focus();
  s.key('Tab', { defaultPrevented: true });
  a.focus();
  s.pass(5);
  assert.equal(s.doc.activeElement, field, 'a Tab that indents leads nowhere');
  s.key('Tab', { isTrusted: false });
  s.pass(20_000);
  b.focus();
  s.pass(5);
  assert.equal(s.doc.activeElement, field);
});

test('one card can’t take it from another, and the desk can hand it on', () => {
  const s = stand(),
    a = s.frame('card'),
    b = s.frame('card');
  a.focus();
  a.says('press');
  s.pass(50);
  s.doc.activeElement = b;
  s.pass(100);
  assert.equal(s.doc.activeElement, a);
  assert.equal(s.k.holds(a), true);
  s.k.give(b);
  s.pass(500);
  assert.equal(s.k.holds(b), true);
  assert.equal(b.stopped, 0);
});

test('a card that only still has it when another is pressed took nothing, and isn’t stopped', () => {
  const s = stand(),
    font = s.frame('card'),
    drags = s.frame('card');
  // Pressing in a card that drags, and so keeps the browser from moving the keyboard, back and forth and not too fast.
  for (let i = 0; i < 5; i++) {
    font.focus();
    font.says('press');
    s.pass(1500);
    assert.equal(s.doc.activeElement, font);
    drags.says('press');
    s.pass(1500);
    assert.equal(s.doc.activeElement, drags, 'it goes to the pressed one');
  }
  assert.deepEqual([font.stopped, drags.stopped], [0, 0]);
  // Having had it is no excuse for taking it again.
  for (let i = 0; i < 2; i++) {
    s.doc.activeElement = font;
    s.pass(200);
    assert.equal(s.doc.activeElement, drags);
  }
  assert.equal(font.stopped, 1);
});

test('two presses the desk hears of at once, since it stutters, are held against neither card', () => {
  const s = stand(),
    first = s.frame('card'),
    next = s.frame('card');
  for (let i = 0; i < 6; i++) {
    first.says('press');
    s.doc.activeElement = first; // its press moved the keyboard, and the desk hasn't looked yet
    next.says('press');
    s.pass(200);
    assert.equal(s.doc.activeElement, next);
    s.doc.activeElement = s.body;
    s.pass(1200);
  }
  assert.deepEqual([first.stopped, first.ended, next.stopped, next.ended], [0, 0, 0, 0]);
  // One press excuses one, and not for long.
  for (let i = 0; i < 3; i++) {
    first.focus();
    s.pass(200);
  }
  assert.equal(first.stopped, 1);
});

test('a card that let go of it and takes it back at once is caught too', () => {
  const s = stand(),
    grabs = s.frame('card'),
    other = s.frame('card');
  grabs.focus();
  grabs.says('press');
  s.pass(500);
  for (let i = 0; i < 2; i++) {
    s.doc.activeElement = other;
    grabs.says('left');
    s.doc.activeElement = grabs;
    other.says('press');
    s.pass(200);
    assert.equal(s.doc.activeElement, other);
  }
  assert.equal(grabs.stopped, 1);
});

test('a mod never has it, a page only by a press, and an app of Hetu’s own always may', () => {
  const s = stand(),
    field = s.node('INPUT'),
    mod = s.frame('never'),
    page = s.frame('page'),
    app = s.node('IFRAME');
  field.focus();
  mod.hover = true;
  s.key('Tab');
  mod.focus();
  s.pass(5);
  assert.equal(s.doc.activeElement, field);
  s.key('a');
  page.hover = true;
  page.focus();
  s.pass(5);
  assert.equal(s.doc.activeElement, field, 'they are typing');
  s.pass(1500);
  page.focus();
  s.pass(300);
  assert.equal(s.doc.activeElement, page);
  field.focus();
  s.pass(1500);
  s.active.isActive = false;
  page.focus();
  s.pass(5);
  assert.equal(s.doc.activeElement, field, 'nobody pressed anything');
  app.focus();
  s.pass(500);
  assert.equal(s.doc.activeElement, app);
});

test('while a secret is typed the pages are gone, new ones too, and come back afterwards', async () => {
  const s = stand(),
    said = [],
    card = s.frame('card', {
      out: () => {
        said.push('out');
        card.remove();
      },
      back: () => said.push('back'),
    }),
    secret = s.node('INPUT', { secret: true }),
    save = s.node('BUTTON');
  secret.closest = () => ({ contains: (x) => x === secret || x === save });
  assert.equal(s.k.pauses(), true, 'so it can be said first');
  secret.focus();
  assert.deepEqual(said, ['out'], 'at once');
  assert.equal(s.k.pauses(), true);
  assert.equal(s.k.asking(), true);
  const late = s.frame('page');
  await null;
  assert.equal(late.isConnected, false);
  let clear = false;
  s.k.clear().then(() => {
    clear = true;
  });
  save.focus();
  s.pass(1000);
  assert.deepEqual(said, ['out'], 'still in its window');
  s.doc.activeElement = s.body;
  s.pass(1000);
  assert.equal(s.k.asking(), true);
  secret.shown = false;
  s.pass(400);
  assert.deepEqual(said, ['out', 'back']);
  assert.equal(s.k.asking(), false);
  await null;
  await null;
  assert.equal(clear, true);
  secret.shown = true;
  secret.focus();
  s.node('INPUT').focus();
  s.pass(400);
  assert.equal(s.k.asking(), false, 'they went on to something else');
});

test('a card of a board in the background never has it, whatever it says', () => {
  const s = stand(),
    field = s.node('INPUT'),
    card = s.frame('card');
  field.focus();
  card.says('press');
  card.focus();
  card.says('press');
  s.pass(50);
  assert.equal(s.k.holds(card), true);
  card.closest = (q) => (q === '[inert]' ? card : null);
  s.pass(200);
  assert.equal(s.k.holds(card), false, 'it’s taken back when its board is left');
  field.focus();
  s.pass(20_000);
  card.hover = true;
  card.focus();
  card.says('press');
  s.pass(300);
  assert.equal(s.doc.activeElement, field);
  assert.equal(s.k.holds(card), false);
});
