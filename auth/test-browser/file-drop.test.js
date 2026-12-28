// Files let go on the desk (desk/cards/dropping.js), in a real browser: every kind has a socket, one let go on a card is plugged into it, and a
// custom card gets the bytes of the file that's plugged in and of no other. The notes and files are kept by the pieces service's own code.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makePieces } from '../test/pieces.js';
import { openDesk } from './open.js';
import { card, drag, tab, until } from './use.js';

const PICS = process.env.PICS; // a folder for pictures, when someone wants to look
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGNgYPj/n+E/AwAH/gH/Hf3yRQAAAABJRU5ErkJggg==';
const base = (s) => Buffer.from(s).toString('base64');
const box = () => {
  // a cube of 20 as an STL
  const at = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [(i & 1) * 20, ((i >> 1) & 1) * 20, (i >> 2) * 20].join(' ')),
    sides = [
      '0 2 3',
      '0 3 1',
      '4 5 7',
      '4 7 6',
      '0 1 5',
      '0 5 4',
      '2 6 7',
      '2 7 3',
      '0 4 6',
      '0 6 2',
      '1 3 7',
      '1 7 5',
    ];
  const facets = sides.map(
    (s) =>
      `facet normal 0 0 0\nouter loop\n${s
        .split(' ')
        .map((i) => `vertex ${at[i]}\n`)
        .join('')}endloop\nendfacet`,
  );
  return `solid box\n${facets.join('\n')}\nendsolid box\n`;
};
const FILES = {
  'a.png': PNG,
  'logo.svg': base(
    '<svg xmlns="http://www.w3.org/2000/svg" width="90" height="90"><script>parent.ran = true</script><circle cx="45" cy="45" r="40" fill="#0a0"/></svg>',
  ),
  'photo.heic': base('not really one'),
  'clip.webm': fs.readFileSync(new URL('./media/red.webm', import.meta.url)).toString('base64'),
  'tone.wav': base('RIFFxxxxWAVE'),
  'part.stl': base(box()),
  'rows.csv': base('a,b\n1,2\n'),
  'scene.blend': base('BLENDER'),
  'no ending': base('hello'),
};
const GIVES = {
  'a.png': 'image video file',
  'logo.svg': 'image video text file',
  'photo.heic': 'image video file',
  'clip.webm': 'video image sound file',
  'tone.wav': 'sound file',
  'part.stl': 'image video file',
  'rows.csv': 'text file',
  'scene.blend': 'file',
  'no ending': 'file',
};

/** A desk with these cards, on which files can be let go: drop(names, a card's id or a place in the window). */
async function dropping(t, panes, options = {}) {
  const g = await openDesk(t, [['own', 'Own', { panes }]], {
    viewport: { width: 1700, height: 1000 },
    ...options,
    pieces: await makePieces().listen(t),
  });
  await tab(g.page, 'own').click();
  await g.page.locator('.stage').waitFor();
  const drop = (names, on) =>
    g.page.evaluate(
      ({ files, on }) => {
        const data = new DataTransfer();
        for (const [name, d] of files)
          data.items.add(new File([Uint8Array.from(atob(d), (c) => c.charCodeAt(0))], name));
        const r = typeof on === 'string' && document.querySelector(`.pane[data-id="${on}"]`).getBoundingClientRect(),
          [x, y] = r ? [r.x + r.width / 2, r.y + r.height / 2] : on;
        for (const type of ['dragover', 'drop'])
          document
            .elementFromPoint(x, y)
            .dispatchEvent(
              new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data, clientX: x, clientY: y }),
            );
      },
      { files: names.map((n) => [n, FILES[n]]), on },
    );
  const layout = async () => (await g.saved('own')).layout;
  /** The card of a file, once it's kept. */
  const fileCard = (name) =>
    until(
      `${name} is kept`,
      async () => (await layout()).panes.find((p) => p.app === 'file' && p.title === name && p.file),
      Boolean,
    );
  return { ...g, drop, layout, fileCard };
}

test('every kind of file gives something, and a drawing runs nothing', async (t) => {
  const { page, drop, fileCard, errors } = await dropping(t, []);
  await drop(Object.keys(FILES), [500, 200]);
  for (const [name, gives] of Object.entries(GIVES)) {
    const { id } = await fileCard(name),
      out = card(page, id).locator('.port.out');
    await until(
      `what ${name} gives`,
      async () => (await out.evaluateAll((all) => all.map((x) => x.dataset.port))).join(' '),
      (x) => x === gives,
    );
  }
  const drawn = card(page, (await fileCard('logo.svg')).id).locator('img');
  await until(
    'the drawing shows',
    () => drawn.evaluate((x) => x.naturalWidth),
    (w) => w === 90,
  );
  assert.equal(await page.evaluate(() => window.ran), undefined);
  if (PICS) await page.screenshot({ path: `${PICS}/kinds.png` });
  assert.deepEqual(errors, []);
});

