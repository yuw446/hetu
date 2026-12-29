// For compare-versions.test.js: a board with a card of each kind that keeps versions of its content, and older versions of each.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { joinNote, openStore, splitNote } from '../../pieces/src/store.js';
import { makeCardSaves } from '../src/custom/card-saves.js';
import { ME, openDesk } from './open.js';
import { card, tab } from './use.js';

const PICS = process.env.PICS; // a folder for pictures, when someone wants to look
const MIN = 60_000,
  LINES = Array.from({ length: 24 }, (_, i) => `On day ${i + 1} the harbour was quiet and the boats stayed in.`).join(
    ' ',
  );
const CODE = `<style>body{margin:0}</style><label>Dot size <input id="dotSize" type="range"></label><label>Caption <input id="caption"></label><p>Dots</p>
<script>hetu.save({ dotSize: 12, caption: 'Rain over the harbour', seed: 4 });</script>`;

/** A service for notes with these versions of each: { id: [[body, minutes ago]] }, oldest first. */
async function notes(t, all) {
  const store = openStore(':memory:'),
    ids = {},
    times = {};
  for (const [name, saves] of Object.entries(all)) {
    const { id } = store.createNote(ME, { text: joinNote(name, saves[0][0]), by: 'Fran' });
    for (const [body, , title = name] of saves.slice(1))
      store.saveNote(ME, id, { text: joinNote(title, body), by: 'Fran' });
    ids[name] = id;
    times[id] = saves.map(([, ago]) => new Date(Date.now() - ago * MIN).toISOString());
  }
  const out = (p) => ({ ...p, content: undefined, ...splitNote(p.content), ...store.draftNow(p) }),
    service = http.createServer((req, res) => {
      const say = (code, body) => {
          res.writeHead(code, { 'content-type': 'application/json' });
          res.end(JSON.stringify(body));
        },
        [, id, act, n] = /^\/desk\/notes\/([\w-]+)(?:\/([a-z]+)(?:\/(\d+))?)?$/.exec(req.url) || [];
      req.resume();
      if (req.url === '/desk/sizes') return say(200, { now: { bytes: 0 }, old: { bytes: 0 }, files: { bytes: 0 } });
      if (!times[id]) return say(200, { notes: [] });
      if (act === 'history') {
        const h = store.history(ME, id);
        return say(200, { ...h, versions: h.versions.map((v) => ({ ...v, at: times[id][v.n - 1] })) });
      }
      if (act === 'versions') {
        const v = store.version(ME, id, n);
        return say(200, { version: { ...v, content: undefined, ...splitNote(v.content) } });
      }
      say(200, { note: out(store.get(ME, id)) });
    });
  await new Promise((r) => {
    service.listen(0, '127.0.0.1', r);
  });
  t.after(() => {
    service.closeAllConnections();
    service.close();
  });
  return { ids, pieces: `http://127.0.0.1:${service.address().port}` };
}

/** A picture to keep, of a sun this high over water, as PNG bytes. */
const drawing = (page, sun, sky) =>
  page
    .evaluate(
      ([y, color]) => {
        const c = Object.assign(document.createElement('canvas'), { width: 640, height: 400 }),
          g = c.getContext('2d');
        const paint = (fill, ...r) => {
          g.fillStyle = fill;
          g.fillRect(...r);
        };
        paint(color, 0, 0, 640, 280);
        paint('#24505c', 0, 280, 640, 120);
        g.fillStyle = '#ffd9a0';
        g.beginPath();
        g.arc(320, y, 46, 0, 7);
        g.fill();
        return c.toDataURL('image/png').split(',')[1];
      },
      [sun, sky],
    )
    .then((x) => Buffer.from(x, 'base64'));

