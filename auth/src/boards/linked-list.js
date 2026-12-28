// What's told of linked copies (linked.js): the list for the desk's own page, with what waits, and what an agent hears of a stack. Nothing here changes anything.
import crypto from 'node:crypto';
import { changesOf, fieldsOf, inTheWay, snapOf, valueAt } from '../../desk/boards/linked-rules.js';
import { told } from '../../desk/custom/paste-names.js';

export function makeLinkedList({ desk, made, q, who, boardWith, placed, ownOf }) {
  /** What Update would bring: how many of each, and a sum by which a press counts only for what was shown. */
  function comes(e, r, rows, from) {
    const is = snapOf(from.layout, r.of),
      d = r.was && is ? changesOf(JSON.parse(r.was), is) : null,
      values = rows.flatMap((x) =>
        JSON.parse(x.waits).map((n) => [x.card, n, valueAt(made.card(e, x.of).state, n) ?? null]),
      );
    const n = {
      cards: d?.came.length,
      gone: d?.left.length,
      cords: d?.plugged.length,
      pulled: d?.pulled.length,
      changes: values.length + (d?.set.length || 0),
    };
    return {
      ...Object.fromEntries(Object.entries(n).filter(([, x]) => x)),
      sum: crypto.hash('sha256', JSON.stringify([d, values])).slice(0, 16),
    };
  }
  /** For the desk's own page: every copy with its original, and what it has of its own. */
  function list(email) {
    const e = who(email),
      out = [];
    for (const r of q.stacks.all(e)) {
      const at = placed(e, r.card);
      if (!at) continue;
      const from = boardWith(e, r.of),
        pane = (b, id) => b?.layout.panes.find((p) => p.id === id),
        theirs = pane(from, r.of);
      const own = at.rows.flatMap((x) => {
        const p = pane(at.b, x.card),
          o = pane(from, x.of),
          { values, fields } = ownOf(x);
        if (!o) return [];
        const [state, other] = p.app === 'made' ? [x.card, x.of].map((id) => made.card(e, id).state) : [];
        return [
          ...values.map((name) => ({
            card: x.card,
            name,
            what: 'value',
            now: told(name, valueAt(state, name) ?? null).text,
            there: valueAt(other, name) === undefined ? 'not set' : told(name, valueAt(other, name)).text,
          })),
          ...fields.filter((k) => fieldsOf(p).includes(k)).map((name) => ({ card: x.card, name, what: 'field' })),
        ];
      });
      out.push({
        stack: r.card,
        board: at.b.id,
        of: r.of,
        ...(theirs ? { from: from.id } : { gone: true }),
        ...(theirs && (r.was || at.rows.some((x) => x.waits !== '[]'))
          ? { behind: true, comes: comes(e, r, at.rows, from), ...(r.why === 'agent' ? { ai: true } : {}) }
          : {}),
        ...(theirs && inTheWay(from.layout, r.of).length ? { without: inTheWay(from.layout, r.of).length } : {}),
        own,
      });
    }
    return out;
  }
  /** Changes with what the marks on the stacks say, or '' without any. What a value is now isn't in it: the page asks for that as it shows it. */
  function rev(email) {
    const e = who(email);
    if (!q.any.get(e)) return '';
    const all = q.all.all(e),
      at = all.filter((r) => r.card === r.stack).map((r) => [r.card, r.of].map((id) => boardWith(e, id)?.id || ''));
    return crypto.hash('sha256', JSON.stringify([all, at])).slice(0, 12);
  }

  /** For an agent that looks at a stack: what it follows, and which boards a change here goes to. A board that's shut to agents isn't named. */
  function tells(e, id) {
    if (!q.any.get(e)) return {};
    const named = (b) => (!b ? null : desk.shutTo(e, b.id) ? { private: 'A board you can’t see.' } : { board: b.id }),
      rows = q.stacks.all(e),
      mine = rows.find((r) => r.card === id),
      from = mine && boardWith(e, mine.of),
      copies = rows.filter((r) => r.of === id).map((r) => ({ r, b: boardWith(e, r.card) })).filter((x) => x.b); // prettier-ignore
    return {
      ...(from
        ? {
            follows: {
              ...named(from),
              ...(desk.shutTo(e, from.id) ? {} : { stack: mine.of }),
              means: 'A change in that stack is meant for this one too. What you change here becomes this one’s own.',
            },
          }
        : {}),
      ...(copies.length
        ? {
            followed_by: copies.map(({ r, b }) => ({
              ...named(b),
              ...(desk.shutTo(e, b.id) ? {} : { stack: r.card }),
            })),
            followed_means:
              'A change to this stack is meant for those too. One that you make waits there until Fran presses Update on the copy.',
          }
        : {}),
    };
  }
  return { list, rev, tells, comes };
}
