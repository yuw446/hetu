// Boards with files on them, over a pretend notes service, for given-files.test.js and takers.test.js.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { GRAPH, POLICY_ENV, bootAuth } from '../helpers.js';

export const E = 'fran@example.com',
  ADMIN = 'a'.repeat(40),
  MB = 1024 * 1024,
  F = (n) => String(n).repeat(16),
  sha = (b) => crypto.createHash('sha256').update(b).digest('hex'),
  line = (n, name) => `[${name}](/desk/files/${F(n)}/x#3)`,
  pane = (id, app, piece) => ({ id, app, piece, x: 5, y: 5, w: 400, h: 300 });
/** A JPEG in outline, with EXIF that names a place. */
const part = (mark, b) => Buffer.concat([Buffer.from([0xff, mark, 0, b.length + 2]), b]);
export const PHOTO = Buffer.concat([
  Buffer.from([0xff, 0xd8]),
  part(0xe1, Buffer.from('Exif\0\0GPS 40.7,-74.0', 'latin1')),
  part(0xc0, Buffer.from([8, 0, 9, 0, 9, 3, 1, 17, 0, 2, 17, 1, 3, 17, 1])),
  part(0xda, Buffer.from('scan'.repeat(20))),
  Buffer.from([1, 2, 3, 0xff, 0xd9]),
]);

export async function world(t, { yes = true, more = {} } = {}) {
  const log = [],
    notes = {
      plan: line(1, 'Plan "a" $(touch bad).pdf'),
      words: line(2, 'list.csv'),
      photo: line(3, 'me.jpg'),
      several: `${line(1, 'plan.pdf')}\n${line(4, 'scene.blend')}`,
      large: line(4, 'scene.blend'),
      secret: line(5, 'mine.pdf'),
      copy: line(5, 'mine.pdf'),
      plain: 'Nothing',
    },
    files = {
      1: { b: Buffer.from('%PDF-1.7 a plan'), type: 'application/octet-stream' },
      2: { b: Buffer.from('a,b\n1,2\n'), type: 'application/octet-stream' },
      3: { b: PHOTO, type: 'image/jpeg' },
      4: { b: crypto.randomBytes(3 * MB), type: 'application/octet-stream' },
      5: { b: Buffer.from('%PDF-1.7 mine'), type: 'application/octet-stream' },
    },
    slow = { on: false };
  const pieces = http.createServer((req, res) => {
    const [, kind, id, more] = /^\/desk\/(notes|files)\/(\w+)(\/parts)?$/.exec(req.url) || [],
      json = (status, x) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(x));
      };
    if (kind === 'notes') return notes[id] === undefined ? json(404, {}) : json(200, { note: { id, body: notes[id] } });
    const f = files[id?.[0]];
    if (!f) return json(404, {});
    if (more) return json(200, { hash: sha(f.b), size: f.b.length, headers: { 'content-type': f.type } });
    res.writeHead(200, {
      'content-length': f.b.length,
      'content-type': f.type,
      etag: `"${sha(f.b).slice(0, 32)}"`,
    });
    if (!slow.on) return res.end(f.b);
    res.write(f.b.subarray(0, 1000)); // and the rest never comes
  });
  await new Promise((r) => pieces.listen(0, '127.0.0.1', r));
  t.after(() => {
    pieces.closeAllConnections();
    pieces.close();
  });
  const w = await bootAuth(t, {
    ...more,
    adminToken: ADMIN,
    env: { ...POLICY_ENV, OWNER_EMAILS: E },
    pieces: { url: `http://127.0.0.1:${pieces.address().port}`, token: 't'.repeat(40) },
    trail: {
      act: (x) => (log.push(x), '1'),
      tell: (x) => void log.push(x),
      look() {},
      refused() {},
      around: async (x, go) => (log.push(x), go()),
    },
  });
  await w.call('/login?rd=/');
  w.auth._testGrant(E, 'hetu', GRAPH);
  const { conn } = w.auth.connections(E)[0],
    board = w.made.tool(E, 'board_make', { name: 'Files' }).board_id,
    b = w.desk.list(E).find((x) => x.id === board);
  b.layout.panes.push(
    pane('pdf', 'file', 'plan'),
    pane('words', 'file', 'words'),
    pane('photo', 'file', 'photo'),
    pane('large', 'file', 'large'),
    pane('mine', 'note', 'secret'),
    { ...pane('dial', 'slider'), piece: undefined },
  );
  assert.equal(w.desk.put(E, board, b).status, 200);
  const get = async (args, by = conn) => {
      const r = await fetch(`${w.base}/admin/desk`, {
        method: 'POST',
        headers: { authorization: `Bearer ${ADMIN}`, 'content-type': 'application/json' },
        body: JSON.stringify({ tool: 'file_get', args, from: { trace: 'a'.repeat(32), id: 'b'.repeat(16), conn: by } }),
      });
      return { status: r.status, ...(await r.json()) };
    },
    allow = () => w.asks.answer(E, { id: w.asks.list(E)[0].id, yes: true }, true);
  if (yes) {
    assert.equal((await get({ card: 'pdf' })).waiting, true);
    assert.equal(allow().status, 200);
  }
  return { ...w, conn, get, allow, log, files, notes, slow };
}
export const soon = async (what, ok) => {
  for (let i = 0; i < 300; i++) {
    if (await ok()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.fail(what);
};
