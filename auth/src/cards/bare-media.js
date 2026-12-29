// A video's or a sound's file with nothing in it but the video or sound, for one that goes to people outside Hetu, as bare.js does for pictures. A phone writes into it where and when it was
// filmed, and with which camera: in the file's head, and as a track of its own beside the picture. Programs write names, and the words a clip was made from.
//   - Only the parts that are known to be needed to play it stay. All others are filled with zeros, of the same length, so that nothing in the file moves.
//   - Of the data only what belongs to a track of picture or sound stays.
//   - What can't be followed isn't let through: null.
const text = (b, at, n = 4) => b.toString('latin1', at, at + n);

// ---------- MP4 and QuickTime: boxes in boxes ----------
const HOLDS = {
  '': ['ftyp', 'moov', 'mdat', 'free', 'skip', 'wide'],
  moov: ['mvhd', 'trak'],
  trak: ['tkhd', 'edts', 'mdia'],
  edts: ['elst'],
  mdia: ['mdhd', 'hdlr', 'minf'],
  minf: ['vmhd', 'smhd', 'hdlr', 'dinf', 'stbl'],
  dinf: ['dref'],
  stbl: ['stsd', 'stts', 'stss', 'stps', 'ctts', 'cslg', 'stsc', 'stsz', 'stco', 'co64', 'sgpd', 'sbgp', 'sdtp'],
};
const BRANCHES = new Set(Object.keys(HOLDS)),
  DATED = new Set(['mvhd', 'tkhd', 'mdhd']),
  PLAYED = new Set(['vide', 'soun']),
  MOST_BOXES = 5000;
class Strange extends Error {}

function boxes(b, from, to) {
  const all = [];
  for (let at = from; at + 8 <= to;) {
    let size = b.readUInt32BE(at),
      head = 8;
    if (size === 1) {
      if (at + 16 > to) throw new Strange();
      size = Number(b.readBigUInt64BE(at + 8));
      head = 16;
    } else if (size === 0) size = to - at;
    if (size < head || at + size > to || all.length > MOST_BOXES) throw new Strange();
    all.push({ name: text(b, at + 4), at, from: at + head, to: at + size });
    at += size;
  }
  return all;
}
const inside = (b, box, name) => boxes(b, box.from, box.to).find((x) => x.name === name);
function blank(b, box) {
  b.write('free', box.at + 4, 'latin1');
  b.fill(0, box.from, box.to);
}
/** Where a track's picture or sound is in the file: [[from, to]]. */
function stretches(b, table) {
  const part = (name) => inside(b, table, name),
    sizes = part('stsz'),
    runs = part('stsc'),
    wide = part('co64'),
    at = wide || part('stco');
  if (!sizes || !runs || !at) throw new Strange();
  const each = b.readUInt32BE(sizes.from + 4),
    samples = b.readUInt32BE(sizes.from + 8),
    chunks = b.readUInt32BE(at.from + 4),
    rows = b.readUInt32BE(runs.from + 4);
  // Sound that isn't packed says a size of 1 and means something else by it.
  if (each === 1 || (samples && !rows) || (!each && sizes.from + 12 + samples * 4 > sizes.to)) throw new Strange();
  if (at.from + 8 + chunks * (wide ? 8 : 4) > at.to || runs.from + 8 + rows * 12 > runs.to) throw new Strange();
  const out = [];
  let row = 0,
    sample = 0;
  for (let c = 0; c < chunks && sample < samples; c++) {
    while (row + 1 < rows && b.readUInt32BE(runs.from + 8 + (row + 1) * 12) <= c + 1) row++;
    const n = Math.min(b.readUInt32BE(runs.from + 12 + row * 12), samples - sample),
      from = wide ? Number(b.readBigUInt64BE(at.from + 8 + c * 8)) : b.readUInt32BE(at.from + 8 + c * 4);
    let size = each * n;
    if (!each) for (let i = 0; i < n; i++) size += b.readUInt32BE(sizes.from + 12 + (sample + i) * 4);
    sample += n;
    out.push([from, from + size]);
  }
  return out;
}
function movie(b) {
  const kept = [];
  let shows = false;
  function walk(from, to, name) {
    for (const x of boxes(b, from, to)) {
      if (['moof', 'mvex'].includes(x.name)) throw new Strange(); // in pieces, as for streaming
      if (!HOLDS[name].includes(x.name)) {
        blank(b, x);
        continue;
      }
      if (x.name === 'trak') {
        const media = inside(b, x, 'mdia'),
          says = media && inside(b, media, 'hdlr'),
          kind = says ? text(b, says.from + 8) : '';
        if (!PLAYED.has(kind)) {
          blank(b, x);
          continue;
        }
        shows ||= kind === 'vide';
        const more = inside(b, media, 'minf'),
          table = more && inside(b, more, 'stbl');
        if (!table) throw new Strange();
        kept.push(...stretches(b, table));
      }
      if (DATED.has(x.name)) b.fill(0, x.from + 4, x.from + (b[x.from] === 1 ? 20 : 12));
      if (x.name === 'hdlr') b.fill(0, Math.min(x.to, x.from + 12), x.to); // whose program wrote it
      if (['free', 'skip', 'wide'].includes(x.name)) b.fill(0, x.from, x.to);
      if (x.name === 'dref' && x.to - x.from !== 8 + 12 * b.readUInt32BE(x.from + 4)) throw new Strange(); // it names another file
      if (BRANCHES.has(x.name)) walk(x.from, x.to, x.name);
    }
  }
  walk(0, b.length, '');
  if (!kept.length) return null;
  kept.sort((a, z) => a[0] - z[0]);
  for (const x of boxes(b, 0, b.length).filter((y) => y.name === 'mdat')) {
    let at = x.from;
    for (const [from, to] of kept) {
      if (to <= at) continue;
      if (from >= x.to) break;
      if (from > at) b.fill(0, at, from);
      at = to;
    }
    if (at < x.to) b.fill(0, at, x.to);
  }
  return { bytes: b, type: shows ? 'video/mp4' : 'audio/mp4' };
}

