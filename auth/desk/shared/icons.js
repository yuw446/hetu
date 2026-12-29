// The desk's icons, for every card and menu: lines on a 24 grid with a 2 stroke, like Invento's and the garden's.
// A button that shows only an icon says its name on hover and to screen readers: make it with the desk's iconButton,
// and change what it does with setIcon. Words stay where an icon would be a guess, and where a press costs money,
// shares something or can't be taken back.
const NS = 'http://www.w3.org/2000/svg';
const point = (r, a) => `${+(12 + r * Math.sin(a)).toFixed(2)} ${+(12 - r * Math.cos(a)).toFixed(2)}`;
const round = (n, draw) => Array.from({ length: n }, (_, i) => draw((i * 2 * Math.PI) / n)).join('');
const rays = (n, from, to) => round(n, (a) => `M${point(from, a)}L${point(to, a)}`);
/** A small V on each ray, open outwards. */
const barbs = (n, at, to, spread) =>
  round(n, (a) => `M${point(to, a - spread)}L${point(at, a)}L${point(to, a + spread)}`);
export const ICONS = {
  // The desk and its cards' bars.
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  close: 'M6 6l12 12M18 6 6 18',
  back: 'M15 5l-7 7 7 7',
  into: 'M9 5l7 7-7 7',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01', // what a bar is carried by
  expand: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  shrink: 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5',
  fit: 'M8 4H4v4M16 4h4v4M8 20H4v-4M16 20h4v-4',
  order: 'M7 5v14M3.5 15.5 7 19l3.5-3.5M13 6h7M13 12h5M13 18h3', // a list by time, turned round
  tidy: 'M4 4h7v9H4zM15 4h5v5h-5zM15 13h5v7h-5zM4 17h7v3H4z',
  wireless:
    'M12 12h.01M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8',
  up: 'M12 20V5M5 12l7-7 7 7',
  down: 'M12 4v15M5 12l7 7 7-7',
  border: 'M3 3h18v18H3zM8 8h8v8H8z',
  sidebar: 'M4 5h16v14H4zM10 5v14',
  past: 'M3 16h1.5C8 16 7 6 12 6C17 6 16 16 19.5 16H21M9.5 15h5v5h-5z',
  fold: 'M6 15l6-6 6 6',
  brief: 'M4 5h16v14H4zM4 10h16M8 14.5h8',
  unfold: 'M6 9l6 6 6-6',
  reload: 'M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5',
  open: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  board: 'M4 5h16v14H4zM4 9h16',
  cord: 'M7 3v5a5 5 0 0 0 5 5 5 5 0 0 1 5 5v3M4 3h6M14 21h6',
  // Doing something with what's in a card.
  play: 'M7 4.5v15L19.5 12z',
  pause: 'M8 5v14M16 5v14',
  stop: 'M6 6h12v12H6z',
  record: 'M12 5a7 7 0 1 0 0 14 7 7 0 1 0 0-14zM12 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2z',
  keeps: 'M6 16c5 0 7-8 12-8a4 4 0 0 1 0 8c-5 0-7-8-12-8a4 4 0 1 0 0 8',
  freeze: `${rays(6, 0, 9)}${barbs(6, 5, 7.8, 0.36)}`,
  download: 'M12 4v11M7 10.5l5 5 5-5M5 20h14',
  upload: 'M12 16V5M7 9.5l5-5 5 5M5 20h14',
  eject: 'M12 5l7 8H5zM5 18h14',
  folder: 'M3 6h6l2 3h10v10H3z',
  folderopen: 'M3 19V6h6l2 3h8v2M3 19l3-8h16l-3 8z',
  stack: 'M12 4l8.5 4.5L12 13 3.5 8.5zM3.5 12.5 12 17l8.5-4.5M3.5 16 12 20.5l8.5-4.5',
  stackopen: 'M12 2.5l7 3.7-7 3.7-7-3.7zM3.5 11.5 12 16l8.5-4.5M3.5 17 12 21.5l8.5-4.5',
  aim: `M12 6a6 6 0 1 0 0 12 6 6 0 1 0 0-12z${rays(4, 4, 9)}`,
  check: 'M5 12l5 5L20 7',
  undo: 'M8 5 4 9l4 4M4 9h10a5.5 5.5 0 0 1 0 11H8',
  redo: 'M16 5l4 4-4 4M20 9H10a5.5 5.5 0 0 0 0 11h6',
  keep: 'M7 4h10v16l-5-4-5 4z',
  share: 'M12 15V4M8 7.5L12 4l4 3.5M8 11H5.5v9h13v-9H16',
  archive: 'M4 5h16v4H4zM5.5 9v10.5h13V9M10 13h4',
  history: 'M4 12a8 8 0 1 0 2.34-5.66M4 4v5h5M12 8v4.5l3 1.8',
  compare: 'M12 3v18M9 6H4v12h5M15 6h5v12h-5',
  pin: 'M9 4h6l-1 6 4 4H6l4-4zM12 14v6',
  mail: 'M4 6h16v12.5H4zM4 7l8 6.5L20 7',
  note: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
  mirror: 'M12 4v16M9 7 3.5 17H9zM15 7l5.5 10H15z',
  quarter: 'M4 10.5h9.5V20H4zM8 6.5a7.5 7.5 0 0 1 11.5 6M22 10l-2.5 3L17 10',
  copy: 'M9 9h11v11H9zM15 9V4H4v11h5',
  paste: 'M9 4h6v4H9zM15 6h4v14H5V6h4M9 12h6M9 16h4',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  pencil: 'M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4',
  clear: 'M8.5 19.5 4 15 14.5 4.5l6 6-9 9zM9.5 9.5l6 6M8.5 19.5H20', // an eraser: empties what's in a card, where close shuts something
  next: 'M4 12h15M13 6l6 6-6 6',
  power: 'M12 3v8M6.3 6.8a8 8 0 1 0 11.4 0',
  replay: 'M4 12a8 8 0 1 0 2.34-5.66M4 4v5h5M10.5 9.2v5.6l4.4-2.8z',
  text: 'M5 6h14M5 11h14M5 16h8',
  card: 'M6 3.5h12v17H6zM6 8.5h12',
  socket: 'M2.5 12H7M17 12h4.5M7 8.5h10v7H7z',
  display: 'M4 5h16v14H4zM7 13.5c1.5-6 3.2-6 5-1.5c1.8 4.5 3.5 4.5 5-1.5',
  xray: 'M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M3 12h18M8.5 8.5h7M8.5 15.5h7',
  boardlock: 'M19.7 6.3V3.7H3.7V19.7H6.3M10.3 13H21V21H10.3zM12.6 13V10.3a3 3 0 0 1 6 0V13',
  boardunlock: 'M19.7 6.3V3.7H3.7V19.7H6.3M10.3 13H21V21H10.3zM12.6 13V10.3a3 3 0 0 1 5.8-1.1',
  gear: 'M10.4 5.6L10.6 3.1L13.4 3.1L13.6 5.6L15.4 6.3L17.3 4.7L19.3 6.7L17.7 8.6L18.4 10.4L20.9 10.6L20.9 13.4L18.4 13.6L17.7 15.4L19.3 17.3L17.3 19.3L15.4 17.7L13.6 18.4L13.4 20.9L10.6 20.9L10.4 18.4L8.6 17.7L6.7 19.3L4.7 17.3L6.3 15.4L5.6 13.6L3.1 13.4L3.1 10.6L5.6 10.4L6.3 8.6L4.7 6.7L6.7 4.7L8.6 6.3zM12 9.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 1 0 0-5.6z',
  tune: 'M4 7h9M17 7h3M15 5a2 2 0 1 0 0 4 2 2 0 1 0 0-4zM4 17h3M11 17h9M9 15a2 2 0 1 0 0 4 2 2 0 1 0 0-4z',
  tokens:
    'M12 4c4 0 7 1.3 7 3c0 1.7-3 3-7 3c-4 0-7-1.3-7-3c0-1.7 3-3 7-3zM5 7v5c0 1.7 3 3 7 3c4 0 7-1.3 7-3V7M5 12v5c0 1.7 3 3 7 3c4 0 7-1.3 7-3v-5',
  warn: 'M12 4 21.5 20H2.5zM12 10v4.5M12 17.2h.01',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18zM12 11.5V16M12 8h.01',
  wrap: 'M4 6h16M4 12h12.5a3 3 0 0 1 0 6H12M14.5 15.5 12 18l2.5 2.5M4 18h4',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 1 0 0-13zM15.5 15.5 20 20',
  disk: 'M4 7a8 3 0 1 0 16 0a8 3 0 1 0-16 0zM4 7v10a8 3 0 0 0 16 0V7M4 12a8 3 0 0 0 16 0',
  code: 'M9 7l-5 5 5 5M15 7l5 5-5 5',
  key: 'M8 11a4 4 0 1 0 0 8 4 4 0 1 0 0-8zM11 12l8-8M15 8l3 3',
  finger:
    'M6 10.5a6 6 0 0 1 12 0c0 3.2-.3 5.6-1 8M9 20c.8-2.6 1-5.4 1-9.2a2 2 0 0 1 4 0c0 3.6-.3 6.6-1.2 9.7M6 14.2c0 1.6-.2 2.7-.6 3.8',
  click: 'M6 4l13 6.5-5.5 2L11 18z',
  unlock: 'M7 11V8a5 5 0 0 1 9.6-2M5.5 11h13v9h-13zM12 14.5v2',
  lock: 'M7 11V8a5 5 0 0 1 10 0v3M5.5 11h13v9h-13zM12 14.5v2',
  shield: 'M12 3l7 3v5c0 4.5-3 8-7 10c-4-2-7-5.5-7-10V6z',
  hand: 'M8 13V6a1.5 1.5 0 0 1 3 0v5M11 10V4.5a1.5 1.5 0 0 1 3 0V11M14 6.5a1.5 1.5 0 0 1 3 0V12M17 9a1.5 1.5 0 0 1 3 0v5a7 7 0 0 1-7 7c-3 0-4.5-1.5-6-4l-2.5-4a1.5 1.5 0 0 1 2.5-1.5L8 13',
  chat: 'M4 5h16v11h-9l-4 4v-4H4z',
  // Writing in a note (writer.js).
  letters: 'M3 18 8 6l5 12M4.7 14h6.6M18 12a3 3 0 1 0 0 6 3 3 0 1 0 0-6zM21 12v6',
  h1: 'M4 6v12M12 6v12M4 12h8M16.5 11l3-2v9',
  h2: 'M4 6v12M12 6v12M4 12h8M16 11a2.3 2.3 0 1 1 4 1.6L16 18h4.6',
  h3: 'M4 6v12M12 6v12M4 12h8M16 9h4.5l-2.6 3.4a2.8 2.8 0 1 1-2.1 4.6',
  bold: 'M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z',
  italic: 'M10 5h8M6 19h8M14 5l-4 14',
  strike:
    'M4 12h16M17 7.5C16.5 5.8 14.6 5 12 5C9 5 7 6.3 7 8.5C7 9.5 7.4 10.300 8 11M7 16.500C7.500 18.200 9.400 19 12 19C15 19 17 17.700 17 15.500C17 15 16.900 14.500 16.700 14',
  bullets: 'M9 6h11M9 12h11M9 18h11M4.500 6h.01M4.500 12h.01M4.500 18h.01',
  numbered: 'M10 6h10M10 12h10M10 18h10M3.500 5 5 4v5M3.500 14.500a1.500 1.500 0 1 1 2.600 1L3.500 19h3',
  quote: 'M5 5v14M10 8h10M10 12h10M10 16h6',
  // What turns on.
  volume: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9.5a3.5 3.5 0 0 1 0 5M18 7a7 7 0 0 1 0 10',
  camera: 'M3 7h12v10H3zM15 11l6-3.5v9L15 13z',
  mic: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21',
  vitals: 'M3 4.5h18v15H3zM6 12h3l2-4 2.5 8 2-4H18',
  screen: 'M3 5h18v11H3zM8 20h8M12 16v4',
  server: 'M4 4h16v7H4zM4 13h16v7H4zM8 7.5h.01M8 16.5h.01',
  keys: 'M3 5h18v14H3zM9 13v6M15 13v6M7.5 5v8h3V5M13.5 5v8h3V5',
  piano: 'M4 20V6a2 2 0 0 1 2-2h3.5c4 0 3 5 6 6c3 1 4.5 1 4.5 4v6zM4 15h16M9.3 15v5M14.7 15v5',
  laptop: 'M5 5h14v10H5zM2.5 19h19',
  // Two of the risks (agents/risks.js) that nothing else here says, and vouching (cards/invites-vouches.js). From Lucide, whose licence is in more-icons.js.
  wallet:
    'M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4',
  handshake:
    'M11 17l2 2a1 1 0 1 0 3-3M14 14l2.5 2.5a1 1 0 1 0 3-3l-3.88-3.88a3 3 0 0 0-4.24 0l-.88.88a1 1 0 1 1-3-3l2.81-2.81a5.79 5.79 0 0 1 7.06-.87l.47.28a2 2 0 0 0 1.42.25L21 4M21 3l1 11h-2M3 3 2 14l6.5 6.5a1 1 0 1 0 3-3M3 4h8',
  lamp: 'M12 12v6M4.077 10.615A1 1 0 0 0 5 12h14a1 1 0 0 0 .923-1.385l-3.077-7.384A2 2 0 0 0 15 2H9a2 2 0 0 0-1.846 1.23ZM8 20a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v1a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1z',
  keyboard: 'M2.5 5.5h19v13h-19zM6.5 9.5h.01M10.2 9.5h.01M13.8 9.5h.01M17.5 9.5h.01M8 14.5h8',
  terminal: 'M5 7l5 5-5 5M12.5 17.5H19',
  // What a type of card is (dress.js), and what else a card can wear.
  spark: 'M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z',
  notebook: 'M6 3h13v18H6zM3.5 8H8M3.5 12H8M3.5 16H8M12 8h4',
  box: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8',
  sprout: 'M12 20v-8M12 12c0-4-2.5-6-7-6 0 4 2.5 6 7 6zM12 14c0-3.5 2.5-5.5 7-5.5 0 3.5-2.5 5.5-7 5.5z',
  mortar: 'M4 11h16c0 4.5-2.5 7-5 8H9c-2.5-1-5-3.5-5-8zM13 11l5-7',
  test: 'M9 3h6M10 3v6l-5 8.5A2.3 2.3 0 0 0 7 21h10a2.3 2.3 0 0 0 2-3.5L14 9V3M7.5 14.5h9',
  checklist: 'M4 6l1.5 1.5L8 5M4 12l1.5 1.5L8 11M4 18l1.5 1.5L8 17M12 6.5h8M12 12.5h8M12 18.5h8',
  speech: 'M4 5h16v11h-9l-4 4v-4H4z',
  brush:
    'M20 4 10.5 13.5M20 4l-6 11.5-4-3.5zM9.5 12.5c-2.8 0-3.7 1.8-3.8 3.6-.1 1.6-1 2.6-2.2 3.2 4.5 1.7 9.5.5 9.5-4.3z',
  film: 'M4 5h16v14H4zM8 5v14M16 5v14M4 9.7h4M4 14.3h4M16 9.7h4M16 14.3h4',
  places: 'M3 4.5h18v15H3zM6.5 8h6v5.5h-6zM15 11h3v5.5h-3z',
  palette:
    'M12 3a9 9 0 1 0 0 18c2.4 0 2.2-1.9 1.5-3.2-.9-1.8.2-3.6 2.2-3.6h2.3c1.9 0 3-1.3 3-3C21 6.6 17 3 12 3zM7.5 12h.01M9.5 7.8h.01M14.5 7.5h.01',
  image: 'M4 5h16v14H4zM4 16l4.5-4.5 4 4 2.5-2.5 5 4M15.5 8.5h.01',
  funnel: 'M4 5h16l-6 7.5V19l-4-2v-4.5z',
  photo: 'M4 8h3.5L9 5.5h6L16.5 8H20v11H4zM12 10.5a3 3 0 1 0 0 6 3 3 0 1 0 0-6z',
  pointer: 'M5 4l14 6.5-6 2.2L10.5 19z',
  slider: 'M4 12h5M15 12h5M12 9a3 3 0 1 0 0 6 3 3 0 1 0 0-6z',
  wave: 'M3 12c1.5-5 3-7.5 4.5-7.5C11 4.5 13 19.5 16.5 19.5c1.5 0 3-2.5 4.5-7.5',
  // Up becomes down; and a number held between two others.
  invert: 'M3 12h18M7.5 9V3.5M5 6l2.5-2.5L10 6M16.5 15v5.5M14 18l2.5 2.5L19 18',
  range: 'M4 4.5h16M4 19.5h16M12 8v8M9.5 10.5 12 8l2.5 2.5M9.5 13.5 12 16l2.5-2.5',
  bulb: 'M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3zM9.5 18.5h5M10.5 21h3',
  // The synth cards: an oscillator, an envelope, a sound filter, a scope, a spectrum and a volume.
  tone: 'M3 17 9 7v10l6-10v10l6-10',
  envelope: 'M3 19 7.5 5l4 6.5H16L21 19',
  lowpass: 'M3 9h7c2.5 0 3-3 4.5-3C17 6 18 12 21 19',
  pulse: 'M3 12h4l2.5-7 5 14L17 12h4',
  spectrum: 'M4 20v-5M8 20V7M12 20v-9M16 20V4M20 20v-4',
  mute: 'M4 9.5v5h3.5L12 19V5L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5',
  speaker: 'M4 9.5v5h3.5L12 19V5L7.5 9.5zM15.5 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11',
  // Sixteen pads, and a stretch of sound between two edges.
  pads: 'M4 4h6.5v6.5H4zM13.5 4H20v6.5h-6.5zM4 13.5h6.5V20H4zM13.5 13.5H20V20h-6.5z',
  clipwave: 'M3.5 4v16M20.5 4v16M7.5 10v4M10.5 7v10M13.5 9v6M16.5 11v2',
  lineage:
    'M12 8.5a2.75 2.75 0 1 0 0-5.5 2.75 2.75 0 0 0 0 5.5zM6 21a2.75 2.75 0 1 0 0-5.5A2.75 2.75 0 0 0 6 21zM18 21a2.75 2.75 0 1 0 0-5.5 2.75 2.75 0 0 0 0 5.5zM12 8.5V12M6 15.5V14a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v1.5',
  table: 'M4 5h16v14H4zM4 10h16M4 14.5h16M10 10v9',
  question: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.7M12 16.5h.01',
  branch: 'M4 12h5l5-6h5M9 12l5 6h5M16.5 3.5 19 6l-2.5 2.5M16.5 15.5 19 18l-2.5 2.5',
  chain:
    'M5 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5zM7.5 12h3M13 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5zM15.5 12h6M19 9.5l2.5 2.5-2.5 2.5', // steps that run one after another
  loop: 'M17 3l3 3-3 3M20 6H8a4 4 0 0 0-4 4v1M7 21l-3-3 3-3M4 18h12a4 4 0 0 0 4-4v-1',
  flow: 'M3.5 4h6v5h-6zM14.5 4h6v5h-6zM14.5 15h6v5h-6zM9.5 6.500h5M12 6.500v11h2.500', // a board as a map: what feeds what
  link: 'M10 14a4 4 0 0 0 6 .5l3-3a4 4 0 0 0-5.7-5.7L12 7.1M14 10a4 4 0 0 0-6-.5l-3 3a4 4 0 0 0 5.7 5.7l1.3-1.3',
  // A stack that others follow, and one that follows it (linking.js); and one that doesn't any more.
  linked:
    'M12 3l3.6 3.6L12 10.2 8.4 6.6zM12 13.8l3.6 3.6L12 21l-3.6-3.6zM6.6 8.4l3.6 3.6-3.6 3.6L3 12zM17.4 8.4L21 12l-3.6 3.6-3.6-3.6z',
  linkedone: 'M12 4.5l7.5 7.5-7.5 7.5L4.5 12z',
  unlinked: 'M12 4.5l7.5 7.5-7.5 7.5L4.5 12zM4 4l16 16',
  tour: 'M4 16v-2.38C4 11.5 2.97 10.5 3 8c.03-2.72 1.49-6 4.5-6C9.37 2 10 3.8 10 5.5c0 3.11-2 5.66-2 8.68V16a2 2 0 1 1-4 0M20 20v-2.38c0-2.12 1.03-3.12 1-5.62-.03-2.72-1.49-6-4.5-6C14.63 6 14 7.8 14 9.5c0 3.11 2 5.66 2 8.68V20a2 2 0 1 0 4 0M16 17h4M4 13h4',
  enter: 'M14 4h6v16h-6M4 12h10M10 8l4 4-4 4',
  leave: 'M10 4H4v16h6M10 12h10M16 8l4 4-4 4',
  button: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18zM12 8a4 4 0 1 0 0 8 4 4 0 1 0 0-8z',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18zM12 7.5v5l3.2 1.9',
  bell: 'M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15zM10.5 21h3',
  eyeoff:
    'M4 4l16 16M9.6 5.8A9 9 0 0 1 12 5.5C15.8 5.5 19 7.7 21.5 12A16 16 0 0 1 18.9 15.4M15.9 17.6A9.3 9.3 0 0 1 12 18.5C8.2 18.5 5 16.3 2.5 12A16 16 0 0 1 6.3 7.6M10.1 10.2A2.5 2.5 0 0 0 13.8 13.7',
  eye: 'M2.5 12C5 7.7 8.2 5.5 12 5.5C15.8 5.5 19 7.7 21.5 12C19 16.3 15.8 18.5 12 18.5C8.2 18.5 5 16.3 2.5 12zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5z',
  ear: 'M6.5 9.5a5.5 5.5 0 0 1 11 0c0 4-3.5 4.3-4 7.5a3 3 0 0 1-5.7 1M10 10a2 2 0 0 1 4 0c0 1.7-1.7 1.9-1.7 3.5',
  globe:
    'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18zM3 12h18M12 3c3 3 3.8 6 3.8 9c0 3-.8 6-3.8 9c-3-3-3.8-6-3.8-9c0-3 .8-6 3.8-9z',
  webpage: 'M20.5 10V5h-17v14H10M3.5 9h17M6.5 7h.01M9 7h.01M13 12l8 3.700-3.500 1.300L16 20.500z',
  gauge: 'M4.5 18a9 9 0 1 1 15 0M12 14l4-5',
  puzzle: 'M4 8h4.3a2.3 2.3 0 1 1 4.4 0H17v4.3a2.3 2.3 0 1 1 0 4.4V21H4z',
  send: 'M21 3 3 10l7.5 3.5L14 21zM21 3 10.5 13.5',
  music: 'M9 18V6l10-2v12M6.5 15.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5zM16.5 13.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5z',
  chart: 'M4 4v16h16M9 16v-4M13 16V8M17 16v-6',
  heart: 'M12 20C5.5 15.5 3.5 12 3.5 8.8A4.4 4.4 0 0 1 12 7.2a4.4 4.4 0 0 1 8.5 1.6C20.5 12 18.5 15.5 12 20z',
  star: 'M12 3.5l2.6 5.5 6 .8-4.4 4.2 1.1 6-5.3-2.9L6.7 20l1.1-6-4.4-4.2 6-.8z',
  flag: 'M6 21V4h12l-2.5 4L18 12H6',
  bolt: 'M13 3 5 14h6l-1 7 8-11h-6z',
  sun: `M12 8a4 4 0 1 0 0 8 4 4 0 1 0 0-8z${rays(8, 7, 9.5)}`,
  moon: 'M20 14.5A8.5 8.5 0 1 1 9.5 4 7 7 0 0 0 20 14.5z',
  flower: `M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5z${round(5, (a) => `M${point(2.5, a - 0.4)}C${point(12, a - 0.62)} ${point(12, a + 0.62)} ${point(2.5, a + 0.4)}`)}`,
  smile: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18zM8.5 14a4 4 0 0 0 7 0M9 9.5h.01M15 9.5h.01',
  person: 'M12 4a4 4 0 1 0 0 8 4 4 0 1 0 0-8zM4.5 20.5c.5-4 3.5-6 7.5-6c4 0 7 2 7.5 6',
  persons:
    'M9 4.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 1 0 0-7zM2.5 19.5c.4-3.6 3-5.3 6.5-5.3c3.5 0 6.1 1.7 6.5 5.3M15.5 4.8a3.4 3.4 0 0 1 0 6.4M17.8 14.6c2.2.6 3.4 2.2 3.7 4.9',
  home: 'M4 11l8-7 8 7v9H4zM10 20v-5h4v5',
  work: 'M4 8h16v11H4zM9 8V5h6v3M4 13h16', // a briefcase
  cube: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9',
  clip: 'M16 7v8a4.5 4.5 0 0 1-9 0V6.5a3 3 0 0 1 6 0V15a1.5 1.5 0 0 1-3 0V8',
  cup: 'M5 8h11v7a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM16 10h1.5a2.5 2.5 0 0 1 0 5H16',
  // What agents are told, and a step of how they work.
  scroll:
    'M4.5 3H16a2.5 2.5 0 0 1 2.5 2.5V16M7 8H2V5.5a2.5 2.5 0 0 1 5 0v13a2.5 2.5 0 0 0 5 0V16h10v2.5a2.5 2.5 0 0 1-2.5 2.5h-10M10.5 7.5H15M10.5 11.5H15',
  signpost: 'M12 3v3M12 13v8M5.5 6h13l3 3.5-3 3.5h-13l-3-3.5z',
  book: 'M12 6C10 4.5 7 4 4 4.5V18c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V4.5c-3-.5-6 0-8 1.5zM12 6v13.5',
};
/** The kinds of things there are, on a board and in a card: what each is called, its sign, and what it is. */
export const THINGS = {
  board: { name: 'Board', sign: 'board', is: 'where cards lie' },
  stack: { name: 'Stack', sign: 'stack', is: 'several cards kept as one' },
  card: { name: 'Card', sign: 'card', is: 'one thing that does something' },
  cord: { name: 'Cord', sign: 'cord', is: 'carries what one card gives to another' },
  socket: { name: 'Socket', sign: 'socket', is: 'where a cord plugs in' },
  control: { name: 'Control', sign: 'tune', is: 'what a hand sets in a card' },
  display: { name: 'Display', sign: 'display', is: 'what a card draws or shows' },
  part: { name: 'Part', sign: 'code', is: 'a piece of a card’s code' },
};
/** What each kind of cord carries, as a mark small enough for a port: on a 12 grid, drawn 10px wide. line is stroked, solid is filled. */
export const KINDS = {
  text: { line: 'M2 2.5h8M6 2.5v8' },
  image: { line: 'M1 2h10v8H1z', solid: 'M1.5 9.5 4.5 5l2.2 2.6L8.2 6l2.3 3.5z' },
  trigger: { solid: 'M7.4.5 2 7h3.2l-.8 4.5L10 5H6.7z' },
  event: {
    solid: 'M6 .8a3.3 3.3 0 0 0-3.3 3.3v2.8L1.2 9h9.6L9.3 6.9V4.1A3.3 3.3 0 0 0 6 .8zM4.5 9.9h3a1.5 1.5 0 0 1-3 0z',
  },
  video: { solid: 'M2.5 1v10L10.5 6z' },
  sound: { line: 'M1.5 4.5v3M4.5 2v8M7.5 3.5v5M10.5 1.5v9' },
  tool: { line: 'M2.2 2l3 8 1.3-3.2L9.8 5.5z' },
  style: {
    line: 'M6 1.2a4.8 4.8 0 1 0 0 9.6c1.3 0 1.2-1 .8-1.7-.5-1 .1-1.9 1.2-1.9h1.2c1 0 1.6-.7 1.6-1.6C10.8 3 8.6 1.2 6 1.2z',
    solid:
      'M3.7 5a.8.8 0 1 0 0 1.6.8.8 0 1 0 0-1.6zM5.3 2.7a.8.8 0 1 0 0 1.6.8.8 0 1 0 0-1.6zM8 3.3a.8.8 0 1 0 0 1.6.8.8 0 1 0 0-1.6z',
  },
  box: { line: 'M1.5 4.2 6 1.5l4.5 2.7v4L6 10.8 1.5 8.2zM1.5 4.2 6 6.7l4.5-2.5M6 6.7v4.1' },
  item: { line: 'M1.5 1.5h4.6l4.6 4.6-4.6 4.6-4.6-4.6z', solid: 'M4 3a1 1 0 1 0 0 2 1 1 0 1 0 0-2z' },
  key: { line: 'M.9 8.3a2.6 2.6 0 1 0 5.2 0 2.6 2.6 0 1 0-5.2 0zM5.4 6.5 10.9 1M8.3 3.6l2 2' },
  link: { line: 'M1 6h7M5.5 3 8.5 6l-3 3M11 2v8' },
  number: { line: 'M4.6 1.5l-1 9M8.4 1.5l-1 9M1.5 4.3h9.5M1 7.7h9.5' },
  midi: { line: 'M1 2h10v8H1z', solid: 'M3.2 2h1.9v4.5H3.2zM6.9 2h1.9v4.5H6.9z' },
  file: { line: 'M2.5 1h4.8l2.7 2.7V11H2.5zM7 1.2V4h2.8' },
  power: { line: 'M4 1v3M8 1v3M2.5 4h7v2.2a3.5 3.5 0 0 1-7 0zM6 9.7V11.5' },
  touch: { line: 'M6 1.2a4.8 4.8 0 1 0 0 9.6 4.8 4.8 0 1 0 0-9.6z', solid: 'M6 4a2 2 0 1 0 0 4 2 2 0 1 0 0-4z' },
  light: {
    line: 'M6 .8v1.6M6 9.6v1.6M.8 6h1.6M9.6 6h1.6M2.3 2.3l1.1 1.1M8.6 8.6l1.1 1.1M9.7 2.3 8.6 3.4M3.4 8.6 2.3 9.7',
    solid: 'M6 3.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 1 0 0-4.4z',
  },
};
export function kindMark(type) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 12 12');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'kind');
  for (const [how, d] of Object.entries(KINDS[type === 'list' ? 'text' : type] || {})) {
    // steps go into a list down a text cord
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', d);
    path.setAttribute('class', how);
    svg.append(path);
  }
  return svg;
}
// The rest of the icons a card can have (icon-names.js) are many, and most boards wear few of them, so their drawings come once one is asked for.
const more = { get: null, here: null, coming: null };
/** get(): brings more-icons.js (desk.js says how). */
export const moreFrom = (get) => {
  more.get = get;
};
/** Their drawings and the words each is found by: { MORE_ICONS, ICON_WORDS }. After a failure, the next call tries again. */
export const moreIcons = () =>
  (more.coming ||= more.get().then(
    (m) => (more.here = m),
    (e) => {
      more.coming = null;
      throw e;
    },
  ));
