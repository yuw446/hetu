// Lines that only some custom cards' pages get, those whose code names them: they're many, and most cards need none.
import fs from 'node:fs';

/** A file of the desk's as one constant of the page's own script. */
const packed = (name, file, gives) =>
  `const ${name} = (() => {\n${fs.readFileSync(new URL(`../../desk/${file}`, import.meta.url), 'utf8').replace(/^export /gm, '')}\nreturn { ${gives} };\n})();`;
const SPACE = packed('SPACE', 'guide/view3d.js', 'makeSpace, makeGumball, turnedAxes'),
  EFFECTS = packed('EFFECTS', 'video/gpu.js', 'makeEffects'),
  TINT = packed('TINT', 'shared/tint.js', 'tintField');
const IN_3D = /\bhetu\s*\.\s*(?:space|gumball|axes)\b/,
  ON_VIDEO = /\bhetu\s*\.\s*effects\b/,
  WITH_CODE = /\bhetu\s*(?:\?\s*)?\.\s*code\b/;

const DRAWN = {
  part: [],
  film: [['const EFFECTS = null;', EFFECTS]],
  space: [
    ['const EFFECTS = null;', EFFECTS],
    ['const SPACE = null;', SPACE],
  ],
};
/** The kinds of page a card written for Hetu can have → what goes where in it. One in 3D gets both, and each comes with and without colours for code. */
export const EXTRAS = {
  ...DRAWN,
  ...Object.fromEntries(Object.entries(DRAWN).map(([k, all]) => [`${k}-code`, [...all, ['const TINT = null;', TINT]]])),
};
export const pageFor = (code) =>
  (IN_3D.test(code) ? 'space' : ON_VIDEO.test(code) ? 'film' : 'part') + (WITH_CODE.test(code) ? '-code' : '');
