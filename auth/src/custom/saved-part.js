// What the page of a card gets when its code states what it saves: the three desk files that check that and convert older data (desk/custom/made-convert.js), as text.
import fs from 'node:fs';
import { statedIn } from '../../desk/custom/schema.js';

const files = ['fits.js', 'schema.js', 'made-convert.js']
  .map((f) =>
    fs
      .readFileSync(new URL(`../../desk/custom/${f}`, import.meta.url), 'utf8')
      .replace(/^import .*$/gm, '')
      .replace(/^export /gm, ''),
  )
  .join('\n');
/** Changes when those files do, for the address of the pages (EDITION in made.js). */
export const SAVED_PART = `(() => {${files}\nreturn makeConvert;\n})()`;
/** For made-frame.js, on one line so the card's own lines keep their numbers: { code, says }, or '' when the code states nothing that can be used. */
export function savedPart(body) {
  const x = statedIn(body);
  return x?.schema
    ? JSON.stringify({ code: SAVED_PART, says: { kind: x.kind, schema: x.schema } }).replace(/</g, '\\u003c')
    : '';
}
