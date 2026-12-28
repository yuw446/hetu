// Copying a card's settings and pasting them into others that are there already (paste-rules.js has the rules). Hetu's own cards keep theirs in the board, so
// that's a change like any other. A custom card's are on the server: a window shows what would come along (custom/paste-window.js), and the
// server does it (src/custom/made-paste.js). Either way it's one step to undo.
//
// The desk hands over what it needs, by the names it has there (undoing.js, which also gives its own). What's made later there is read as desk.name.
import { api, OPEN } from '../shared/api.js';
import { ownId } from './nest.js';
import { canCopy, giveSettings, paidSays, settingsOf, takers } from './paste-rules.js';
import { short } from './undo.js';
import { fleeting } from './fleeting.js';

export function makePasting(desk, { nameStep, noteStep, wrote, takeStep }) {
  const { S, el, fill, iconButton, flash, held, paneById, touch, redraw, endUndo, ui, openPart } = desk,
    titleOf = (p) => desk.titleOf(p);
  let copied = null; // { id, app, title, set }: set is what one of Hetu's own cards had when it was copied. A custom card is asked when it's pasted
  const secret = (p) => desk.sensitive.is(ownId(p.id)),
    here = (p) => p.app !== 'made' || !(OPEN || S.home); // what a custom card saved is moved by the server
  const from = (p) => ({
    id: p.id,
    own: ownId(p.id),
    app: p.app,
    title: titleOf(p),
    ...(p.app === 'made' ? {} : { set: settingsOf(p) }),
  });
  const fits = (what, panes) => takers(what.app, panes).filter((p) => ownId(p.id) !== what.own && !secret(p));
  const named = (panes) => (panes.length === 1 ? `“${short(titleOf(panes[0]))}”` : `${panes.length} cards`);

  /** What a card's menu has under Settings. ids: the chosen cards, with the pressed one first. */
  function settingsItems(p, ids) {
    const all = ids.map(paneById).filter(Boolean),
      gives = canCopy(p) && here(p) && !secret(p),
      others = gives ? fits(from(p), all) : [],
      into = copied ? fits(copied, all) : [];
    return [
      gives && others.length
        ? {
            fix: true,
            label: `Give this card’s settings to the other${others.length === 1 ? '' : ` ${others.length}`}`,
            icon: 'tune',
            disabled: S.offline && p.app === 'made',
            onSelect: () => paste(from(p), others),
          }
        : null,
      gives
        ? {
            label: ids.length > 1 ? 'Copy this card’s settings' : 'Copy settings',
            icon: 'copy',
            onSelect: () => {
              copied = from(p);
              flash('Copied. Now open another card’s menu: Settings, Paste.');
            },
          }
        : null,
      copied && into.length
        ? {
            fix: true,
            label: `Paste from “${short(copied.title)}”${all.length > 1 ? ` into ${into.length === all.length ? `these ${into.length}` : `the ${into.length} that take them`}` : ''}`,
            icon: 'tune',
            disabled: S.offline && copied.app === 'made',
            onSelect: () => paste(copied, into),
          }
        : null,
    ];
  }

  function told(text) {
    endUndo();
    fill(
      ui.undo,
      el('span', { role: 'status' }, text),
      iconButton('undo', 'Undo', () => {
        ui.undo.hidden = true;
        takeStep(false);
      }),
    );
    ui.undo.hidden = false;
    fleeting(ui.undo, 8000, () => {
      if (!desk.undoIds.length) ui.undo.hidden = true;
    });
  }
  function paste(what, panes) {
    if (held(panes[0].id)) return;
    if (what.app === 'made') return ask(what, panes);
    noteStep();
    nameStep({ says: `pasted settings into ${named(panes)}` });
    const paid = (p) => !!S.ai && desk.ai.paid(p),
      before = new Set(panes.filter(paid)),
      changed = panes.filter((p) => giveSettings(p, what.set)),
      dearer = changed.filter((p) => paid(p) && !before.has(p));
    if (!changed.length) {
      nameStep(null);
      return flash(panes.length === 1 ? 'It has the same settings already.' : 'They have the same settings already.');
    }
    touch();
    for (const p of changed) redraw(p);
    desk.drawCords();
    desk.flowSoon();
    if (S.ai) desk.ai.refresh();
    told(`Settings pasted into ${named(changed)}.${paidSays(dearer.length, changed.length)}`);
  }
  const post = (path, body) =>
    api(`/desk/api/settings/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
      .then(async (r) => ({ ...(await r.json().catch(() => ({}))), ok: r.ok }))
      .catch(() => ({}));
  const FAILED = 'That didn’t work. Try again in a moment.';

  async function ask(what, panes) {
    const m = await desk.made.come(),
      body = { from: what.own, to: panes.map((p) => ownId(p.id)) };
    await desk.flush().catch(() => {});
    await m.kept([what.id, ...panes.map((p) => p.id)]); // the server goes by what's saved
    const r = await post('look', body);
    if (!r.ok) return flash(r.error || FAILED);
    const labels = new Map(
      [what.id, ...panes.map((p) => p.id)]
        .flatMap((id) => (desk.made.controls(id) || []).map((c) => [c.name.replace(/^at-/, ''), c.label]))
        .reverse(),
    );
    openPart('custom/paste-window.js', (w) =>
      w.openPaste({
        el,
        fill,
        iconButton,
        from: what.title,
        to: panes.map(titleOf),
        rows: r.rows,
        empty: r.empty,
        labelOf: (name) => labels.get(name),
        paste: async (names) => {
          const still = panes.filter((p) => paneById(p.id));
          if (still.length < panes.length) return 'The board changed meanwhile. Close this and try again.';
          const did = await m.replacing(
            panes.map((p) => p.id),
            () => post('paste', { ...body, names }),
          );
          if (!did.ok) return did.error || FAILED;
          const cards = did.cards.map((c) => panes.find((p) => ownId(p.id) === c.id)).filter(Boolean);
          if (!cards.length) return 'They have the same settings already.';
          wrote(
            cards[0].id,
            'paste',
            null,
            null,
            `pasted settings into${cards.length > 1 ? ` ${cards.length - 1} other card${cards.length > 2 ? 's' : ''} and` : ''}`,
            { whole: true, about: { cards: did.cards } },
          );
          told(`Settings pasted into ${named(cards)}.`);
          return '';
        },
      }),
    );
  }
  /** Take a paste into custom cards back, or do it again (undoing.js). */
  async function rewrite(id, words) {
    const m = await desk.made.come(),
      own = new Set(words.cards.map((c) => c.id)),
      ids = desk
        .board()
        .layout.panes.filter((p) => own.has(ownId(p.id)))
        .map((p) => p.id);
    const r = await m.replacing(ids, () => post('undo', { cards: words.cards }));
    if (!r.ok) return { error: r.error || FAILED };
    return r.changed ? { changed: true } : { now: { ...words, cards: r.cards } };
  }
  return { settingsItems, rewrite };
}
