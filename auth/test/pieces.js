// A stand-in for the pieces service in tests: its own store and edits (pieces/src/), with the few calls of pieces/src/server.js that a test needs.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Invalid, NotFound, joinNote, openStore, splitNote } from '../../pieces/src/store.js';
import { edited } from '../../pieces/src/edits.js';
import { fileDoor, limitsFrom, openFiles } from '../../pieces/src/files.js';

/** call(email, id, act, body): 'edit' or 'restore', as noteEditor in src/system/readers.js answers. away: set it, and it can't be reached. listen(t): its address, for a desk in a browser. There, files can be added too. */
export function makePieces() {
  const store = openStore(':memory:'),
    shape = (p) => ({ ...p, content: undefined, body: splitNote(p.content).body });
  const go = (email, id, act, b) => {
    const cur = store.get(email, id);
    if (act === 'restore')
      return b.only !== undefined && b.only !== cur.version
        ? { status: 409 }
        : { status: 200, note: shape(store.restore(email, id, b.version, 'Fran')) };
    if (act === 'edit') {
      const { text, parts } = edited(cur.content, b, store.growth(cur));
      if (b.try) return { status: 200, note: shape(cur), parts };
      if (JSON.stringify(b.seen) !== JSON.stringify(parts)) return { status: 409, parts };
      return {
        ...{ status: 200, parts, before: cur.version },
        note: shape(store.saveNote(email, id, { text, by: 'Claude' })),
      };
    }
    if (act === 'visit') {
      const out = store.visit(email, id, { only: b.only, body: b.body, by: `visitor:${b.visitor}`, run: b.run });
      return out ? { status: 200, note: shape(out) } : { status: 409, note: shape(cur) };
    }
    if (act === 'save') {
      if (b.version !== undefined && b.version !== cur.version) return { status: 409, note: shape(cur) };
      return {
        status: 200,
        note: shape(store.saveNote(email, id, { text: joinNote(b.title, b.body), tags: b.tags, by: 'Fran' })),
      };
    }
    if (act === 'history') return { status: 200, ...store.history(email, id) };
    if (/^versions\//.test(act)) {
      const v = store.version(email, id, act.split('/')[1]);
      return { status: 200, version: { ...v, body: splitNote(v.content).body } };
    }
    return { status: 200, note: shape(cur) };
  };
  const made = {
    store,
    away: false,
    async call(email, id, act, b) {
      if (made.away) throw new Error('away');
      try {
        return go(email, id, act, b);
      } catch (e) {
        if (e instanceof Invalid) return { status: 400, error: e.message };
        if (e instanceof NotFound) return { status: 404, error: e.message };
        throw e;
      }
    },
    async listen(t) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hetu-pieces-')),
        files = openFiles({ db: store.db, dir, limits: { ...limitsFrom(), free: 1 } });
      const json = (res, status, data) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(data));
      };
      const readJson = async (req) => JSON.parse(Buffer.concat(await req.toArray()).toString() || 'null');
      const service = http.createServer(async (req, res) => {
        const owner = req.headers['x-pieces-email'],
          p = req.url.split('?')[0];
        if (p === '/desk/files' || p.startsWith('/desk/files/'))
          return fileDoor(files, owner, req, res, p, { readJson, json });
        if (p === '/desk/notes' && req.method === 'POST') {
          const b = (await readJson(req)) || {};
          return json(res, 201, {
            note: shape(
              store.createNote(owner, { text: joinNote(b.title || 'Untitled note', b.body || ''), by: 'Fran' }),
            ),
          });
        }
        let sent = '';
        for await (const part of req) sent += part;
        const [, id, act] =
            /^\/desk\/notes\/([a-z0-9]+)(?:\/(edit|restore|visit|history|versions\/\d+))?$/.exec(req.url) || [],
          { status, ...rest } = id
            ? await made.call(
                req.headers['x-pieces-email'],
                id,
                act || (req.method === 'PUT' ? 'save' : 'get'),
                sent && JSON.parse(sent),
              )
            : req.url === '/desk/sizes'
              ? { status: 200, now: { bytes: 0 }, old: { bytes: 0 }, files: { bytes: 0 } }
              : { status: 200, notes: [] };
        json(res, status, rest);
      });
      await new Promise((r) => {
        service.listen(0, '127.0.0.1', r);
      });
      t.after(() => {
        service.closeAllConnections();
        service.close();
        fs.rmSync(dir, { recursive: true, force: true });
      });
      return `http://127.0.0.1:${service.address().port}`;
    },
  };
  return made;
}
