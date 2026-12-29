// Which kinds of card keep versions of what's in them, and whether this one has any. A new kind that does gets a line here and a reader in compare-sources.js.
export const SOURCES = {
  note: (p) => !!p.piece,
  file: (p) => !!p.piece,
  ai: () => true,
  paint: () => true,
  shot: () => true,
  made: (p) => !!p.made,
};
