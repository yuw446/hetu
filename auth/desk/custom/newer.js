// New versions of custom cards that go in at once (src/agents/new-versions.js): the switch in Settings, and a notice with Revert each time one did.
import { api } from '../shared/api.js';
import { endToast, isToast, toastList } from '../shared/toast.js';

const TOLD = 'hetu-newer-told', // what this tab has told, so loading the page again doesn't tell it again
  KEEP = 100,
  LASTS = 20_000; // ms: longer than other notices, since there's something to look at first

/** What the notice shows once these came in: rows by card, [{ id, version, from }]. A card that changed again keeps the version it had before the first of them, as long as the notice is up. */
export function joined(rows, came) {
  const all = new Map(rows.map((r) => [r.id, r]));
  for (const x of came) {
    const had = all.get(x.id);
    all.delete(x.id);
    all.set(x.id, had?.version === x.from ? { ...(had.rows ? { rows: had.rows } : {}), ...x, from: had.from } : x);
  }
  return [...all.values()];
}

let desk = null, // { el, iconButton, S, titleOf(pane), iconOf(pane), accentOf(pane), goPinned(card), made }
  look = () => {}, // ask the server at once what changed
  on = false,
  rows = [],
  box = null;
export const begin = (its) => void (desk = its);

const told = () => {
  try {
    return JSON.parse(sessionStorage.getItem(TOLD)) || [];
  } catch {
    return [];
  }
};
const send = async (path, body) => {
  const r = await api(`/desk/api/made/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => null),
    x = await r?.json().catch(() => null);
  return r?.ok && x ? x : { error: x?.error || 'That didn’t work. Try again in a moment.' };
};
const panesOf = (id) =>
  desk.S.boards.flatMap((b) => b.layout.panes.filter((p) => p.made === id).map((p) => ({ p, b })));
const nameOf = (id) => {
  const at = panesOf(id)[0];
  return at ? desk.titleOf(at.p) : desk.S.made.find((m) => m.id === id)?.name || 'A card';
};

/** Which rows Revert leaves as they are, and where the copy is (records.js). */
const rowsSay = (titles) =>
  titles?.length
    ? `Rows in ${titles.map((x) => `“${x}”`).join(', ')} stay. The copy from before is there, under “Name and columns”.`
    : '';

/** Back to an older version of a card's code (to), while the one that was seen is still in use. The cards stop meanwhile, so that what they have is saved first and
 *  nothing is saved over what comes back. */
export async function backTo(id, to, version) {
  const ids = panesOf(id).map(({ p }) => p.id),
    go = () => send(`${id}/revert`, { to, version }),
    r = desk.made.here ? await desk.made.here.replacing(ids, go) : await go();
  look({ back: true });
  return r;
}
/** The press on Revert. Its row stays, and says so. */
async function revert(row, e) {
  const button = e.currentTarget;
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  const r = await backTo(row.id, row.from, row.version);
  if (r.error) row.bad = `Not reverted. ${r.error}`;
  else {
    delete row.bad;
    row.back = [
      `Back to version ${row.from}.`,
      r.data ? 'What it saved is back too.' : '',
      rowsSay(row.rows),
      r.cords?.left ? 'Some cords couldn’t be plugged in again.' : '',
    ];
  }
  show();
}
function show() {
  const said = (parts, by = ' ') => parts.filter(Boolean).join(by),
    news = rows.filter((r) => !r.back).length;
  box = toastList(desk, {
    over: box,
    all: isToast(box) && 'all' in box.dataset,
    lasts: LASTS,
    head: news ? `${news} new ${news === 1 ? 'version' : 'versions'}` : 'All reverted',
    // The newest first.
    rows: rows.toReversed().map((row) => {
      const at = panesOf(row.id),
        here = at.find(({ b }) => b.id === desk.S.current) || at[0],
        name = nameOf(row.id);
      return {
        icon: here ? desk.iconOf(here.p) : 'made',
        colour: here ? desk.accentOf(here.p) : 'inherit',
        text: name,
        go: here && (() => desk.goPinned(here.p.id)),
        more: row.back
          ? said(row.back).replace(/^([^.]*)\.$/, '$1')
          : said(
              [
                rows.length === 1 ? 'New version' : '',
                here && here.b.id !== desk.S.current ? `On “${here.b.name}”` : '',
                row.rows?.length ? `If you revert, r${rowsSay(row.rows).slice(1)}` : '',
              ],
              ' · ',
            ),
        bad: row.bad,
        act: row.back
          ? null
          : {
              label: 'Revert',
              icon: 'undo',
              about: `Revert “${name}” to version ${row.from}`,
              go: (e) => revert(row, e),
            },
      };
    }),
  });
}
/** What the server says with every look for changes: { on, done }, or nothing for someone who has no such switch. */
export function heard(now, again) {
  if (!now || !desk) return;
  look = again;
  on = now.on;
  const known = told(),
    key = (x) => `${x.id} ${x.version}`,
    came = now.done.filter((x) => !known.includes(key(x))),
    up = isToast(box);
  if (!up) rows = [];
  // One that was undone or saved over elsewhere has nothing to revert here any more.
  const stay = rows.filter((r) => r.back || came.some((x) => x.id === r.id) || now.done.some((x) => key(x) === key(r)));
  if (!came.length && stay.length === rows.length) return;
  if (box?.querySelector('[aria-busy]')) return; // the next look tells it
  rows = joined(stay, came);
  try {
    sessionStorage.setItem(TOLD, JSON.stringify([...known, ...came.map(key)].slice(-KEEP)));
  } catch {}
  if (rows.length) show();
  else if (up) endToast();
}
/** The switch, as a row of Settings. */
export const row = (settingRow) =>
  settingRow({
    id: 'set-newer',
    name: 'Use new card versions at once',
    about:
      'When an AI has a new version of a card, it goes in without a press, and a notice lets you revert it. Older versions stay in the card version history. It still waits when it asks a new site, when the card is sensitive or its code came from someone else, when you’re editing the code, when the AI read text from outside Hetu, and when a Job card made it. A card that can change rows in a Records card gets one a day this way. It works also while “Ask before AIs change my boards” is on.',
    on,
    set: async (v) => {
      const r = await send('at-once', { on: v });
      if (r.error) return r.error;
      on = r.on;
      return true;
    },
  });
