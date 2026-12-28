// What someone finds the first time they open their desk: a board called Welcome, with a guide (desk/boards/welcome.js) and a few
// cards to play with, joined up already, and an empty board of their own beside it. The cards are ones that everyone who
// signs in can use, and nothing on the board asks for the camera, costs money or starts by itself. Two Semantic cards show a
// chain: they wait for a key of this person's own and a press on Run.
import crypto from 'node:crypto';
import { MAX_BOARDS, migrate } from '../../desk/boards/layout.js';

const id = (kind) => `${kind}-${crypto.randomBytes(8).toString('hex')}`;
/** The list on the board: a Records card, so ticking one off is a thing to try as well. */
export const TRY = [
  'Turn on the Webcam',
  'Move the Slider',
  'Freeze a picture on Capture',
  'Plug in the Wave',
  'Make a card of your own',
  'Tick these off',
];
/** What the chain works from, and what its two cards are asked. A card's title is the first line of its prompt, as on the desk. */
export const KITCHEN = ['Eggs', 'Rice', 'Spinach', 'Half a lemon', 'Leftover chicken'];
export const ASKS = [
  'Suggest a dinner from my kitchen.\nIts name, then three short steps.',
  'Invite a friend to this dinner.\nTwo warm sentences, ready to send.',
];

/** The board's cards and cords. New ids each time, since a card's rows and prompt are kept by its id. chain: with the Semantic cards. terms: with the card on privacy. */
export function welcomeLayout({ chain = true, terms = false } = {}) {
  const card = (app, x, y, w, h, more = {}) => ({ id: id('p'), app, x, y, w, h, ...more });
  const guide = card('guide', 0, 0, 408, 504),
    list = card('records', 0, 552, 408, 456, { title: 'Things to try' });
  const camera = card('camera', 480, 0, 360, 288),
    slider = card('slider', 912, 0, 288, 168, { value: 0.5 }),
    wave = card('wave', 912, 216, 288, 216);
  const filter = card('filter', 480, 360, 360, 288, { filter: { kind: 'kaleidoscope', amount: 0.4 } }),
    capture = card('capture', 480, 720, 360, 288);
  const kitchen = card('records', 1272, 0, 480, 360, { title: 'In my kitchen' }),
    [dinner, invite] = ASKS.map((ask, i) => card('ai', 1272, 408 + i * 336, 480, 288, { title: ask.split('\n')[0] }));
  const panes = [
    guide,
    camera,
    slider,
    filter,
    capture,
    wave,
    list,
    ...(terms ? [card('terms', 912, 480, 288, 552)] : []),
    ...(chain ? [kitchen, dinner, invite] : []),
  ];
  return {
    list: list.id,
    kitchen: chain ? kitchen.id : '',
    asks: chain ? { [dinner.id]: ASKS[0], [invite.id]: ASKS[1] } : {},
    layout: migrate({
      camera: { x: 48, y: 96, scale: 0.8 },
      panes,
      deck: panes.map((p) => p.id),
      cables: [
        { from: camera.id, out: 'video', to: filter.id, in: 'video' },
        { from: slider.id, out: 'level', to: filter.id, in: 'amount' },
        { from: filter.id, out: 'video', to: capture.id, in: 'video' },
        ...(chain
          ? [
              { from: kitchen.id, out: 'table', to: dinner.id, in: 'text' },
              { from: dinner.id, out: 'text', to: invite.id, in: 'text' },
            ]
          : []),
      ],
    }),
  };
}

/** records and ai may be null: the board then comes without its list, or without its chain, which needs both. terms: whether there's a privacy notice to show (terms.js). */
export function makeWelcome({ db, desk, records = null, ai = null, terms = false, now = Date.now }) {
  // Who has been given the board, so that it comes once by itself, whatever they do with it.
  db.exec('CREATE TABLE IF NOT EXISTS desk_welcomed (email TEXT PRIMARY KEY, at INTEGER NOT NULL);');
  const was = db.prepare('SELECT 1 FROM desk_welcomed WHERE email = ?'),
    mark = db.prepare('INSERT OR IGNORE INTO desk_welcomed (email, at) VALUES (?, ?)');
  const who = (email) => String(email).toLowerCase();

  /** Put the board on this person's desk, at a position among the tabs. Answers { status, board } or { status, error }. */
  function add(email, position) {
    const e = who(email),
      { layout, list, kitchen, asks } = welcomeLayout({ chain: !!records && !!ai, terms });
    if (!records) layout.panes = layout.panes.filter((p) => p.id !== list);
    const r = desk.put(e, id('b'), { name: 'Welcome', position, layout });
    if (r.status !== 200) return r;
    // Without its rows the list is an empty card, which is no reason to do without the board.
    records?.change(e, list, {
      changes: [
        { column: { id: 'f-name', name: 'Try' } },
        { column: { id: 'f-done', name: 'Done', kind: 'tick' } },
        ...TRY.map((text, i) => ({ put: `try-${i + 1}`, vals: { 'f-name': text, 'f-done': false }, fresh: true })),
      ],
    });
    if (kitchen)
      records.change(e, kitchen, {
        changes: [
          { column: { id: 'f-name', name: 'What' } },
          ...KITCHEN.map((text, i) => ({ put: `have-${i + 1}`, vals: { 'f-name': text }, fresh: true })),
        ],
      });
    for (const [card, ask] of Object.entries(asks)) ai.save(e, card, { ask });
    mark.run(e, now());
    return r;
  }

  /** Whether nobody has made anything on this desk: it has no board yet, or only the empty one that comes by itself. */
  function untouched(e) {
    const seen = desk.stamps(e);
    return (
      !seen.length ||
      (seen.length === 1 && seen[0].id === 'desk' && seen[0].version === 1 && !desk.list(e)[0].layout.panes.length)
    );
  }
  /** When someone opens their desk: the first time, give them the board. Answers its id then, and '' any other time. */
  function first(email) {
    const e = who(email);
    if (was.get(e)) return '';
    if (!untouched(e)) {
      mark.run(e, now());
      return '';
    }
    const desk1 = desk.list(e)[0],
      r = add(e, 0); // list() makes the empty one
    if (r.status !== 200) return '';
    desk.put(e, desk1.id, { ...desk1, position: 1 });
    return r.board.id;
  }
  /** When someone asks for it: the board that has the guide, or else a new one after the others. */
  function show(email) {
    const e = who(email),
      all = desk.list(e),
      have = all.find((b) => b.layout.panes.some((p) => p.app === 'guide'));
    if (have) return { status: 200, board: have };
    if (all.length >= MAX_BOARDS)
      return {
        status: 400,
        error: `The guide comes on a board of its own, and ${MAX_BOARDS} boards is the most. Delete one first.`,
      };
    return add(e, Math.max(...all.map((b) => b.position)) + 1);
  }
  return { first, show };
}
