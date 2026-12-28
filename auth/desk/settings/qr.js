// A QR code as the squares to draw, for an address of Hetu's own (src/people/codes.js), drawn in the browser. Bytes, with error correction M (15% of it may be lost), and the
// sizes 1 to 6, which hold up to 106 characters. ISO/IEC 18004.

// By version: how many correction bytes each block has, how many blocks, the data bytes in each, and the middle of the small square.
const SIZES = [
  null,
  [10, 1, 16, 0],
  [16, 1, 28, 18],
  [26, 1, 44, 22],
  [18, 2, 32, 26],
  [24, 2, 43, 30],
  [16, 4, 27, 34],
];

const EXP = [],
  LOG = [];
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x;
  LOG[x] = i;
  x = x & 128 ? (x << 1) ^ 0x11d : x << 1;
}
const times = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);

/** The correction bytes of one block (Reed-Solomon). */
function correction(data, n) {
  let by = [1];
  for (let i = 0; i < n; i++) {
    const next = new Array(by.length + 1).fill(0);
    by.forEach((c, j) => {
      next[j] ^= c;
      next[j + 1] ^= times(c, EXP[i]);
    });
    by = next;
  }
  const rest = [...data, ...new Array(n).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const c = rest[i];
    by.forEach((b, j) => (rest[i + j] ^= times(b, c)));
  }
  return rest.slice(data.length);
}

/** All bytes, data then correction, a byte of each block in turn. */
function bytesOf(text, [ec, blocks, each]) {
  const bytes = new TextEncoder().encode(text),
    room = blocks * each;
  let bits = `0100${bytes.length.toString(2).padStart(8, '0')}`;
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  bits += '0'.repeat(Math.min(4, room * 8 - bits.length));
  bits += '0'.repeat((8 - (bits.length % 8)) % 8);
  const data = bits.match(/.{8}/g).map((b) => Number.parseInt(b, 2));
  for (let i = 0; data.length < room; i++) data.push(i % 2 ? 0x11 : 0xec);
  const parts = Array.from({ length: blocks }, (_, i) => data.slice(i * each, (i + 1) * each)),
    fixes = parts.map((p) => correction(p, ec)),
    out = [];
  for (let i = 0; i < each; i++) for (const p of parts) out.push(p[i]);
  for (let i = 0; i < ec; i++) for (const f of fixes) out.push(f[i]);
  return out;
}

const MASKS = [
  (y, x) => (y + x) % 2 === 0,
  (y) => y % 2 === 0,
  (y, x) => x % 3 === 0,
  (y, x) => (y + x) % 3 === 0,
  (y, x) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0,
  (y, x) => ((y * x) % 2) + ((y * x) % 3) === 0,
  (y, x) => (((y * x) % 2) + ((y * x) % 3)) % 2 === 0,
  (y, x) => (((y + x) % 2) + ((y * x) % 3)) % 2 === 0,
];

/** How hard a drawing is to read: long runs, blocks of one colour, what looks like a corner, and too much of one colour. */
function hardness(m) {
  const n = m.length;
  let sum = 0,
    dark = 0;
  for (const line of [...m, ...m.map((_, x) => m.map((row) => row[x]))]) {
    const s = line.map(Number).join('');
    for (const run of s.match(/0{5,}|1{5,}/g) || []) sum += run.length - 2;
    for (const corner of ['10111010000', '00001011101'])
      for (let i = s.indexOf(corner); i >= 0; i = s.indexOf(corner, i + 1)) sum += 40;
  }
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      dark += m[y][x];
      if (y && x && m[y][x] === m[y - 1][x] && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x - 1]) sum += 3;
    }
  return sum + Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10;
}

/** Rows of 0 and 1, where 1 is dark, without the empty edge that has to go round it. */
export function qrOf(text) {
  const long = new TextEncoder().encode(text).length,
    version = SIZES.findIndex((s) => s && s[1] * s[2] - 2 >= long);
  if (version < 0) throw new Error('That’s too long for a QR code.');
  const size = SIZES[version],
    n = 17 + 4 * version,
    m = Array.from({ length: n }, () => new Array(n).fill(null));
  const put = (y, x, dark) => {
    if (y >= 0 && x >= 0 && y < n && x < n) m[y][x] = dark ? 1 : 0;
  };
  for (const [top, left] of [
    [0, 0],
    [0, n - 7],
    [n - 7, 0],
  ])
    for (let y = -1; y < 8; y++)
      for (let x = -1; x < 8; x++) {
        const far = Math.max(Math.abs(y - 3), Math.abs(x - 3));
        put(top + y, left + x, far !== 2 && far < 4);
      }
  if (size[3])
    for (let y = -2; y < 3; y++)
      for (let x = -2; x < 3; x++) put(size[3] + y, size[3] + x, Math.max(Math.abs(y), Math.abs(x)) !== 1);
  for (let i = 8; i < n - 8; i++) {
    put(6, i, i % 2 === 0);
    put(i, 6, i % 2 === 0);
  }
  /** Which mask it has, written twice beside the corners. */
  const format = (m, mask) => {
    let rest = mask << 10; // the two bits before the mask are 00, for M
    for (let i = 14; i > 9; i--) if (rest & (1 << i)) rest ^= 0x537 << (i - 10);
    const bits = ((mask << 10) | rest) ^ 0x5412,
      bit = (i) => (bits >> i) & 1;
    for (let i = 0; i < 6; i++) m[i][8] = bit(i);
    m[7][8] = bit(6);
    m[8][8] = bit(7);
    m[8][7] = bit(8);
    for (let i = 9; i < 15; i++) m[8][14 - i] = bit(i);
    for (let i = 0; i < 8; i++) m[8][n - 1 - i] = bit(i);
    for (let i = 8; i < 15; i++) m[n - 15 + i][8] = bit(i);
    m[n - 8][8] = 1;
  };
  format(m, 0); // keeps its place free of data
  const bits = bytesOf(text, size)
      .map((b) => b.toString(2).padStart(8, '0'))
      .join(''),
    places = [];
  for (let right = n - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right--; // the dotted line
    for (let i = 0; i < n; i++)
      for (const x of [right, right - 1]) {
        const y = up ? n - 1 - i : i;
        if (m[y][x] === null) places.push([y, x]);
      }
  }
  let best = null;
  MASKS.forEach((flips, mask) => {
    const one = m.map((row) => [...row]);
    places.forEach(([y, x], i) => (one[y][x] = Number(bits[i] || 0) ^ Number(flips(y, x))));
    format(one, mask);
    const hard = hardness(one);
    if (!best || hard < best.hard) best = { hard, one };
  });
  return best.one;
}

/** As a picture for a page: black on white whatever the theme, with the edge of 4 that cameras need. */
export function qrPicture(text, label) {
  const rows = qrOf(text),
    side = rows.length + 8;
  let d = '';
  rows.forEach((row, y) => {
    for (const run of row.join('').matchAll(/1+/g))
      d += `M${run.index + 4} ${y + 4}h${run[0].length}v1h-${run[0].length}z`;
  });
  return `<svg viewBox="0 0 ${side} ${side}" role="img" aria-label="${label}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${side}v${side}H0z"/><path d="${d}"/></svg>`;
}
