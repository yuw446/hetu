// "Keep on <computer>" in a board's menu: a switch for each computer that keeps boards. The server's side is in src/boards/kept.js.
import { redrawMenu } from '../shared/menu.js';

export function makeKeepSwitch(desk, { S, api, flash, flush, dirty }) {
  /** What was pressed and isn't on Hetu yet, by computer and board. The switch shows it at once, and goes back if it fails. */
  const wanted = new Map();
  const keyOf = (c, b) => `${c.id} ${b.id}`;
  const isKept = (c, b) => !!(S.keepers || []).find((k) => k.id === c.id)?.boards.includes(b.id);
  const shown = (c, b) => wanted.get(keyOf(c, b)) ?? isKept(c, b);

  const keepItems = (b) =>
    S.home
      ? []
      : (S.keepers || []).map((c) => ({
          label: `Keep on ${c.name}`,
          icon: 'pin',
          stays: true,
          get checked() {
            return shown(c, b);
          },
          disabled: S.offline,
          onSelect: () => keep(c, b, !shown(c, b)),
        }));

  async function keep(c, b, on) {
    const key = keyOf(c, b),
      underWay = wanted.has(key);
    wanted.set(key, on);
    if (underWay) return; // the one before sends this too, once it's through
    let problem = '';
    while (!problem && wanted.get(key) !== isKept(c, b)) problem = await send(c, b, wanted.get(key));
    wanted.delete(key);
    if (problem) {
      flash(problem);
      redrawMenu();
    } else if (isKept(c, b))
      flash(`${b.name} is kept on ${c.name}. To open it without internet, use the Hetu icon in the Mac’s menu bar.`);
  }
  /** Gives what went wrong, in words, or ''. */
  async function send(c, b, on) {
    if (on && dirty.has(b.id)) {
      clearTimeout(desk.saveTimer);
      await flush();
    } // a new board has to be there first
    const r = await api(`/desk/api/computers/${c.id}/boards/${encodeURIComponent(b.id)}`, {
        method: on ? 'PUT' : 'DELETE',
      }).catch(() => null),
      j = await r?.json().catch(() => null);
    if (!r?.ok || !j?.keepers) return j?.error || 'That didn’t work. Try again when you’re online.';
    S.keepers = j.keepers;
    return isKept(c, b) === on ? '' : 'That didn’t work. Try again in a moment.';
  }
  return keepItems;
}
