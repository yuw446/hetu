// Safe mode: what it takes for code to run in a browser where it's on (desk/settings/safe.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSafe, canAsk, openToAll } from '../../desk/settings/safe.js';
import { ahead, readsFrom } from '../../desk/agents/uses.js';
import { deskFile } from '../source.js';

const store = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};
const boot = (o = {}) => {
  const disk = store(),
    tab = store(),
    clock = { at: 1e12 };
  return {
    clock,
    disk,
    tab,
    open: (more = {}) =>
      makeSafe({ disk: () => disk, tab: () => tab, address: () => false, now: () => clock.at, ...o, ...more }),
  };
};

test('off, nothing asks; on, everything does, from the next load', () => {
  const w = boot(),
    a = w.open();
  assert.equal(a.on(), false);
  assert.equal(a.may('p-1', { code: 'x', reach: ['p-2'] }), true);
  a.set(true);
  assert.equal(a.on(), false, 'what runs already ran');
  const b = w.open();
  assert.equal(b.on(), true);
  assert.equal(b.may('p-1'), false);
  b.set(false);
  assert.equal(w.open().on(), false);
});
test('the address turns it on before anything is kept, and it stays on without it', () => {
  const w = boot();
  assert.equal(w.open({ address: () => true }).on(), true);
  assert.equal(w.open().on(), true);
  const shut = () => {
      throw new Error('blocked');
    },
    s = makeSafe({ disk: shut, tab: shut, address: () => true });
  assert.equal(s.on(), true);
  s.agree('p-1', { code: 'x' });
  assert.equal(s.may('p-1', { code: 'x' }), true);
  assert.equal(s.may('p-2', { code: 'x' }), false);
});
test('a yes is for one card, its code and its cords, in this tab, for 12 hours', () => {
  const w = boot();
  w.open().set(true);
  const s = w.open(),
    was = { code: 'v1', reach: ['mic', 'out>ai run'], name: 'Water' };
  s.agree('p-1', was);
  assert.equal(s.may('p-1', was), true);
  assert.equal(s.may('p-1', { ...was, reach: ['mic'] }), true, 'less is fine');
  assert.equal(s.may('p-2', was), false);
  assert.equal(s.may('p-1', { ...was, code: 'v2' }), false);
  assert.equal(s.may('p-1', { ...was, reach: [...was.reach, 'note'] }), false);
  assert.equal(w.open().may('p-1', was), true, 'after a reload');
  assert.equal(w.open({ tab: store }).may('p-1', was), false, 'in another tab');
  assert.deepEqual(s.names(), ['Water']);
  w.clock.at += 12 * 3600_000;
  assert.equal(s.may('p-1', was), false);
  assert.deepEqual(s.names(), []);
  s.agree('p-1', was);
  s.clear();
  assert.equal(s.may('p-1', was), false);
});
test('something odd in the tab’s store lets nothing run', () => {
  for (const x of ['[]', 'null', '{', '{"p-1":null}', '{"p-1":{"code":"v1","reach":[]}}']) {
    const tab = store();
    tab.setItem('hetu-safe-yes', x);
    assert.equal(makeSafe({ disk: store, tab: () => tab, address: () => true }).may('p-1', { code: 'v1' }), false, x);
  }
});
test('a tab already open notices the switch, and not where nothing can be kept', () => {
  const w = boot(),
    a = w.open(),
    b = w.open();
  assert.equal(b.turned(), false);
  a.set(true);
  assert.equal(b.turned(), true);
  const c = w.open();
  assert.equal(c.turned(), false);
  a.set(false);
  assert.equal(c.turned(), true);
  const full = {
      getItem: () => null,
      setItem: () => {
        throw new Error('full');
      },
      removeItem() {},
    },
    s = makeSafe({ disk: () => full, tab: store, address: () => true });
  assert.equal(s.on(), true);
  assert.equal(s.turned(), false, 'or it would load again without safe mode');
});
test('what a card leads on to is followed all the way, round a loop too', () => {
  const pane = (id, app) => ({ id, app }),
    cord = (from, to) => ({ from, out: 'out', to, in: 'in' });
  const l = {
    v: 1,
    panes: [pane('a', 'made'), pane('b', 'ai'), pane('c', 'send'), pane('d', 'note')],
    cables: [cord('a', 'b'), cord('b', 'c'), cord('b', 'a')],
  };
  assert.deepEqual(
    ahead([{ id: 'x', layout: l }], 'a')
      .map((x) => x.pane.id)
      .sort(),
    ['a', 'b', 'c'],
  );
});
test('items from Invento count as something of hers that reaches a card, also by way of another card', () => {
  const l = {
    v: 1,
    panes: [
      { id: 'one', app: 'item' },
      { id: 'list', app: 'items' },
      { id: 'ai', app: 'ai' },
      { id: 'w', app: 'made' },
    ],
    cables: [
      { from: 'one', out: 'text', to: 'w', in: 'a' },
      { from: 'list', out: 'text', to: 'ai', in: 'text' },
      { from: 'ai', out: 'text', to: 'w', in: 'b' },
    ],
  };
  assert.deepEqual(readsFrom(l, 'w'), ['ai', 'list', 'one']);
});
test('a stopped card names every site it can ask, and says plainly when any site is open', () => {
  const free = { host: 'a.example', ok: true, bare: true, own: false };
  assert.equal(canAsk([free], 'any'), 'a.example, at once, for reading: Settings lets cards read from any site');
  assert.equal(
    canAsk([free, { ...free, host: 'b.example' }], 'list'),
    'a.example, b.example, at once, for reading: it’s open to all cards in Settings',
  );
  assert.equal(
    canAsk(
      [
        { host: 'a.example', ok: false, ask: true },
        { host: 'b.example', ok: false },
        { ...free, host: 'c.example', own: true },
        { host: 'd.example', ok: true, key: {} },
        { host: 'e.example', ok: false, blocked: true },
      ],
      'each',
    ),
    'a.example, if you allow it. b.example, with a key you allow. c.example, at once: you allowed it. d.example, at once: you allowed its key. e.example, blocked in Settings',
  );
  assert.equal(canAsk([]), '');
});
test('a yes ends when Settings opens a site to all cards, and not for a yes on the card itself', () => {
  const w = boot();
  w.open().set(true);
  const s = w.open(),
    at = (x) => ({ code: 'v1', reach: openToAll([{ host: 'a.example', ...x }]) });
  s.agree('p-1', at({ ok: false, ask: true }));
  assert.equal(s.may('p-1', at({ ok: true, bare: true, own: true })), true);
  assert.equal(s.may('p-1', at({ ok: true, key: {} })), true);
  assert.equal(s.may('p-1', at({ ok: true, bare: true, own: false })), false);
});
test('opening a site to all cards on a card adds that to its yes, and nothing that came meanwhile', () => {
  const w = boot();
  w.open().set(true);
  const s = w.open(),
    was = { code: 'v1', reach: ['note'] };
  s.agree('p-1', was);
  w.clock.at += 11 * 3600_000;
  s.widen('p-1', { code: 'v1', more: ['=a.example'] });
  assert.equal(s.may('p-1', { code: 'v1', reach: ['note', '=a.example'] }), true);
  assert.equal(s.may('p-1', { code: 'v1', reach: ['note', '=a.example', 'feedback'] }), false);
  assert.equal(s.may('p-1', { code: 'v1', reach: ['=b.example'] }), false);
  s.widen('p-1', { code: 'v2', more: ['x'] });
  assert.equal(s.may('p-1', { code: 'v2' }), false, 'no yes for new code');
  s.widen('p-2', { code: 'v1', more: ['x'] });
  assert.equal(s.may('p-2', { code: 'v1' }), false);
  w.clock.at += 3600_000;
  assert.equal(s.may('p-1', was), false, 'and it lasts no longer');
});
test('a PDF or a 3D model waits for a press, for that very file, before its viewer is made', () => {
  const w = boot();
  w.open().set(true);
  const s = w.open(),
    at = (id) => ({ code: `/desk/files/${id}/Plan.pdf` });
  s.agree('file p-1', { ...at('aa'), name: 'Plan.pdf' });
  assert.equal(s.may('file p-1', at('aa')), true);
  assert.equal(s.may('file p-1', at('bb')), false, 'another version');
  assert.equal(s.may('file p-2', at('aa')), false, 'another card');
  const card = deskFile('file.js'),
    gate = card.indexOf('if (!safe.may(`file ${p.id}`, { code: url })) return'),
    frame = card.indexOf("el('iframe'");
  assert.ok(gate > 0 && frame > gate, 'the card asks before it makes the viewer');
  assert.equal(card.split("el('iframe'").length, 2, 'the only viewer in the card');
});
