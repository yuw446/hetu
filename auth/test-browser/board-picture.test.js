// An agent looks at a picture on a board (board_picture), and the open desk makes a large one smaller for it (desk/agents/shrinking.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import zlib from 'node:zlib';
import { openDesk } from './open.js';
import { until } from './use.js';

/** A PNG with noise in it, so it stays large: red on its left half and blue on its right, see-through along its lower edge. words: text in the file beside the picture. */
function png(w, h, words) {
  const rows = Buffer.alloc((w * 4 + 1) * h),
    noise = crypto.randomBytes(w * h);
  for (let y = 0, i = 0; y < h; y++) {
    i++;
    for (let x = 0; x < w; x++, i += 4) {
      rows[i + (x < w / 2 ? 0 : 2)] = 200 + (noise[y * w + x] % 40);
      rows[i + 3] = y < h * 0.9 ? 255 : 0;
    }
  }
  const part = (name, data) => {
    const b = Buffer.alloc(12 + data.length);
    b.writeUInt32BE(data.length);
    b.write(name, 4, 'latin1');
    data.copy(b, 8);
    b.writeUInt32BE(zlib.crc32(b.subarray(4, -4)), b.length - 4);
    return b;
  };
  const head = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 8, 6, 0, 0, 0]);
  head.writeUInt32BE(w);
  head.writeUInt32BE(h, 4);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    part('IHDR', head),
    part('tEXt', Buffer.from(`Comment\0${words}`, 'latin1')),
    part('IDAT', zlib.deflateSync(rows, { level: 1 })),
    part('IEND', Buffer.alloc(0)),
  ]);
}

test('an agent sees the picture in a File card, a large one made smaller by the open desk', async (t) => {
  const files = { [`${'1'.repeat(16)}`]: png(640, 360, 'At home'), [`${'2'.repeat(16)}`]: png(3200, 2000, 'At home') },
    notes = {
      small: `![small.png](/desk/files/${'1'.repeat(16)}/small.png#640x360)`,
      large: `![large.png](/desk/files/${'2'.repeat(16)}/large.png#3200x2000)`,
    };
  assert.ok(files['2'.repeat(16)].length > 3_500_000, 'too large to go as it is');
  const pieces = http.createServer((req, res) => {
    const [, kind, id] = /^\/desk\/(notes|files)\/(\w+)/.exec(req.url) || [],
      body =
        kind === 'notes'
          ? notes[id] && JSON.stringify({ note: { id, title: id, body: notes[id], version: 1, tags: [] } })
          : files[id];
    res.writeHead(body ? 200 : 404, {
      'content-type': kind === 'files' ? 'image/png' : 'application/json',
      ...(body ? { 'content-length': Buffer.byteLength(body) } : {}),
    });
    res.end(body || '{}');
  });
  await new Promise((r) => {
    pieces.listen(0, '127.0.0.1', r);
  });
  t.after(() => {
    pieces.closeAllConnections();
    pieces.close();
  });
  const pane = (id, x) => ({ id, app: 'file', piece: id, file: 'image', title: `${id}.png`, x, y: 0, w: 408, h: 336 }),
    { page, errors, agent } = await openDesk(
      t,
      [['pics', 'Pictures', { panes: [pane('small', 0), pane('large', 480)] }]],
      {
        ai: true,
        pieces: `http://127.0.0.1:${pieces.address().port}`,
      },
    );
  const small = await agent('board_picture', { card: 'small' });
  assert.deepEqual(small.picture, { name: 'small.png', width: 640, height: 360 }, small.message);
  assert.match(small.pictures[0], /^data:image\/png/);
  assert.equal(Buffer.from(small.pictures[0].split(',')[1], 'base64').includes('At home'), false);

  const large = await until(
    'the open desk makes it smaller',
    () => agent('board_picture', { card: 'large' }),
    (r) => r.pictures,
    30_000,
  );
  assert.deepEqual(large.picture, { name: 'large.png', width: 1568, height: 980, made_smaller: true });
  // It's the same picture: red, blue, and white where nothing was.
  const seen = await page.evaluate(async (src) => {
    const im = Object.assign(new Image(), { src });
    await im.decode();
    const c = Object.assign(document.createElement('canvas'), { width: im.width, height: im.height }),
      g = c.getContext('2d');
    g.drawImage(im, 0, 0);
    return [
      [300, 400],
      [1300, 400],
      [300, 960],
    ].map(([x, y]) => [...g.getImageData(x, y, 1, 1).data].slice(0, 3).map((n) => Math.round(n / 85)));
  }, large.pictures[0]);
  assert.deepEqual(seen, [
    [3, 0, 0],
    [0, 0, 3],
    [3, 3, 3],
  ]);
  await page.close();
  assert.deepEqual(errors, []);
});