const drawn = (name) =>
  Object.hasOwn(ICONS, name)
    ? ICONS[name]
    : more.here && Object.hasOwn(more.here.MORE_ICONS, name)
      ? more.here.MORE_ICONS[name]
      : '';
/** An icon, as an svg. One whose drawing isn't here yet is empty, at its full size, until it comes. */
export function icon(name) {
  const svg = document.createElementNS(NS, 'svg'),
    path = document.createElementNS(NS, 'path');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const d = drawn(name);
  path.setAttribute('d', d);
  svg.append(path);
  if (!d && name && more.get && !more.here) {
    const draw = () => moreIcons().then(() => path.setAttribute('d', drawn(name)));
    draw().catch(() => addEventListener('online', () => draw().catch(() => {}), { once: true }));
  }
  return svg;
}
/** Give a button another icon and name. about: a longer line to show on hover instead of the name. */
export function setIcon(button, name, label, about = label) {
  if (button.dataset.icon !== name) {
    button.dataset.icon = name;
    button.replaceChildren(icon(name));
  } // a press that's on the way isn't lost
  if (button.getAttribute('aria-label') !== label) button.setAttribute('aria-label', label);
  if (button.title !== about) button.title = about;
}

/** The button that turns a list by time round. set(newest) shows which way it is now. */
export function orderButton(iconButton, turn) {
  const button = iconButton('order', 'Newest first', turn);
  const set = (newest) => {
    setIcon(
      button,
      'order',
      'Newest first',
      newest ? 'Newest first: press for the oldest on top' : 'Oldest first: press for the newest on top',
    );
    button.classList.toggle('held', newest);
    button.setAttribute('aria-pressed', String(newest));
  };
  set(false);
  return { button, set };
}

