// Prints a link that opens a Hetu at home, signed in as its owner. It works once, for 15 minutes. home.sh runs it, in the container.
import { newCode } from './door.js';
import { homeOf, CODE_FILE } from './settings.js';

const base = homeOf(process.env);
if (!base) {
  console.error('This Hetu isn’t one at home, so people sign in with Google.');
  process.exit(1);
}
console.log(`${base}/door/#${newCode(CODE_FILE)}`);
