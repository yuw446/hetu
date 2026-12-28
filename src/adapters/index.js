// The apps the graph pulls from. To add one: write an adapter with `name` and `pull(cfg)`, export it here,
// and give it a URL and token in .env. An app with no URL set is skipped.
import * as invento from './invento.js';
import * as garden from './garden.js';
import * as erb from './erb.js';
import * as pieces from './pieces.js';
import * as todo from './todo.js';
import * as desk from './desk.js';

export const adapters = [
  { ...invento, enabled: (cfg) => !!cfg.INVENTO_URL },
  { ...garden, enabled: (cfg) => !!cfg.GARDEN_URL },
  { ...erb, enabled: (cfg) => !!cfg.ERB_URL },
  { ...pieces, enabled: (cfg) => !!cfg.PIECES_URL },
  { ...todo, enabled: (cfg) => !!cfg.TODO_URL },
  { ...desk, enabled: (cfg) => !!String(cfg.AUTH_ADMIN_TOKEN || '').trim() }, // after pieces: its note cards link to notes
];
