// A board made of a repo, once the repo has moved on: asking what's new, and saying so. The rules are in repo-news.js.
//
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { grows } from '../boards/growing.js';
import { merge } from '../boards/merge.js';
import { icon } from '../shared/icons.js';
import { api, OPEN } from '../shared/api.js';

export function makeMovingOn(desk) {
  const {
    iconOf,
    accentOf,
    fill,
    el,
    iconButton,
    S,
    dirty,
    here,
    cacheSave,
    soil,
    gather,
    refresh,
    flushSoon,
    flush,
    absorb,
    ui,
    flash,
    helpers,
    openPart,
    titleOf,
    unfocus,
  } = desk;
  // ---------- a board made of a repo, once the repo has moved on (repo-news.js) ----------
  /** Whether a board shows a repo's parts. Only its owner can have it read again. */
  const ofRepo = (b) => !OPEN && !S.home && S.settings.canDev && b.layout.panes.some((p) => p.app === 'part' && p.part);
  const LATER = 'hetu-desk:news-later',
    DAY = 24 * 3600_000; // the boards they said "not now" on: id → until when
  const putOff = () => {
    try {
      return JSON.parse(localStorage.getItem(LATER)) || {};
    } catch {
      return {};
    }
  };
  const repoSeen = new Map(); // a board's id → when GitHub was asked about it, so that going back and forth doesn't ask again
  /** Ask whether the open board's repo has newer code, and say so in a bar at the bottom. asked: they want to know now. */
  async function seeRepo(asked = false) {
    const b = here();
    if (ui.news.dataset.board !== b.id) {
      ui.news.hidden = true;
      ui.news.dataset.board = b.id;
    }
    if (
      !ofRepo(b) ||
      S.offline ||
      (!asked && (Date.now() - (repoSeen.get(b.id) || 0) < 10 * 60_000 || putOff()[b.id] > Date.now()))
    )
      return;
    repoSeen.set(b.id, Date.now());
    if (dirty.has(b.id)) await flush().catch(() => {});
    const r = await api(`/desk/api/boards/${b.id}/repo${asked ? '?again' : ''}`).then(
      async (x) => ({ ...(await x.json()), ok: x.ok }),
      () => ({ error: 'GitHub can’t be asked just now. Try again.' }),
    );
    if (here() !== b) return repoSeen.delete(b.id);
    if (asked) return r.behind ? askNews() : flash(r.error || 'This board is up to date with the code on GitHub.');
    if (!r.ok || !r.behind) return;
    const [name] = r.repo.split('/').slice(-1),
      close = () => {
        ui.news.hidden = true;
      };
    fill(
      ui.news,
      el('span', { role: 'status' }, `${name} has newer code than this board`),
      el(
        'button',
        { type: 'button', class: 'picked-fold', 'aria-haspopup': 'dialog', onclick: askNews },
        'See what changed',
      ),
      iconButton('close', 'Not now', () => {
        close();
        try {
          localStorage.setItem(
            LATER,
            JSON.stringify({
              ...Object.fromEntries(Object.entries(putOff()).filter(([, t]) => t > Date.now())),
              [b.id]: Date.now() + DAY,
            }),
          );
        } catch {}
      }),
    );
    ui.news.hidden = false;
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && desk.stage) seeRepo();
  });
  /** Show what an update would change, and do it when they say so. */
  async function askNews() {
    if (S.focused) unfocus();
    const b = here(),
      from = document.activeElement,
      saved = async () => {
        await flush();
        return !dirty.has(b.id);
      };
    if (!(await saved())) return flash('The board couldn’t be saved just now, so it can’t be updated yet. Try again.');
    await openPart('repos/repo-news.js', ({ openNews }) => {
      if (here() !== b || document.querySelector('dialog[open]')) return;
      const was = structuredClone(b.layout);
      openNews(helpers, {
        id: b.id,
        layout: was,
        can: saved,
        room: async (all) => (await grows(all - b.layout.panes.length, b)) && saved(),
        restore: from === document.body ? null : from,
        lookOf: (p) => ({ title: titleOf(p), icon: iconOf(p), accent: accentOf(p) }),
        done: (theirs, said) => {
          const before = structuredClone(b.layout),
            after = structuredClone(theirs.layout);
          absorb(b, theirs);
          cacheSave();
          repoSeen.set(b.id, Date.now());
          fill(
            ui.news,
            el('span', { role: 'status' }, `Updated: ${said.charAt(0).toLowerCase()}${said.slice(1)}`),
            el(
              'button',
              {
                type: 'button',
                class: 'picked-fold',
                onclick: () => {
                  // What they did since the update stays; only the update is taken back.
                  ui.news.hidden = true;
                  if (desk.stage) gather(desk.stage, false);
                  b.layout = { ...merge(after, b.layout, before), camera: b.layout.camera };
                  soil(b.id);
                  desk.steps.know(b);
                  refresh();
                  cacheSave();
                  flushSoon();
                },
              },
              icon('undo'),
              'Put it back',
            ),
            iconButton('close', 'Keep it updated', () => {
              ui.news.hidden = true;
            }),
          );
          ui.news.hidden = false;
        },
      });
    });
  }

  return { ofRepo, seeRepo, askNews };
}