export async function everyKind(t, more = {}) {
  const FILE = (n, name) => `[${name}](/desk/files/${String(n).repeat(16)}/${name})`,
    { ids, pieces } = await notes(t, {
      'The boat': [
        ['The boat left at noon.', 300],
        [`The boat left at noon.\n\n${LINES}\n\nNobody waved from the shore.`, 200],
        [`The boat left early.\n\n${LINES}\n\nNobody waved.`, 4],
        [`The boat left early, before the rain.\n\n${LINES}\n\nNobody waved from the pier.`, 1],
      ],
      'One note': [['Only this.', 5]],
      'tides.txt': [
        [FILE(1, 'tides.txt'), 90],
        [FILE(2, 'tides.txt'), 10],
      ],
      'hull.blend': [
        [FILE(3, 'hull.blend'), 90],
        [FILE(4, 'hull-2.blend'), 10],
      ],
    });
  const pane = (id, app, x, y, extra) => ({ id, app, x, y, w: 480, h: 336, ...extra }),
    got = await openDesk(
      t,
      [
        [
          'own',
          'Own',
          {
            panes: [
              pane('note', 'note', 0, 0, { piece: ids['The boat'], title: 'The boat' }),
              pane('single', 'note', 504, 0, { piece: ids['One note'], title: 'One note' }),
              pane('text', 'file', 1008, 0, { piece: ids['tides.txt'], file: 'text', title: 'tides.txt' }),
              pane('blend', 'file', 1512, 0, { piece: ids['hull.blend'], file: 'other', title: 'hull.blend' }),
              pane('p-aaaaaaaaaaaa', 'ai', 0, 360, { title: 'Harbour report' }),
              pane('p-bbbbbbbbbbbb', 'paint', 504, 360, { title: 'Harbour at dusk' }),
              pane('p-cccccccccccc', 'shot', 1008, 360, { title: 'Boat leaving' }),
              pane('slider', 'slider', 1512, 360, {}),
            ],
          },
        ],
      ],
      { ai: true, pieces, env: () => ({ KEYS_SECRET: Buffer.alloc(32, 7).toString('base64') }), ...more },
    ),
    { page, dir, agent } = got,
    made = await agent('artifact_make', { about: 'Dots', name: 'Dots', code: CODE, board: 'own' });
  assert.ok(made.card, made.message);
  await page.route('**/desk/files/**', (r) => {
    const n = /files\/(\d)/.exec(r.request().url())?.[1];
    return r.fulfill({
      contentType: 'text/plain',
      body:
        n === '1' ? 'High water 06:10\nLow water 12:20\n' : 'High water 06:40\nLow water 12:20\nWind from the west\n',
    });
  });
  const db = new DatabaseSync(path.join(dir, 'auth.db'), { timeout: 5000 });
  db.exec('PRAGMA busy_timeout = 5000');
  const at = (min) => Date.now() - min * MIN,
    runs = db.prepare(
      'INSERT INTO desk_ai_runs (email, card, at, ended, why, ask, came_in, answer, who) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    now = db.prepare(
      'INSERT OR REPLACE INTO desk_ai (email, card, ask, answer, answered_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    ),
    ran = (id, min, ask, cameIn, answer, who) =>
      runs.run(ME, id, at(min), at(min), 'you', ask, JSON.stringify(cameIn), answer, who);
  const asks = ['Write a short harbour report.', 'Write a short harbour report for sailors.'];
  ran(
    'p-aaaaaaaaaaaa',
    80,
    asks[0],
    [],
    'Calm water all day. Two boats went out and came back before dark.',
    'Claude Sonnet 5.6',
  );
  ran(
    'p-aaaaaaaaaaaa',
    20,
    asks[1],
    [],
    'Calm water until noon, then wind from the west. Two boats went out and only one came back before dark.',
    'Claude Opus 5.6',
  );
  now.run(
    ME,
    'p-aaaaaaaaaaaa',
    asks[1],
    'Calm water until noon, then wind from the west. Two boats went out and only one came back before dark.',
    at(20),
    at(20),
  );
  fs.mkdirSync(path.join(dir, 'pictures'), { recursive: true });
  const kept = [];
  for (const [sun, sky] of [
    [90, '#e79a73'],
    [230, '#8a5a78'],
  ]) {
    const id = crypto.randomBytes(16).toString('hex'),
      bytes = await drawing(page, sun, sky);
    fs.writeFileSync(path.join(dir, 'pictures', id), bytes);
    db.prepare('INSERT INTO desk_pictures (id, email, card, at, kind, size) VALUES (?, ?, ?, ?, ?, ?)').run(
      id,
      ME,
      'p-bbbbbbbbbbbb',
      at(50),
      'image/png',
      bytes.length,
    );
    kept.push(id);
  }
  ran('p-bbbbbbbbbbbb', 50, 'A harbour in the afternoon', [], kept[0], 'Gemini');
  ran('p-bbbbbbbbbbbb', 10, 'A harbour at dusk', [], kept[1], 'Gemini');
  now.run(ME, 'p-bbbbbbbbbbbb', 'A harbour at dusk', kept[1], at(10), at(10));
  fs.mkdirSync(path.join(dir, 'shots'), { recursive: true });
  const clips = ['a', 'b'].map((x) => x.repeat(32));
  for (const [i, id] of clips.entries()) {
    fs.writeFileSync(path.join(dir, 'shots', id), Buffer.alloc(64));
    db.prepare(
      "INSERT INTO desk_shot_runs (id, email, card, at, ask, secs, shape, res, refs, state, job, about, problem, size, ended) VALUES (?, ?, 'p-cccccccccccc', ?, ?, ?, '16:9', '720p', 0, 'done', '', 0, '', 64, ?)",
    ).run(id, ME, at(60 - 30 * i), ['A boat leaves', 'A boat leaves in the rain'][i], [4, 8][i], at(60 - 30 * i));
  }
  db.prepare(
    "INSERT OR REPLACE INTO desk_shots (email, card, ask, secs, shape, res, shown, gone) VALUES (?, 'p-cccccccccccc', 'A boat leaves in the rain', 8, '16:9', '720p', ?, 0)",
  ).run(ME, clips[1]);
  // The same saves as the card's own code makes, an hour apart.
  const saves = makeCardSaves({ db }),
    state = { dotSize: 12, caption: 'Rain over the harbour', seed: 4 };
  db.prepare('DELETE FROM desk_made_data WHERE card = ?').run(made.card);
  saves.add(ME, made.card, JSON.stringify({ dotSize: 5, caption: 'Sun over the harbour', seed: 9 }), {
    by: 'you',
    at: at(70),
  });
  saves.add(ME, made.card, JSON.stringify(state), { by: 'you', at: at(10) });
  db.prepare(
    'INSERT INTO desk_made_cards (email, card, state, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET state = excluded.state',
  ).run(ME, made.card, JSON.stringify(state), at(10));
  db.close();
  await page.reload();
  await tab(page, 'own').click();
  await card(page, made.card).waitFor();
  const win = page.locator('dialog.cv'),
    open = async (id) => {
      await card(page, id)
        .locator('.bar, header')
        .first()
        .click({ button: 'right', position: { x: 60, y: 8 } });
      await page.getByRole('menuitem', { name: 'Compare versions…' }).click();
      await win.locator('.cv-part, .cv-none:not(:text("Loading…"))').first().waitFor();
    },
    close = async () => {
      await win.getByRole('button', { name: 'Close', exact: true }).click();
      await win.waitFor({ state: 'detached' });
    },
    part = (name) => win.locator('.cv-part').filter({ has: page.locator('h3', { hasText: name }) }),
    pic = (name) => PICS && page.screenshot({ path: `${PICS}/${name}.png` });
  return { ...got, made: made.card, win, open, close, part, pic };
}
