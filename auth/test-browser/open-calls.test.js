// The stable calls in an open card that the desk runs itself (desk/basics/host-calls.js), on a page with the desk's own files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';

test('an open card’s calls do in the desk what they do in a sealed page', async (t) => {
  const { page, errors } = await openDesk(t, [['own', 'Own', { panes: [] }]], {}),
    got = await page.evaluate(async () => {
      const { makeHost } = await import('/desk/basics/host.js'),
        { calledHere } = await import('/desk/basics/called.js'),
        wait = (ms) => new Promise((done) => setTimeout(done, ms)),
        out = { problems: [], back: 0, hand: [] },
        came = {},
        p = { id: 'c', app: 'slider' },
        el = (tag, { class: c = '' } = {}) => Object.assign(document.createElement(tag), { className: c }),
        host = makeHost(
          {
            el,
            driven: () => ({ show: (e, id, inlet) => (out.shown = inlet) }),
            broke: (e) => out.problems.push(e.message),
          },
          {
            pane: () => p,
            save() {},
            numberInto: (id, inlet) => came[inlet] ?? null,
            endsInto: () => ({ low: 0, high: 10 }),
          },
        ),
        run = (hetu, document) => {
          const speed = document.querySelector('input');
          speed.oninput = () => out.hand.push(speed.value);
          out.sdk = hetu.sdk;
          out.seen = () => hetu.seen;
          hetu.whenSeen(() => out.back++);
          hetu.name('  Rain\n<b>');
          hetu.control('speed', { label: 'Speed', el: 'input' });
          hetu.control('own', { set: (n) => (out.own = n) });
          hetu.control('Not one', { el: 'input' });
          hetu.control('press', { el: 'button' });
          hetu.display('face', { el: 'canvas' });
          hetu.display('none', { el: '.nowhere' });
          const x = document.querySelector('canvas').getContext('2d');
          hetu.notes(x, [{ from: 0, to: 20, at: 5, colour: '#f00', strength: 1, now: true }]);
          out.drew = x.getImageData(0, 0, 30, 10).data.some(Boolean);
          hetu.item((it) => (out.item = it));
          hetu.draw(() => (out.data = true));
          hetu.tell({ any: 1 });
          hetu.size({ width: 300, height: 200 });
          hetu.photo(null);
          hetu.fetch('https://api.example.com/').catch((e) => (out.refused = e.message));
        },
        code = {
          look: 'card-root',
          markup:
            '<input type="range" min="0" max="100" value="30"><button>Go</button><canvas width="30" height="10"></canvas>',
          run,
        },
        root = host.view(p, code);
      root.style.cssText = 'position:fixed;left:0;top:0;width:200px;height:100px;z-index:9';
      document.body.append(root);
      await wait(400);
      out.name = calledHere('c');
      out.sees = [out.seen()];
      root.hidden = true;
      root.style.display = 'none';
      await wait(100);
      out.sees.push(out.seen());
      root.style.display = '';
      root.hidden = false;
      await wait(100);
      out.sees.push(out.seen());
      const at = () => root.querySelector('input').value;
      came['at-speed'] = 5;
      came['at-own'] = 10;
      host.tick('c');
      host.tick('c');
      out.moved = [at(), out.own];
      delete came['at-speed'];
      delete came['at-own'];
      host.tick('c');
      out.after = [at(), out.own];
      out.socket = root.querySelector('input').dataset.control;
      host.keep(new Set());
      out.gone = calledHere('c');
      root.remove();
      delete out.seen;
      return out;
    });
  assert.equal(got.sdk, 1);
  assert.equal(got.name, 'Rain b');
  assert.equal(got.gone, '');
  assert.deepEqual([got.sees, got.back], [[true, false, true], 1]);
  assert.deepEqual(
    [got.moved, got.after],
    [
      ['50', 1],
      ['30', null],
    ],
    'a cord moves it, and it goes back to where the hand had it',
  );
  assert.deepEqual(got.hand, ['50', '30'], 'once for each change');
  assert.deepEqual([got.socket, got.shown], ['at-speed', 'at-speed']);
  assert.deepEqual([got.drew, got.item, got.data], [true, null, undefined]);
  assert.match(got.refused, /isn’t in this artifact’s hosts/);
  assert.deepEqual(
    got.problems.map((x) => /"(.*?)"/.exec(x)[1]),
    ['Not one', 'press', 'none'],
  );
  assert.deepEqual(errors, []);
});
