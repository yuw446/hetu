// "Delete what it saved…" in a custom card's menu: all of it, or only what it had before. workshop.js knows if that's allowed now.
import { OPEN } from '../shared/api.js';

export function makeSavedItem({ S, made, flash, maySaved, emptySaved }) {
  async function forgetSaved(id) {
    if (!(await maySaved(id))) return;
    const r = await made.forget(id);
    flash(
      r.error ||
        (r.older
          ? `Deleted ${r.older === 1 ? 'one older save' : `${r.older} older saves`}. What it has now stays.`
          : 'It had no older saves.'),
    );
  }
  return (p) => ({
    fix: true,
    label: 'Delete what it saved…',
    icon: 'trash',
    disabled: S.offline,
    items: () =>
      [
        OPEN ? null : { label: 'Only its older saves', icon: 'trash', danger: true, onSelect: () => forgetSaved(p.id) },
        {
          label: made.inspect(p.id)?.room?.used
            ? 'All of it, its storage too, and start it again'
            : 'All of it, and start it again',
          icon: 'trash',
          danger: true,
          onSelect: async () => {
            const no = await emptySaved(p.id);
            if (no) flash(no);
          },
        },
      ].filter(Boolean),
  });
}
