// How much one file may ask of the browser. A file can be small and still say it holds a thousand million points.
const MB = 1024 * 1024;
export const MOST_UNPACKED = 128 * MB;   // bytes, of one stream in a PDF, or of all in a 3MF
export const MOST_PAGES = 1000, MOST_TEXT = 180_000;
const MOST_POINTS = 20_000_000, MOST_PARTS = 20_000, MOST_TAGS = 8_000_000, MOST_PIXELS = 64_000_000, MOST_PIXELS_IN_ALL = 128_000_000;
export const TOO_BIG = 'too big';
const tooBig = () => { throw new Error(TOO_BIG); };

/** The size of a canvas for something this big on the page: as sharp as the screen, within what an iPad gives. */
export function canvasSize(w, h, sharp) {
  const by = Math.min(sharp, 8192 / w, 8192 / h, Math.sqrt(12_000_000 / (w * h)));
  return { w: Math.max(1, Math.floor(w * by)), h: Math.max(1, Math.floor(h * by)), by };
}

/** What a zip says its files unpack to. The unpacking (fflate) makes room for what's said here and no more. */
export function checkZip(bytes) {
  const v = new DataView(bytes);
  let end = v.byteLength - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('Not a zip');
  let at = v.getUint32(end + 16, true), all = 0;
  const files = v.getUint16(end + 10, true);
  // Over 4 GB, or 65,535 files, the numbers are kept elsewhere.
  if (files === 0xffff || at === 0xffffffff || (end >= 20 && v.getUint32(end - 20, true) === 0x07064b50)) tooBig();
  for (let i = 0; i < files; i++) {
    if (at + 46 > v.byteLength || v.getUint32(at, true) !== 0x02014b50) throw new Error('Not a zip');
    all += v.getUint32(at + 24, true);
    if (all > MOST_UNPACKED) tooBig();
    at += 46 + v.getUint16(at + 28, true) + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
}

/** The description in a .glb. The loader reads the last one there is, so a file with two is refused: the one checked has to be the one read. */
export function glbText(bytes) {
  const v = new DataView(bytes), found = [];
  if (v.byteLength < 20 || v.getUint32(0, true) !== 0x46546c67) throw new Error('Not a GLB');
  for (let at = 12, end = v.getUint32(8, true); at < end;) {
    if (at + 8 > v.byteLength) throw new Error('cut off');
    const long = v.getUint32(at, true), kind = v.getUint32(at + 4, true);
    at += 8;
    if (at + long > v.byteLength) throw new Error('cut off');
    if (kind === 0x4e4f534a) found.push(new Uint8Array(bytes, at, long));
    at += long;
  }
  if (found.length !== 1) throw new Error('Not a GLB');
  return new TextDecoder().decode(found[0]);
}
/** What a glTF asks for: an accessor may name any number of points without having them, and a part may be used again and again. */
export function checkGltf(doc) {
  const list = (x) => (Array.isArray(x) ? x : []), count = (a) => (Number(a?.count) > 0 ? Number(a.count) : 0);
  if (list(doc.accessors).reduce((n, a) => n + count(a), 0) > MOST_POINTS) tooBig();
  if (['nodes', 'meshes', 'materials', 'textures', 'images', 'skins', 'animations'].some((k) => list(doc[k]).length > MOST_PARTS)) tooBig();
  const points = list(doc.meshes).map((m) => list(m?.primitives).reduce((n, p) => n + count(doc.accessors?.[p?.indices ?? p?.attributes?.POSITION]), 0));
  // One node may ask for many copies of its part.
  const copies = (x) => Math.max(1, ...Object.values(x?.extensions?.EXT_mesh_gpu_instancing?.attributes ?? {}).map((i) => count(doc.accessors?.[i])));
  if (list(doc.nodes).reduce((n, x) => n + (points[x?.mesh] || 0) * copies(x), 0) > MOST_POINTS) tooBig();
  // A file beside it, which Hetu doesn't have.
  if ([...list(doc.buffers), ...list(doc.images)].some((x) => x?.uri && !/^data:/i.test(x.uri))) throw new Error('needs other files');
}
/** A binary .stl says how many triangles it has, 50 bytes each, and room is made for that many before any is read. */
export function checkStl(bytes) {
  if (bytes.byteLength < 84) throw new Error('empty');
  const words = new TextDecoder().decode(new Uint8Array(bytes, 0, Math.min(1024, bytes.byteLength)));
  if (!/^\s*solid[\s\S]*facet/.test(words) && 84 + new DataView(bytes).getUint32(80, true) * 50 > bytes.byteLength) throw new Error('cut off');
}

/** A picture's { w, h } from its first bytes, or null: PNG, JPEG and WebP, the kinds a glTF or a 3MF may hold. */
export function pictureSize(bytes) {
  const v = new DataView(bytes), n = v.byteLength, tag = (at) => (at + 4 <= n ? v.getUint32(at) : 0), three = (at) => v.getUint16(at, true) | (v.getUint8(at + 2) << 16);
  if (tag(0) === 0x89504e47 && tag(12) === 0x49484452 && n >= 24) return { w: v.getUint32(16), h: v.getUint32(20) };
  if (tag(0) === 0x52494646 && tag(8) === 0x57454250 && n >= 30) {
    if (tag(12) === 0x56503858) return { w: three(24) + 1, h: three(27) + 1 };   // VP8X
    if (tag(12) === 0x5650384c) { const x = v.getUint32(21, true); return { w: (x & 0x3fff) + 1, h: ((x >>> 14) & 0x3fff) + 1 }; }   // VP8L
    if (tag(12) === 0x56503820) return { w: v.getUint16(26, true) & 0x3fff, h: v.getUint16(28, true) & 0x3fff };   // VP8
    return null;
  }
  if (n < 4 || v.getUint16(0) !== 0xffd8) return null;
  for (let at = 2; at + 9 <= n;) {
    if (v.getUint8(at) !== 0xff) return null;
    const kind = v.getUint8(at + 1);
    if (kind === 0xff) { at++; continue; }
    if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind)) return { w: v.getUint16(at + 7), h: v.getUint16(at + 5) };
    if (kind === 0xda || kind === 0xd9) return null;
    at += 2 + v.getUint16(at + 2);
  }
  return null;
}
let pixels = 0, out = 0, tags = 0;
/** Before each file: nothing in it was counted yet. */
export const newFile = () => { pixels = out = tags = 0; };
/** How many pictures of the file were left out. */
export const leftOut = () => out;
/** Whether there's room for one more picture. */
export function fitsPicture(bytes) {
  const s = pictureSize(bytes), all = s ? s.w * s.h : Infinity;
  if (!(all > 0) || all > MOST_PIXELS || pixels + all > MOST_PIXELS_IN_ALL) { out++; return false; }
  pixels += all;
  return true;
}
/** In the glTF loader (build.mjs), on the address of every picture, right before it's opened. The model shows without one that's too big. */
export async function checkPicture(url) {
  if (!fitsPicture(await (await fetch(url)).arrayBuffer())) throw new Error(TOO_BIG);
  return url;
}
/** In the 3MF loader (build.mjs), on each text right before it's parsed. Every tag, opening or closing, and every four attributes count
 *  as one, over all the texts of a file: a tag of a few letters takes some hundred bytes once it's parsed. */
