// What a website looked like when it went online: a small picture, kept beside the page so that its owner's window can show it before an update
// (desk/settings/site-look.js). It comes from the owner's own browser and only goes back there. No visitor's request reads it.

const MOST = 300_000; // characters. The window sends far fewer, as nginx only lets 64 KB through (desk/settings/site-look.js)
/** A JPEG in a data: address, and nothing else. */
export const isPicture = (v) =>
  typeof v === 'string' && v.length <= MOST && /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(v);

/** A place for it, also in a list of websites from before there was one. */
export function keepPictures(db) {
  const columns = db.prepare('PRAGMA table_info(desk_site)').all();
  if (!columns.some((c) => c.name === 'picture'))
    db.exec("ALTER TABLE desk_site ADD COLUMN picture TEXT NOT NULL DEFAULT ''");
}
