// What a website's page is given for its links: site/leave.js with when it asks, and which domain counts as the owner's own.
import fs from 'node:fs';
import { inScript } from '../site/text.js';

const LEAVE = fs.readFileSync(new URL('../site/leave.js', import.meta.url), 'utf8');

/** The domain that Hetu's own address is under, so that its other apps count as the owner's: hetu.home.test gives home.test. An address right under an ending
 *  that anyone can have a name under, like example.com or example.co.uk, counts alone. */
export function homeOf(host = '') {
  const over = host.split('.').slice(1).join('.');
  return over.includes('.') && !/^\w{2,3}\.\w{2}$/.test(over) ? over : host;
}
/** The script. It has to come before any card's code. */
export const leaveScript = ({ warn = 'never', home = '' } = {}) =>
  `{ const LEAVE = ${inScript({ warn, home })};\n${LEAVE}}\n`;
