// The page of somebody who works together on a board (together.js): Hetu's own desk, told by data-with to keep nothing and to ask only its own page (desk/friends/visiting.js).
// All of the desk's files are public, but only these are sent here: what PARTS names and what those import as they start. Anything else is a 404, and has no use there.
import { MADE_SCRIPTS } from '../basics/basics.js';
import { ICON_LINKS } from '../system/icon.js';
import { DESK_FILES, WRITER, deskFile, deskModules, deskVersion, packedFile } from '../system/desk-files.js';

/** What the desk asks for later, by what's on the board. */
export const PARTS = [
    'agents/ai.js',
    'friends/no-keeping.js',
    'friends/shown.js',
    'friends/visiting.js',
    'friends/with-them.js',
    'boards/front.js',
    'boards/tidy.js',
    'cards/lights.js',
    'cards/numbers.js',
    'custom/made.js',
    'sound/sounds.js',
    'sound/synth.js',
    'sound/synth-worklet.js',
    'notes/notes.js',
    'notes/writer.js',
    'video/video.js',
    ...Object.keys(MADE_SCRIPTS), // Hetu's own open cards: numbers, video and ai ask for them by themselves
  ],
  SHEETS = ['desk.css', 'guide/card.css'];
const may = (f) => SHEETS.includes(f) || deskModules(PARTS).includes(f);

export const roomHeaders = (origin) => ({
  'Content-Security-Policy': `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; frame-src ${origin}/card/; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`,
});
/** notice: where Hetu's privacy notice is, if it has one. */
export function roomPage(notice = '') {
  const base = `desk/v/${deskVersion()}/`;
  return `<!doctype html><html lang="en" data-open="" data-with${notice ? ` data-notice="${notice}"` : ''}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="robots" content="noindex">
<title>Hetu, live</title>${ICON_LINKS}<link rel="stylesheet" href="${base}guide/card.css"><link rel="stylesheet" href="${base}desk.css">
${deskModules(PARTS)
  .map((f) => `<link rel="modulepreload" href="${base}${f}">`)
  .join(
    '',
  )}<script type="module" src="${base}friends/no-keeping.js"></script><script type="module" src="${base}desk.js"></script></head><body></body></html>`;
}
/** at: desk/v/<version>/<file>, or the writing box. Answers what sends it, or null. */
export function roomFile(at) {
  if (`/${at}` === WRITER) return (req, res) => packedFile(req, res, 'writer', 'engine.js', 'text/javascript');
  const [, version, f] = /^desk\/v\/([0-9a-f]{12})\/([a-z]+(?:\/[a-z0-9-]+)?\.(?:js|css))$/.exec(at) || [];
  return f && Object.hasOwn(DESK_FILES, `/desk/${f}`) && may(f)
    ? (req, res) => deskFile(req, res, `/desk/${f}`, version)
    : null;
}
