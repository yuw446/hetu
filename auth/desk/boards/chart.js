// The River Chart (河图) that Hetu is named after: one to ten in dots, odd ones white and even ones black, five in the
// middle. On the open board each number makes one kind of card. The server draws it into the page (src/system/open.js), so it
// shows before any script; hero.js makes it work.
const G = 10;
const row = (n, x, y, dx, dy) =>
  Array.from({ length: n }, (_, i) => [x + (i - (n - 1) / 2) * dx * G, y + (i - (n - 1) / 2) * dy * G]);

/** n: the number. ring: 0 in the middle to 2 outside. app and name: the card it makes. boxes: where a press counts, [x, y, w, h]. */
export const NUMBERS = [
  {
    n: 5,
    ring: 0,
    app: 'note',
    name: 'Note',
    about: 'Write something down',
    dots: [...row(3, 0, 0, 1, 0), [0, -G], [0, G]],
    boxes: [[-17, -17, 34, 34]],
  },
  {
    n: 10,
    ring: 0,
    app: 'mouse',
    name: 'Mouse',
    about: 'Where the pointer is, as numbers',
    dots: [...row(5, 0, -26, 1, 0), ...row(5, 0, 26, 1, 0)],
    boxes: [
      [-28, -34, 56, 16],
      [-28, 18, 56, 16],
    ],
  },
  {
    n: 1,
    ring: 1,
    app: 'capture',
    name: 'Capture',
    about: 'Take a photo or record',
    dots: [[0, 42]],
    boxes: [[-28, 34, 56, 16]],
  },
  {
    n: 2,
    ring: 1,
    app: 'camera',
    name: 'Webcam',
    about: 'Live video from your camera',
    dots: row(2, 0, -42, 1, 0),
    boxes: [[-28, -50, 56, 16]],
  },
  {
    n: 3,
    ring: 1,
    app: 'media',
    name: 'Image or video',
    about: 'A file of yours',
    dots: row(3, -42, 0, 0, 1),
    boxes: [[-50, -30, 18, 60]],
  },
  {
    n: 4,
    ring: 1,
    app: 'mic',
    name: 'Mic',
    about: 'How loud it is, and its sound',
    dots: row(4, 42, 0, 0, 1),
    boxes: [[32, -30, 18, 60]],
  },
  {
    n: 6,
    ring: 2,
    app: 'slider',
    name: 'Slider',
    about: 'A number you set',
    dots: row(6, 0, 58, 1, 0),
    boxes: [[-38, 50, 76, 16]],
  },
  {
    n: 7,
    ring: 2,
    app: 'screen',
    name: 'Screen',
    about: 'Live video of your screen',
    dots: row(7, 0, -58, 1, 0),
    boxes: [[-38, -66, 76, 16]],
  },
  {
    n: 8,
    ring: 2,
    app: 'filter',
    name: 'Filter',
    about: 'Changes the video you plug in',
    dots: row(8, -58, 0, 0, 1),
    boxes: [[-66, -48, 16, 96]],
  },
  {
    n: 9,
    ring: 2,
    app: 'wave',
    name: 'Wave',
    about: 'A number that goes up and down',
    dots: row(9, 58, 0, 0, 1),
    boxes: [[50, -48, 16, 96]],
  },
];

export const chartSvg = () =>
  `<svg class="chart" viewBox="-66 -66 132 132" role="group" aria-label="Cards to put on the board">${NUMBERS.map(
    ({ n, ring, name, about, dots, boxes }) =>
      `<g class="number r${ring} ${n % 2 ? 'odd' : 'even'}" data-n="${n}" role="button" tabindex="0" aria-label="${name}: ${about}">${boxes
        .map(([x, y, w, h]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="7"/>`)
        .join('')}${dots.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.8"/>`).join('')}</g>`,
  ).join('')}</svg>`;
