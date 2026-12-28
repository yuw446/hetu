import { get } from '../shared/parts.js';
import { startIn } from '../shared/typing.js';
// A custom card's code open for a change, and closing it.

export function makeMadeEdit(kit) {
  const { call, allowed, allow, h, owner, pane, editing, addExample, ready, views, of, offers, pack } = kit;
  /** Open the code editor beside a card. n: an older version to bring back into it, or 'artifact:n' for one of a card before it, unless there's code in it that isn't saved. Answers what went wrong, or ''. */
  async function edit(id, n = 0) {
    if (kit.editor?.id === id) {
      startIn(kit.editor.panel?.root.querySelector('textarea'), kit.editor.panel?.root);
      return n ? kit.editor.panel?.past(n) || '' : '';
    }
    if (kit.editor?.panel) {
      await kit.editor.panel.close();
      if (kit.editor) return '';
    } // it asked, and they stay
    const made = pane(id)?.made,
      mine = (kit.editor = { id, panel: null, ok: false, holds: '' }),
      at = `/${made}/edit`;
    const gone = (error) => {
      if (kit.editor === mine) kit.editor = null;
      return error;
    };
    let openEditor;
    const [state] = await Promise.all([
      call(at),
      Promise.all([get('custom/editor.js'), ready()]).then(
        ([m]) => {
          openEditor = m.openEditor;
        },
        () => {},
      ),
    ]);
    if (kit.editor !== mine) return '';
    if (!state.ok || !openEditor)
      return gone(state.error || 'The editor couldn’t be loaded just now. Reload the page and try again.');
    const go = (trial) => {
      const v = of(id);
      if (v) {
        v.trial = trial;
        v.open({ force: true });
      }
    };
    // What isn't saved opens without a question only if all it's made of may: the version it began from, and what was put into it since. draft: { base, mixed }.
    let yes = null; // what they let open in the card while trying it, by what it's made of
    const holding = (d) => JSON.stringify([d?.base, d?.mixed]),
      may = (d) =>
        !!d &&
        (holding(d) === yes ||
          [d.base, ...(d.mixed || ['?'])].every((n) => typeof n === 'number' && allowed(made, n) === '1'));
    const note = (d) => {
        mine.holds = holding(d);
        mine.ok = may(d);
      },
      noted = async (asked) => {
        const r = await asked;
        if (r.ok && r.draft) note(r.draft);
        return r;
      };
    mine.agree = (holds) => {
      yes = holds;
      mine.ok ||= holds === mine.holds;
    };
    note(state.draft);
    mine.panel = openEditor(
      h,
      state,
      {
        put: (root) => editing(id, root),
        draft: (body) => noted(pack(at, body)),
        drop: ({ rev }) => noted(call(`${at}?rev=${rev}`, 'DELETE')),
        dropLook: ({ rev, n }) => call(`${at}?${new URLSearchParams({ looked: n, rev })}`, 'DELETE'),
        save: async (body) => {
          const r = await pack(`/${made}/save`, body);
          if (r.ok) {
            if (may(r.was)) allow(made, r.version);
            note(r.draft);
          }
          return r;
        },
        version: (n) => {
          const [v, of = made] = String(n).split(':').reverse();
          return call(`/${of}/versions?n=${v}`);
        },
        trying: (rev, kind) => go({ rev, kind }),
        stop: () => go(null),
        saved: () => {
          for (const v of views)
            if (pane(v.id)?.made === made) {
              v.trial = null;
              v.open({ force: v.id === id });
            }
        },
        owner: owner(),
        docs: async (head) => (await get('settings/docs.js')).docsView(h, { add: addExample, head }),
      },
      () => {
        if (kit.editor === mine) {
          kit.editor = null;
          editing(null);
        }
        offers(kit.offered);
      },
    );
    offers(kit.offered);
    return n ? mine.panel.past(n) : '';
  }
  /** Close the code editor, which asks when something isn't saved. Answers whether it's closed. */
  const shut = async () => {
    await kit.editor?.panel?.close();
    return !kit.editor;
  };

  return { edit, shut };
}
