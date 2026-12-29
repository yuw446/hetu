// The kinds of cards: their first sizes, colours and names, which ones the desk draws itself, and which work with an AI.
export const PANE_W = 480,
  PANE_H = 360,
  MIN_W = 240,
  MIN_H = 160;
export const NOTE_W = 360,
  NOTE_H = 288; // a note card starts smaller than an app's pane
export const VIDEO_W = 360,
  VIDEO_H = 288; // …and so does a webcam or a filter
export const MIDI_W = 360,
  MIDI_H = 240; // a row of seven outlets
export const BROWSER_W = 720,
  BROWSER_H = 528; // room for a web page
export const NUMBER_W = 288,
  NUMBER_H = 168; // …and a number is smaller still
export const AI_W = 360,
  AI_H = 408,
  STARTER_W = 360,
  STARTER_H = 192; // a Semantic card, and the cards that set one off
export const AIS_W = 384,
  AIS_H = 312;
export const ACCENTS = {
  invento: '#9b8cf0',
  garden: '#6f9a4e',
  erb: '#c0892e',
  notes: '#d8590f',
  note: '#d8590f',
  camera: '#2f8f9d',
  filter: '#2f8f9d',
  capture: '#2f8f9d',
  screen: '#2f8f9d',
  media: '#2f8f9d',
  mic: '#b0578d',
  mouse: '#b0578d',
  slider: '#b0578d',
  wave: '#b0578d',
  range: '#b0578d',
  midi: '#b0578d',
  ai: '#c96442',
  paint: '#a8587a',
  button: '#6a7fc1',
  timer: '#6a7fc1',
  arrival: '#6a7fc1',
  spot: '#6a7fc1',
  listen: '#6a7fc1',
  hook: '#6a7fc1',
  ask: '#b98a1d',
  route: '#b98a1d',
  chain: '#7a6248',
  loop: '#7a6248',
  enter: '#7a6248',
  leave: '#7a6248',
  usage: '#5b7f95',
  send: '#5b7f95',
  job: '#7659c9',
  made: '#3d8a72',
  folder: '#7a6f5f',
};
export const LABELS = {
  hetu: 'Hetu',
  invento: 'Invento',
  garden: 'Thought garden',
  erb: 'erb',
  notes: 'Notes',
  note: 'Note',
  camera: 'Webcam',
  filter: 'Filter',
  capture: 'Capture',
  screen: 'Screen',
  media: 'Image or video',
  mic: 'Mic',
  mouse: 'Mouse',
  slider: 'Slider',
  wave: 'Wave',
  range: 'Range',
  midi: 'MIDI',
  ai: 'Semantic',
  paint: 'Picture',
  button: 'Button',
  timer: 'Timer',
  arrival: 'Event trigger',
  spot: 'Look for',
  listen: 'Listen',
  hook: 'Webhook',
  ask: 'Ask me first',
  route: 'Switch',
  chain: 'Chain',
  loop: 'Loop',
  enter: 'In',
  leave: 'Out',
  usage: 'Usage',
  send: 'Send webhook',
  job: 'Job',
  made: 'Custom card',
  folder: 'Stack',
  piano: 'Piano',
  osc: 'Oscillator',
  env: 'Envelope',
  tone: 'Sound filter',
  scope: 'Scope',
  spectrum: 'Spectrum',
  volume: 'Volume',
  pads: 'Pads',
  sample: 'Sample',
};
// Panes the desk draws itself, from Hetu's pieces: the Notes pane, a card holding one note, live
// video (video.js) and moving numbers (numbers.js).
export const BUILTIN = new Set([
  'notes',
  'note',
  'camera',
  'screen',
  'media',
  'filter',
  'capture',
  'mic',
  'mouse',
  'slider',
  'wave',
  'range',
  'midi',
  'ai',
  'paint',
  'button',
  'timer',
  'arrival',
  'spot',
  'listen',
  'ask',
  'route',
  'chain',
  'loop',
  'enter',
  'leave',
  'hook',
  'usage',
  'send',
  'job',
  'api',
  'made',
]);
ACCENTS.browser = '#2f7f9a';
LABELS.browser = 'Browser';
BUILTIN.add('browser');
ACCENTS.site = ACCENTS.browser;
LABELS.site = 'Website';
BUILTIN.add('site'); // a page of theirs for anyone (website.js)
ACCENTS.pd = '#b0578d';
LABELS.pd = 'Pd patch';
BUILTIN.add('pd'); // a Pure Data patch (pd.js)
for (const app of ['piano', 'osc', 'env', 'tone', 'scope', 'spectrum', 'volume', 'pads', 'sample']) {
  ACCENTS[app] = '#b0578d';
  BUILTIN.add(app);
} // the synth cards (synth.js)
ACCENTS.lights = ACCENTS.camera;
LABELS.lights = 'Lights';
BUILTIN.add('lights'); // a room lit to match a video (lights.js)
ACCENTS.homelight = '#c0892e';
LABELS.homelight = 'Real light';
BUILTIN.add('homelight'); // a light at home, played from a light cord (home-light.js)
ACCENTS.happen = ACCENTS.act = '#6b6a62';
LABELS.happen = 'Desk event';
LABELS.act = 'Desk action';
BUILTIN.add('happen').add('act'); // what they do on the desk, and what it does then (happen.js)
ACCENTS.file = '#5f7d95';
LABELS.file = 'File';
BUILTIN.add('file'); // one file, shown by what fits its kind (file.js)
ACCENTS.records = '#4a7fb0';
LABELS.records = 'Records';
BUILTIN.add('records'); // rows kept on the server (records.js)
LABELS.item = 'Item';
LABELS.items = 'Items';
LABELS.tasks = 'Tasks';
for (const k of ['item', 'items']) {
  ACCENTS[k] = ACCENTS.invento;
  BUILTIN.add(k);
} // things from Invento (items.js)
ACCENTS.tasks = ACCENTS.todo || ACCENTS.notes;
BUILTIN.add('tasks'); // the to-do app's tasks (tasks.js)
for (const k of ['thoughts', 'thought']) {
  ACCENTS[k] = ACCENTS.garden;
  BUILTIN.add(k);
} // the garden as a tree, and one thought of it (garden.js)
LABELS.thoughts = 'Garden';
LABELS.thought = 'Thought';
ACCENTS.inventory = ACCENTS.invento || '#7a6bb0';
LABELS.inventory = 'Inventory';
BUILTIN.add('inventory'); // boxes and items of one's own (inventory.js)
ACCENTS.system = '#6b6a62';
LABELS.system = 'System';
BUILTIN.add('system'); // Hetu itself (system.js)
ACCENTS.entry = '#6f7f3a';
LABELS.entry = 'Entry';
BUILTIN.add('entry'); // one thing Hetu knows, and what mentions it (words.js)
ACCENTS.invites = '#7a6bb0';
LABELS.invites = 'Invite tree';
BUILTIN.add('invites'); // who invited whom (invites.js)
ACCENTS.flyer = '#c0572a';
LABELS.flyer = 'Invite page';
BUILTIN.add('flyer'); // a page for guests (flyer.js)
ACCENTS.gmail = '#b3453c';
LABELS.gmail = 'Gmail';
BUILTIN.add('gmail'); // drafts in the owner's Gmail (gmail.js)
ACCENTS.apppage = '#4f6d8f';
LABELS.apppage = 'App page';
BUILTIN.add('apppage'); // a page of a connected app (app-page.js)
ACCENTS.routine = '#7659c9';
LABELS.routine = 'Routine';
BUILTIN.add('routine'); // starts a routine (agents/routine-card.js)
ACCENTS.feedback = '#a65a8a';
LABELS.feedback = 'Feedback';
BUILTIN.add('feedback');
ACCENTS.repo = '#5d7f9e';
LABELS.repo = 'Repo';
BUILTIN.add('repo'); // a repository made into a board (repo.js)…
ACCENTS.part = '#5d7f9e';
LABELS.part = 'Part';
BUILTIN.add('part'); // …and one part on such a board
ACCENTS.ais = '#1d7f79';
LABELS.ais = 'Connected AIs';
BUILTIN.add('ais'); // what the AIs do over the MCP (ais.js)
ACCENTS.guide = '#6f9a4e';
LABELS.guide = 'Guide';
BUILTIN.add('guide'); // how a board works, for someone new (welcome.js)
ACCENTS.terms = '#5f7d95';
LABELS.terms = 'Privacy';
BUILTIN.add('terms'); // the privacy notice and the agreement, in short (terms.js)
ACCENTS.source = '#5d7f9e';
LABELS.source = 'Source';
BUILTIN.add('source'); // fed by something outside Hetu (source.js)
ACCENTS.api = '#5d7f9e';
LABELS.api = 'API call';
BUILTIN.add('api'); // a request to a service on the internet (api-call.js)
ACCENTS.step = '#7659c9';
LABELS.step = 'Step';
BUILTIN.add('step'); // a step of how agents work (agents/steps.js)
ACCENTS.told = '#7659c9';
LABELS.told = 'Instruction';
BUILTIN.add('told'); // what a board's agent is told (agents/told.js)
ACCENTS.style = '#b3702e';
LABELS.style = 'Style';
BUILTIN.add('style'); // how pictures should look (style.js)
ACCENTS.places = '#4f7d6b';
LABELS.places = 'Picture boxes';
BUILTIN.add('places'); // what goes where in a picture (places.js)
ACCENTS.shot = '#a8587a';
LABELS.shot = 'Video';
BUILTIN.add('shot'); // clips made by Google (shot.js)
ACCENTS.key = '#a07d2c';
LABELS.key = 'Key';
BUILTIN.add('key'); // a saved API key, plugged into what may use it (key.js)
/** Cards that came with a shared board and that the server refuses to anyone but an owner. */
export const OWNERS = {
  arrival: 'Event triggers',
  hook: 'Webhooks',
  send: 'Send webhook cards',
  job: 'Job cards',
  source: 'Source cards',
  api: 'API call cards',
};
export const AI = new Set([
  'ai',
  'paint',
  'ask',
  'route',
  'chain',
  'loop',
  'enter',
  'leave',
  'hook',
  'button',
  'timer',
  'arrival',
  'spot',
  'listen',
  'usage',
  'send',
  'job',
  'source',
  'api',
]); // chains: drawn by ai.js, spot by spot.js, listen by listen.js and usage by usage.js
// A staging copy is <app>_staging: same colour as the app, "(staging)" after its name.
export const STAGING = /_staging$/;
export const baseOf = (app) => app.replace(STAGING, '');
export const accentFor = (app) => {
  const b = baseOf(app);
  return ACCENTS[b] || `hsl(${[...b].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7)} 45% 55%)`;
};
export const labelFor = (app) =>
  STAGING.test(app) ? `${LABELS[baseOf(app)] || baseOf(app)} (staging)` : LABELS[app] || app;
