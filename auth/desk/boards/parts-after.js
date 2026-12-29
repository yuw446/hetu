// The parts of the desk that are fetched once a board stands, so that they're there when they're needed (desk.js). Which ones goes by who is here and what this Hetu has.
import { OPEN, WITH } from '../shared/api.js';

/** S: what the server said when the desk opened. */
export const partsAfter = (S) => [
  'boards/front.js',
  ...(S.notes ? ['notes/notes.js'] : []),
  'video/video.js',
  'cards/numbers.js',
  'cards/lights.js',
  ...(WITH ? [] : ['cards/home-light.js', 'sound/midi.js']),
  'boards/tidy.js',
  ...(OPEN ? [] : ['cards/happen.js']),
  ...(OPEN ? [] : ['cards/page.js']),
  ...(S.ai && !OPEN ? ['video/spot.js', 'sound/listen.js'] : []),
  ...(WITH
    ? ['custom/made.js']
    : OPEN
      ? ['agents/ai.js', 'settings/keys.js', 'custom/made.js']
      : [
          'cards/records.js',
          ...(S.items ? ['cards/items.js', 'cards/things.js'] : []),
          ...(S.words ? ['notes/words.js'] : []),
          ...(S.thoughts ? ['cards/garden.js'] : []),
          ...(S.shots ? ['cards/shot.js'] : []),
          ...(S.styles ? ['cards/style.js'] : []),
          'cards/places.js',
          ...(S.flyers ? ['cards/flyer.js'] : []),
          ...(S.gmail ? ['cards/gmail.js'] : []),
          ...(S.linked ? ['cards/app-page.js'] : []),
          ...(S.routines ? ['agents/routine-card.js'] : []),
          'custom/made.js',
          'settings/settings.js',
          'settings/keys.js',
          'settings/connect.js',
          ...(S.owner ? ['settings/docs.js'] : []),
          'boards/history.js',
          'settings/feedback.js',
          'notes/paste.js',
          'agents/tour.js',
          'agents/come-look.js',
          ...(S.owner ? ['agents/steps.js'] : []),
          'repos/repo.js',
          ...(S.library ? ['cards/library.js'] : []),
          ...(S.home ? [] : ['boards/boardfile.js']),
        ]),
];
