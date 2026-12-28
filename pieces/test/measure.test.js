import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { measure } from '../src/measure.js';

const u16 = (n) => {
    const b = Buffer.alloc(2);
    b.writeUInt16BE(n);
    return b;
  },
  u32 = (n) => {
    const b = Buffer.alloc(4);
    b.writeInt32BE(n | 0);
    return b;
  };
const box = (kind, ...in_) => {
  const body = Buffer.concat(in_);
  return Buffer.concat([u32(body.length + 8), Buffer.from(kind), body]);
};
const mvhd = (scale, long) => box('mvhd', u32(0), u32(0), u32(0), u32(scale), u32(long), Buffer.alloc(80));
const tkhd = (w, h, turned = false) =>
  box(
    'tkhd',
    Buffer.alloc(40),
    ...(turned ? [0, 65536, 0, -65536, 0, 0, 0, 0, 0x40000000] : [65536, 0, 0, 0, 65536, 0, 0, 0, 0x40000000]).map(u32),
    u32(w * 65536),
    u32(h * 65536),
  );
const movie = (...tracks) =>
  Buffer.concat([
    box('ftyp', Buffer.from('isom')),
    box('mdat', Buffer.alloc(5000)),
    box('moov', mvhd(1000, 26700), ...tracks.map((t) => box('trak', t))),
  ]);
const exif = (way) => {
  const t = Buffer.concat([
    Buffer.from('Exif\0\0MM\0*'),
    u32(8),
    u16(1),
    u16(0x0112),
    u16(3),
    u32(1),
    u16(way),
    u16(0),
    u32(0),
  ]);
  return Buffer.concat([Buffer.from([0xff, 0xe1]), u16(t.length + 2), t]);
};
const jpeg = (w, h, ...more) =>
  Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    ...more,
    Buffer.from([0xff, 0xc0, 0, 17, 8]),
    u16(h),
    u16(w),
    Buffer.alloc(20),
  ]);

test('how large a picture or video shows, and how long it is, from its head', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'measure-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const of = (bytes, type) => {
    writeFileSync(join(dir, 'f'), bytes);
    return measure(join(dir, 'f'), type);
  };
  const png = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n\0\0\0\rIHDR', 'latin1'), u32(640), u32(480)]);
  assert.deepEqual(of(png, 'image/png'), { w: 640, h: 480 });
  assert.deepEqual(of(Buffer.from('GIF89a\x10\0\x08\0', 'latin1'), 'image/gif'), { w: 16, h: 8 });
  assert.deepEqual(of(jpeg(1400, 744), 'image/jpeg'), { w: 1400, h: 744 });
  assert.deepEqual(of(jpeg(4000, 3000, exif(1)), 'image/jpeg'), { w: 4000, h: 3000 });
  assert.deepEqual(of(jpeg(4000, 3000, exif(6)), 'image/jpeg'), { w: 3000, h: 4000 }, 'held upright');
  assert.deepEqual(
    of(movie(tkhd(0, 0), tkhd(858, 662)), 'video/mp4'),
    { w: 858, h: 662, n: 27 },
    'the sound’s track has no size',
  );
  assert.deepEqual(of(movie(tkhd(1920, 1080, true)), 'video/quicktime'), { w: 1080, h: 1920, n: 27 });
  assert.deepEqual(of(movie(tkhd(0, 0)), 'audio/mp4'), { n: 27 });
  // What can't be followed says nothing, and never takes long.
  for (const [bytes, type] of [
    [png.subarray(0, 18), 'image/png'],
    [jpeg(5, 5).subarray(0, 8), 'image/jpeg'],
    [Buffer.alloc(0), 'image/gif'],
    [Buffer.alloc(9e5, 0xff), 'image/jpeg'],
    [png, 'image/avif'],
    [png, null],
    [Buffer.concat([u32(0x7fffffff), Buffer.from('moov')]), 'video/mp4'],
    [Buffer.alloc(9e5), 'video/mp4'],
    [box('moov', u32(4), Buffer.from('trak')), 'video/mp4'],
    [box('moov', mvhd(0, 5)), 'video/mp4'],
  ])
    assert.deepEqual(of(bytes, type), {});
});