/** The logo's dots: full ones (the chart's 5, 1 and 3) and open ones (2 and 4), as [x, y]. src/people/terms.js draws it too. */
export const LOGO = {
  box: '-14.5 -14.5 28 28',
  full: [
    [0, 0],
    [-4, 0],
    [4, 0],
    [0, -4],
    [0, 4],
    [0, 11],
    [-11, -4],
    [-11, 0],
    [-11, 4],
  ],
  open: [
    [-2, -11],
    [2, -11],
    [11, -6],
    [11, -2],
    [11, 2],
    [11, 6],
  ],
};
/**
 * Hetu's logo for the desk's corner: icon.svg's dots (the River Chart's one to five) redrawn for 28px. Every dot is 3px
 * wide and sits on whole pixels, so it's sharp on an ordinary screen too; the box is half a pixel off centre for that. It takes the text's colour.
 */
export function logo() {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', LOGO.box);
  svg.setAttribute('aria-hidden', 'true');
  const dots = (list, r, fill) => {
    for (const [x, y] of list) {
      const c = document.createElementNS(NS, 'circle');
      for (const [k, v] of Object.entries({ cx: x, cy: y, r, fill, stroke: fill === 'none' ? 'currentColor' : 'none' }))
        c.setAttribute(k, v);
      svg.append(c);
    }
  };
  dots(LOGO.full, 1.5, 'currentColor');
  dots(LOGO.open, 1, 'none');
  return svg;
}
