// Hetu Room, a draft: a board's cards in a 3D room (app.js). This is the program itself, which opens only Hetu and takes no arguments.
// try/main.js starts the same app on a test copy, for the tests.
import { app } from 'electron';
import path from 'node:path';
import { unknown } from './args.js';
import { start } from './app.js';

const bad = unknown(process.argv, {
  packaged: app.isPackaged,
  here: import.meta.dirname,
  resolve: path.resolve,
  has: (s) => app.commandLine.hasSwitch(s),
});
if (bad) {
  console.error(`Hetu Room doesn’t start with ${bad.split('=')[0]}.`);
  app.exit(2);
} else if (!app.requestSingleInstanceLock()) app.exit(0);
else start({ hetu: 'https://hetu.home.test' });
