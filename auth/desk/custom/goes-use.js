// The one press that uses the new versions of several cards that go together (goes-with.js), or leaves all of them, from under any of the cards. It's the
// Apply, or the Cancel, of the suggestion that holds them (src/agents/board-offers.js).
import { listed } from '../agents/read-for.js';
import { api } from '../shared/api.js';
import { pressAt, pressOf } from './goes-with.js';
import { toastList } from '../shared/toast.js';

const press = async (goes, body) => {
  const r = await api(`/desk/api/${pressAt(goes)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => null),
    x = await r?.json().catch(() => null);
  return r?.ok ? '' : x?.error || 'That didn’t work. Try again in a moment.';
};
/** What was used, with Undo, where the press was: the chat it's from may not be open. */
function told(kit, goes, name, back) {
  const text = [name, ...goes.with.map((x) => x.name)],
    row = { icon: 'check', colour: 'inherit', text: listed(text) };
  let box = null;
  const show = () => {
    box = toastList(kit, { over: box, rows: [row] });
  };
  row.more = `${text.length} new versions in use`;
  row.act = {
    label: 'Undo',
    icon: 'undo',
    about: `Undo the new versions of ${listed(text)}`,
    go: async (e) => {
      const b = e.currentTarget;
      b.disabled = true;
      const { ok, error } = await back(goes);
      if (!ok) row.bad = error;
      else {
        delete row.bad;
        delete row.act;
        row.more = 'Back to the versions from before';
      }
      show();
    },
  };
  show();
}

/** desk: { dirty, flush(), lookForChanges() }. Answers { use(goes, name), take(goes), back(goes), leave(goes) }, which answer { ok, error }. */
export function makeGoes(kit, desk) {
  const saved = async () => {
    if (desk.dirty.size) await desk.flush();
    return desk.dirty.size ? 'The board isn’t saved yet. Try again in a moment.' : '';
  };
  const sends = async (goes, body, first = saved) => {
    const no = (await first()) || (await press(goes, body));
    desk.lookForChanges();
    return { ok: !no, error: no };
  };
  /** All of them, as one, without a word: "Update all" (updates.js) says it with what else it took. */
  const take = (goes) => sends(goes, pressOf(goes, 'POST'));
  /** The versions from before, for all of them. */
  const back = (goes) => sends(goes, { do: 'undo', id: goes.all.id });
  return {
    ...{ take, back },
    /** All of them, as one. name: this card's. */
    use: async (goes, name) => {
      const r = await take(goes);
      if (r.ok) told(kit, goes, name, back);
      return r;
    },
    /** None of them. */
    leave: (goes) => sends(goes, pressOf(goes, 'DELETE'), () => ''),
  };
}