export function checkXml(text) {
  if (/<!(DOCTYPE|ENTITY)/i.test(text)) throw new Error('A 3MF has no such thing');
  for (const [c, worth] of [['<', 1], ['=', 0.25]]) for (let at = text.indexOf(c); at >= 0; at = text.indexOf(c, at + 1)) if ((tags += worth) > MOST_TAGS) tooBig();
  return text;
}
/** In the PLY loader (build.mjs), on the header it read. An entry takes a byte at the least, but the loader counts up to whatever is said. */
export function checkPly(header, bytes) {
  // Each on its own too: a number below nothing would make room for one that's far too big.
  if (!header.elements.every((e) => e.count >= 0) || !(header.elements.reduce((n, e) => n + e.count, 0) <= bytes)) throw new Error('cut off');
  return header;
}
/** In the 3MF loader (build.mjs), on what it read and before it builds anything. An object may be made of copies of others, which are
 *  made of copies again, so a few lines can ask for more parts than there's memory for. This goes the way the loader does. */
export function check3mf({ model, texture }) {
  const sizes = new Map(), open = new Set();
  let parts = 0, points = 0;
  const add = (s, x) => { s.parts += x.parts; s.points += x.points; if (s.parts > MOST_PARTS || s.points > MOST_POINTS) tooBig(); };
  function size(id, objects) {
    const o = objects?.get(id), s = { parts: 1, points: 0 };
    if (!o || open.has(id)) throw new Error('An object is missing, or is a part of itself');
    open.add(id);
    if (o.mesh) s.points = (o.mesh.vertices?.length || 0) / 3 + (o.mesh.triangles?.length || 0);
    else for (const c of o.components || []) add(s, sizes.get(c.objectId) ?? size(c.objectId, objects));
    open.delete(id); sizes.set(id, s);
    parts += s.parts; points += s.points;
    if (parts > MOST_PARTS || points > MOST_POINTS) tooBig();
    return s;
  }
  for (const m of Object.values(model)) {
    const { object, texture2d, texture2dgroup } = m.resources ?? {};
    for (const id of object?.keys() ?? []) size(id, object);
    // Each group of a picture's points opens the picture anew.
    for (const g of texture2dgroup?.values() ?? []) { const b = texture[texture2d?.get(g.texid)?.path?.slice(1)]; if (b && !fitsPicture(b)) tooBig(); }
  }
  for (const m of Object.values(model)) { const all = { parts: 0, points: 0 }; for (const i of m.build ?? []) add(all, sizes.get(i.objectId) ?? { parts: 1, points: 0 }); }
}
