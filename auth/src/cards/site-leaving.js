// What a website's page is given for its links: site/leave.js with when it asks, and which domain counts as the owner's own.
import fs from 'node:fs';
import { inScript } from '../site/text.js';

const LEAVE = fs.readFileSync(new URL('../site/leave.js', import.meta.url), 'utf8');

export { homeOf } from '../../desk/cards/leaving-rules.js';
/** The script. It has to come before any card's code. */
export const leaveScript = ({ warn = 'never', home = '' } = {}) =>
  `{ const LEAVE = ${inScript({ warn, home })};\n${LEAVE}}\n`;
