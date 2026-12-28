// What a File card gives out, by the kind of its file (cards/file-kinds.js): what's in it, as the cards it can go into take it. The first is the usual one,
// and the file itself comes last, so there's no file that goes nowhere.
const TEXT = { name: 'text', type: 'text', label: 'Text out: the words in the file', short: 'Text' },
  PICTURE = { name: 'image', type: 'image', label: 'Picture out: for a Semantic or a Picture card' },
  VIDEO = { name: 'video', type: 'video', label: 'Video out: the picture, for a Filter or a custom card' },
  SOUND = { name: 'sound', type: 'sound', label: 'Sound out: as it plays on the card' },
  WHOLE = { name: 'file', type: 'file', label: 'File out: the file itself, for a custom card', short: 'File' };

const OUT = {
  pdf: [TEXT, WHOLE],
  table: [TEXT, WHOLE],
  text: [TEXT, WHOLE],
  image: [PICTURE, VIDEO, WHOLE],
  drawing: [PICTURE, VIDEO, { ...TEXT, label: 'Text out: the code of the drawing' }, WHOLE],
  model: [
    { ...PICTURE, label: 'Picture out: the model as it’s turned now' },
    { ...VIDEO, label: 'Video out: the model as you turn it' },
    WHOLE,
  ],
  video: [
    { ...VIDEO, label: 'Video out: as it plays on the card' },
    { ...PICTURE, label: 'Picture out: the video as it is then' },
    SOUND,
    WHOLE,
  ],
  audio: [SOUND, WHOLE],
  other: [WHOLE],
};

/** A card's ports. One without a file, or with a kind this page doesn't know, gives nothing. */
export const filePorts = (pane) => ({ in: [], out: Object.hasOwn(OUT, pane.file ?? '') ? OUT[pane.file] : [] });

/** A card with a file open in it (cards/open-rules.js) gives out that file too. */
export const withFile = (pane, ports) =>
  pane?.opened && !ports.out.some((x) => x.name === 'file') ? { ...ports, out: [...ports.out, WHOLE] } : ports;

/** Where a file that's let go over a card goes in: [its outlet, that card's inlet], the first that fits and is free, or null.
 *  into: that card's inlets. taken(name): whether an inlet for one cord has it already. can(outlet, inlet): whether the cord may be. */
export function wayIn(kind, into, taken, can) {
  const all = filePorts({ file: kind }).out;
  for (const out of [...all.filter((x) => x.type === 'file'), ...all])
    // a card with a File socket was made to read files
    for (const inn of into)
      if (inn.type === out.type && !(inn.single && taken(inn.name)) && can(out.name, inn.name))
        return [out.name, inn.name];
  return null;
}
