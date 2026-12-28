// One custom card can't hand another anything past the cords: a card's page hears only the desk and itself (made-frame.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const whole = fs.readFileSync(new URL('../../desk/custom/made-frame.js', import.meta.url), 'utf8');
const part = whole.slice(
  whole.search(/ {2}const desk = parent,\s+onlyDesk/),
  whole.indexOf('  // The page may reach no address'),
);

/** A page with only what those lines need: listeners in order, and a document whose open() takes them all away, as a browser's does. */
function page() {
  let hears = [];
  const desk = {},
    window = {
      addEventListener: (type, fn, first) => {
        if (!hears.some((h) => h.type === type && h.fn === fn)) hears.push({ type, fn, first: !!first });
      },
    };
  class Document {
    open() {
      hears = [];
    }
    write() {
      if (!this.opened) {
        this.opened = true;
        this.open();
      }
    }
    writeln() {
      this.write();
    }
  }
  vm.runInNewContext(`(() => { ${part} })();`, { window, parent: desk, Document });
  const send = (source, { type = 'message', isTrusted = true } = {}) => {
    let on = true;
    const e = {
      type,
      source,
      isTrusted,
      stopImmediatePropagation: () => {
        on = false;
      },
    };
    for (const h of hears) if (on && h.type === type) h.fn(e);
  };
  return { window, desk, document: new Document(), Document, send };
}

test('a message from another card reaches nothing, and the desk’s and its own do', () => {
  const p = page(),
    got = [];
  p.window.addEventListener('message', (e) => got.push(e.source), true);
  p.send({});
  p.send(null);
  p.send({}, { type: 'messageerror' });
  assert.deepEqual(got, []);
  p.send(p.desk);
  p.send(p.window);
  p.send(null, { isTrusted: false });
  assert.deepEqual(got, [p.desk, p.window, null], 'and one its own code made up');
});
test('writing the page anew doesn’t open the way', () => {
  for (const how of ['open', 'write', 'writeln']) {
    const p = page(),
      got = [];
    p.document[how]('<p>');
    p.window.addEventListener('message', (e) => got.push(e.source), true);
    p.send({});
    assert.deepEqual(got, [], how);
    p.send(p.desk);
    assert.equal(got.length, 1, how);
    assert.throws(
      () => {
        'use strict';
        Object.defineProperty(p.Document.prototype, how, { value() {} });
      },
      TypeError,
      how,
    );
  }
});
