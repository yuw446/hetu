// Loading the boards when the desk opens, and the copy that this device keeps of them.
//
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { joinSaved } from './merge.js';
import { api, OPEN } from '../shared/api.js';
import { beginWhose } from '../shared/whose.js';
import { endVisit, tidyKept, visitOver } from '../shared/kept.js';
import { inPlace } from '../cards/system-rules.js';
import { fromKept, keepBoards } from './kept-boards.js';
import { LAYOUT_VERSION } from './layout.js';
import { modes } from '../settings/modes.js';
import { apart } from '../custom/apart.js';
import { boardAtStart, keepHere } from './newtab.js';

export function makeLoading(desk) {
  const { S, dirty, keepPlaces } = desk;
  const cacheKey = (email) => `hetu-desk:${email}`;

  function cacheSave() {
    desk.atRest(cacheNow);
  }
  function cacheNow() {
    if (OPEN || S.home) {
      try {
        localStorage.setItem(S.home ? 'hetu-home:last' : 'hetu-open:last', S.current);
      } catch {}
      return;
    } // its boards are already kept on this device (local.js, ../home)
    keepHere(S.current);
    try {
      keepBoards(
        (text) => localStorage.setItem(cacheKey(S.email), text),
        (boards) =>
          JSON.stringify({
            boards,
            whose: S.whose,
            profile: S.profile,
            worked: S.worked,
            person: S.person,
            known: S.boards.map((b) => b.id),
            apps: S.apps,
            settings: S.settings,
            ours: S.ours,
            terms: S.terms,
            notes: S.notes,
            ai: S.ai,
            made: S.made,
            keys: S.keys,
            inventory: S.inventory,
            items: S.items,
            site: S.site,
            friends: S.friends,
            tasks: S.tasks,
            words: S.words,
            thoughts: S.thoughts,
            shots: S.shots,
            styles: S.styles,
            bar: S.bar,
            owner: S.owner,
            chats: S.chats,
            makes: S.makes,
            library: S.library,
            packages: S.packages,
            connectors: S.connectors,
            makers: S.makers,
            fresh: [...S.fresh],
            opened: desk.unopened.unsent(),
            dirty: [...dirty],
          }),
        { boards: S.boards, unsent: dirty, open: S.current },
      );
      localStorage.setItem('hetu-desk:last', JSON.stringify({ email: S.email, current: S.current }));
    } catch {} // private browsing or full: the desk still works, it just won't open offline
  }

  /** asked: the board the page's address names, so that it's the first one drawn. */
  async function load(asked = '') {
    let last = OPEN
      ? {
          current: (() => {
            try {
              return localStorage.getItem('hetu-open:last');
            } catch {
              return '';
            }
          })(),
        }
      : (() => {
          try {
            return JSON.parse(localStorage.getItem('hetu-desk:last') || 'null');
          } catch {
            return null;
          }
        })();
    let server = null;
    try {
      let r;
      // Too many requests at once are refused for a moment (deploy/nginx-hetu.conf), and one may never be answered.
      for (let tries = 0; tries < 4; tries++) {
        const early = window.hetuState;
        window.hetuState = null; // asked for by the page itself (src/system/watch.js), before this file was here
        r =
          (await early?.catch(() => null)) ||
          (await api('/desk/api/state', {
            headers: { accept: 'application/json' },
            signal: AbortSignal.timeout(15_000),
          }));
        if (r.status !== 429 && r.status !== 503) break;
        await new Promise((go) => setTimeout(go, 1500));
      }
      if (r.status === 401) {
        S.leaving = true;
        location.href = '/';
        return false;
      }
      if (r.ok) server = await r.json();
    } catch {} // offline: open from this device's copy
    if (server && !OPEN && !server.home && tidyKept(server)) {
      S.leaving = true;
      location.reload();
      return false;
    }
    if (!server && !OPEN) visitOver();
    if (server?.home) {
      last = {
        current: (() => {
          try {
            return localStorage.getItem('hetu-home:last');
          } catch {
            return '';
          }
        })(),
      };
    }
    const cached =
      OPEN || server?.home
        ? null
        : (() => {
            try {
              return JSON.parse(localStorage.getItem(cacheKey(server?.email || last?.email || '')) || 'null');
            } catch {
              return null;
            }
          })();
    if (cached) cached.boards = fromKept(cached.boards);
    if (server) {
      S.email = server.email;
      S.whose = server.whose || '';
      S.profile = server.profile || '';
      S.worked = !!server.worked;
      S.kept = !!server.kept;
      S.visit = server.visit ? Date.now() + server.visit : 0;
      S.workAis = server.workAis || 0;
      S.person = server.person || server.email;
      S.apps = server.apps;
      S.boards = server.boards;
      S.settings = server.settings || S.settings;
      S.terms = server.terms || null;
      S.notes = !!server.notes;
      S.ai = !!server.ai;
      S.keys = !!server.keys;
      S.linked = !!server.linked;
      S.inventory = !!server.inventory;
      S.items = !!server.items;
      S.words = !!server.words;
      S.tasks = !!server.tasks;
      S.thoughts = !!server.thoughts;
      S.shots = !!server.shots;
      S.styles = !!server.styles;
      S.bar = server.bar || null;
      S.flyers = !!server.flyers;
      S.site = !!server.site;
      S.friends = !!server.friends;
      S.routines = server.routines || null;
      S.gmail = !!server.gmail;
      S.owner = !!server.owner;
      S.chats = S.owner || !!server.chats; // the chats of cards
      S.workComputers = server.workComputers || 0;
      S.apart = server.apart;
      S.makes = !!server.makes;
      S.ais = !!server.ais;
      S.passkeys = !!server.passkeys;
      S.vouch = server.vouch || null;
      S.sensitive = server.sensitive || null;
      S.made = server.made || [];
      S.library = server.library || null;
      S.packages = server.packages || null;
      S.shelf = server.shelf || '';
      S.connectors = server.connectors || [];
      S.draws = server.draws || [];
      S.keepers = server.keepers || [];
      S.shared = server.shared || [];
      S.back = server.back || [];
      S.home = server.home || null;
      S.trusts = server.trusts || [];
      S.shut = server.shut;
      S.wishes = server.wishes;
      S.talks = server.talks;
      S.makers = server.makers || {};
      S.ours = server.ours || {};
      S.adds = server.adds; // for who works together on someone else's board: the kinds of card they can add there
      S.given = server.given || []; // signed out: the boards that come with Hetu, for its menu
      desk.unopened.hear(S.makers, cached?.opened);
      for (const b of S.boards) b.base = structuredClone(b.layout);
      // Changes made here while offline are kept, on top of what changed elsewhere in the meantime, and sent.
      for (const id of cached?.dirty || []) {
        const mine = cached.boards.find((b) => b.id === id);
        if (!mine) continue;
        const i = S.boards.findIndex((b) => b.id === id);
        if (i >= 0) {
          const { version, base, ai } = S.boards[i];
          S.boards[i] = {
            ...mine,
            version,
            base,
            ai,
            layout: mine.version === version ? mine.layout : joinSaved(mine.base, mine.layout, structuredClone(base)),
          };
        } else S.boards.push({ ...mine, version: 0 });
        dirty.add(id);
      }
    } else if (cached) {
      S.email = last.email;
      S.whose = cached.whose || '';
      S.profile = cached.profile || '';
      S.worked = !!cached.worked;
      S.person = cached.person || last.email;
      S.apps = cached.apps || [];
      S.boards = cached.boards || [];
      S.settings = cached.settings || S.settings;
      S.ours = cached.ours || {};
      S.terms = cached.terms || null;
      S.notes = !!cached.notes;
      S.ai = !!cached.ai;
      S.keys = !!cached.keys;
      S.linked = !!cached.linked;
      S.inventory = !!cached.inventory;
      S.items = !!cached.items;
      S.words = !!cached.words;
      S.tasks = !!cached.tasks;
      S.thoughts = !!cached.thoughts;
      S.shots = !!cached.shots;
      S.styles = !!cached.styles;
      S.bar = cached.bar || null;
      S.flyers = !!cached.flyers;
      S.site = !!cached.site;
      S.friends = !!cached.friends;
      S.routines = null; // they're the server's, so not without it
      S.gmail = !!cached.gmail;
      S.owner = !!cached.owner;
      S.chats = S.owner || !!cached.chats;
      S.makes = !!cached.makes || S.owner;
      S.ais = false;
      S.made = cached.made || [];
      S.library = cached.library || null;
      S.packages = cached.packages || null;
      S.connectors = cached.connectors || [];
      S.makers = cached.makers || {};
      S.fresh = new Set(cached.fresh || []);
      S.offline = true;
      for (const id of cached.dirty || []) dirty.add(id);
    } else {
      return false;
    }
    if (!OPEN && !S.home)
      beginWhose(S.whose, {
        told: !!server,
        away() {
          S.leaving = true;
          cacheSave();
          location.reload();
        },
      });
    if (server?.visit) endVisit(server.visit);
    modes.begin(OPEN || S.home ? '' : S.email);
    // Hetu Room opens cards with a key in the address, which stays on this one.
    apart.begin(OPEN || S.home || S.offline || globalThis.hetuFrameKey ? [] : S.apart, () =>
      (S.boards.find((b) => b.id === S.current)?.layout.panes || []).filter((p) => p.app === 'made').map((p) => p.id),
    );
    // What this page knows goes by its own version, whatever a kept copy says: layout.js takes a lower one for an older page.
    for (const b of S.boards) if (b.base) b.layout.v = LAYOUT_VERSION;
    for (const b of S.boards) b.layout.cables ||= []; // a copy this device kept from before there were cords
    S.boards.sort(inPlace);
    const single = OPEN || S.home; // its boards are for one tab
    S.current =
      server?.welcome || boardAtStart(S.boards, { asked, last: last?.current }, single ? () => null : undefined);
    if (!single) keepHere(S.current);
    S.welcomed = !!server?.welcome;
    S.unseen = new Set(server?.beside); // boards someone new was given: each shows all of itself the first time they go there
    if (dirty.size) desk.flushSoon();
    if (!OPEN) {
      desk.showScheme();
      desk.showLook();
    }
    desk.showMarks();
    desk.showStrong();
    desk.showMotion();
    desk.keepSteps();
    keepPlaces();
    return true;
  }

  return { cacheSave, load };
}