// ---------- sound alone ----------
function mp3(b) {
  let from = 0,
    to = b.length;
  while (text(b, from, 3) === 'ID3' && from + 10 < to) {
    const n = [6, 7, 8, 9].reduce((sum, i) => sum * 128 + (b[from + i] & 0x7f), 0);
    from += 10 + n + (b[from + 5] & 0x10 ? 10 : 0);
  }
  while (from < to && b[from] === 0) from++;
  if (text(b, to - 128, 3) === 'TAG') to -= 128;
  if (to - from > 32 && text(b, to - 32, 8) === 'APETAGEX') to -= b.readUInt32LE(to - 20) + 32;
  return to - from > 100 && b[from] === 0xff && (b[from + 1] & 0xe0) === 0xe0
    ? { bytes: b.subarray(from, to), type: 'audio/mpeg' }
    : null;
}
function wav(b) {
  let to = 12; // what stays moves to the front, where it lies: a large one isn't in memory twice
  for (let at = 12; at + 8 <= b.length;) {
    const name = text(b, at),
      size = Math.min(b.length - at, 8 + b.readUInt32LE(at + 4)),
      odd = size % 2;
    if (['fmt ', 'fact', 'data'].includes(name)) {
      b.copyWithin(to, at, at + size);
      to += size;
      if (odd && to < b.length) b[to++] = 0;
    }
    at += size + odd;
  }
  if (to === 12) return null;
  b.writeUInt32LE(to - 8, 4);
  return { bytes: b.subarray(0, to), type: 'audio/wav' };
}

/** { bytes, type } of a video or a sound without anything else, or null when it can't be read as one. It's changed where it lies. */
export function bareMedia(b) {
  try {
    if (b.length < 100) return null;
    if (text(b, 4) === 'ftyp') return movie(b);
    if (text(b, 0) === 'RIFF' && text(b, 8) === 'WAVE') return wav(b);
    return mp3(b);
  } catch (x) {
    if (x instanceof Strange || x instanceof RangeError) return null;
    throw x;
  }
}
