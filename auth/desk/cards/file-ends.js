// What kind a file is, by the ending of its name, and how big one of each kind may be to be shown. The board itself needs this, so it asks for no other file.
const MB = 1024 * 1024;
const ENDS = {
  model: 'glb gltf stl obj ply 3mf',
  pdf: 'pdf',
  table: 'csv tsv',
  image: 'jpg jpeg png gif webp avif heic heif',
  drawing: 'svg',
  video: 'mp4 m4v webm mov',
  audio: 'mp3 m4a wav ogg flac',
  text: 'txt md log json js mjs cjs ts tsx jsx css html htm xml yml yaml toml ini conf py ino c h cpp hpp cs java kt swift go rs rb php lua sh sql gcode scad srt vtt tex diff patch',
};
const KINDS = new Map(Object.entries(ENDS).flatMap(([kind, ends]) => ends.split(' ').map((e) => [e, kind])));
/** Bytes. A picture, video or sound comes as in a note, by the browser itself. */
export const MOST = { drawing: 2 * MB, model: 50 * MB, pdf: 50 * MB, table: 5 * MB, text: 2 * MB };

/** Pictures the server hands over as a download, so the card fetches them itself. HEIC, an iPhone's photos, only shows in Safari. */
export const FETCHED = new Set(['svg', 'heic', 'heif']);
export const MOST_FETCHED = 25 * MB;

export const endOf = (name) => (/\.([a-z0-9]{1,10})$/i.exec(name)?.[1] || '').toLowerCase();
const TYPES = {
  pdf: 'application/pdf',
  glb: 'model/gltf-binary',
  gltf: 'model/gltf+json',
  stl: 'model/stl',
  obj: 'model/obj',
  '3mf': 'model/3mf',
  csv: 'text/csv',
  tsv: 'text/tab-separated-values',
  html: 'text/html',
  svg: 'image/svg+xml',
  json: 'application/json',
  jpg: 'image/jpeg',
  mov: 'video/quicktime',
  m4v: 'video/mp4',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
};
/** What a file is called where another app takes it. */
export const typeOf = (name) => {
  const end = endOf(name),
    kind = kindOf(name);
  return (
    TYPES[end] ||
    (['image', 'video', 'audio'].includes(kind)
      ? `${kind}/${end}`
      : kind === 'text'
        ? 'text/plain'
        : 'application/octet-stream')
  );
};
/** 'other' is one Hetu can't show. */
export const kindOf = (name) => KINDS.get(endOf(name)) || 'other';
