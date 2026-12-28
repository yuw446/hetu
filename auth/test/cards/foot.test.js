// The strip at a card's foot chooses the card (desk/cards/foot.js), and in a custom card's page the same (desk/custom/made-frame.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { FOOT, BUSY, onFoot } from '../../desk/cards/foot.js';
import { makeKeyboard } from '../../desk/settings/safe.js';
import { deskFile } from '../source.js';

test('a custom card’s page and Hetu’s own cards have the same rules', () => {
  const page = deskFile('made-frame.js');
  assert.ok(page.includes(`const FOOT = '${FOOT}', BUSY = '${BUSY}';`));
});

test('empty parts and words count, and nothing that has a use of its own', () => {
  const looks =
      (cursor = 'auto') =>
      () => ({ cursor }),
    part = (busy, inside = true) => {
      const it = { closest: (q) => (q === BUSY ? busy : bar) },
        bar = { contains: () => inside };
      return it;
    };
  assert.equal(onFoot(part(null), looks()), true);
  assert.equal(onFoot(part({}), looks()), false, 'a button');
  assert.equal(onFoot(part({}, false), looks()), true, 'what’s round the whole card is no control on the strip');
  assert.equal(onFoot(part(null), looks('pointer')), false, 'it says itself that it can be pressed');
  assert.equal(onFoot({ closest: () => null }, looks()), false, 'not on a foot');
  assert.equal(onFoot(null), false);
});

test('a card’s word of it counts only on the port of Hetu’s own script', () => {
  const port = {},
    said = [],
    frame = { closest: () => null, isConnected: true, matches: () => false };
  const k = makeKeyboard({
    win: { addEventListener() {}, focus() {} },
    doc: { addEventListener() {}, querySelectorAll: () => [], activeElement: null, hasFocus: () => true },
    later() {},
    every() {},
    end() {},
  });
  k.card(frame, { foot: (how) => said.push(how) });
  k.prove(frame, port);
  port.onmessage({ data: { foot: { typing: true } } });
  assert.deepEqual(said, [{ typing: true }]);
});
