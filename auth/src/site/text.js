// What's written into the pages of websites, made safe there (src/cards/site.js, site-board.js).

/** Why something can't go on a website, in words for its owner. */
export class No extends Error {}

export const escaped = (s) =>
  String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
/** A value written into the script, where no text can end it. */
export const inScript = (v) =>
  JSON.stringify(v ?? null)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