test('a file let go on a card is plugged into it, one on a stack goes in it, and one nothing takes says so', async (t) => {
  const { page, drop, layout, fileCard, errors } = await dropping(t, [
    { id: 'ask', app: 'ai', x: 0, y: 500, w: 408, h: 300 },
    { id: 'pile', app: 'folder', title: 'Pile', x: 700, y: 500, w: 300, h: 200 },
    { id: 'in', app: 'slider', folder: 'pile', x: 700, y: 540, w: 240, h: 120 },
  ]);
  await card(page, 'ask').waitFor();
  const cords = async () => (await layout()).cables.map((c) => `${c.from} ${c.out} ${c.to} ${c.in}`);

  await drop(['logo.svg'], 'ask');
  const first = await fileCard('logo.svg');
  await until('the drawing goes in as a picture', cords, (all) => all.includes(`${first.id} image ask image`));
  assert.ok(first.y + first.h <= 500, 'it’s above the card, not on it');

  // Its picture socket holds one and has it, so the next picture has nowhere to go, and nothing is unplugged.
  await drop(['rows.csv'], 'ask');
  const rows = await fileCard('rows.csv');
  await until('the table goes in as text', cords, (all) => all.includes(`${rows.id} text ask text`));
  await drop(['a.png'], 'ask');
  await fileCard('a.png');
  await page.getByText('Semantic has no free socket for a .png file').waitFor();
  assert.equal((await cords()).length, 2);
  if (PICS) await page.screenshot({ path: `${PICS}/plugged.png` });

  await drop(['scene.blend'], 'pile');
  assert.equal((await fileCard('scene.blend')).folder, 'pile');
  assert.deepEqual(errors, []);
});

test('a custom card gets the file that’s plugged in, and a model’s picture as it’s turned', async (t) => {
  const { page, agent, drop, fileCard, layout, errors } = await dropping(t, [], { ai: true });
  const on = { board: 'own', width: 312, height: 216 };
  const reads = await agent('artifact_make', {
    ...on,
    name: 'Reads',
    about: 'Reads a file',
    inlets: [{ name: 'file', type: 'file', label: 'File', takes: 'one' }],
    code: `<p id="said">-</p><script>
      hetu.on('file', async (files) => {
        const f = files[0] && (await hetu.file(files[0].id)),
          other = await hetu.file('0123456789abcdef').catch((e) => e.message);
        document.getElementById('said').textContent = f
          ? [f.name, f.type, f.size, (await f.text()).slice(0, 9), other].join('|')
          : 'none, ' + other;
      });
    </script>`,
  });
  const looks = await agent('artifact_make', {
    ...on,
    name: 'Looks',
    about: 'Counts pictures',
    inlets: [{ name: 'video', type: 'video', label: 'Video' }],
    code: `<p id="n">0</p><script>
      let n = 0;
      hetu.on('video', (picture) => { document.getElementById('n').textContent = String(++n); });
    </script>`,
  });
  assert.ok(reads.card && looks.card, JSON.stringify([reads, looks]));
  const inside = (id, sel) => card(page, id).frameLocator('iframe').locator(sel);
  await inside(reads.card, '#said').waitFor();
  await inside(looks.card, '#n').waitFor();

  await drop(['rows.csv'], reads.card);
  await until(
    'the code gets the file, and none that isn’t plugged in',
    () => inside(reads.card, '#said').textContent(),
    (x) => x === 'rows.csv|text/csv|8|a,b\n1,2\n|That file isn’t plugged in.',
  );
  // An agent can't plug a File card in by itself.
  const rows = await fileCard('rows.csv');
  const no = await agent('board_cords', {
    board: 'own',
    add: [{ from: rows.id, out: 'text', to: looks.card, in: 'video' }],
  });
  assert.ok(!no.card, JSON.stringify(no));

  await drop(['part.stl'], looks.card);
  const model = await fileCard('part.stl'),
    count = async () => Number(await inside(looks.card, '#n').textContent());
  await until('the model is seen', count, (n) => n > 0);
  assert.ok((await layout()).cables.some((c) => c.from === model.id && c.out === 'video' && c.to === looks.card));
  await page.waitForTimeout(1500);
  const still = await count();
  await page.waitForTimeout(800);
  assert.equal(await count(), still, 'a model that stands still sends nothing');
  const r = await card(page, model.id).locator('iframe').boundingBox(),
    at = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  await card(page, model.id)
    .locator('.pane-bar')
    .click({ position: { x: 90, y: 10 } });
  await drag(page, at, { x: at.x + 60, y: at.y + 10 });
  await until('it’s seen again once it’s turned', count, (n) => n > still);
  if (PICS) await page.screenshot({ path: `${PICS}/custom.png` });
  assert.deepEqual(errors, []);
});
