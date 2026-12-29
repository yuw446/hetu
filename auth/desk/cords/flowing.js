// Sending what cards give out along the cords. The rules are in patch.js.
//
// The desk hands over what it needs, by the names it has there. What's made later there is asked for by desk.later().
import { sliding } from '../boards/slides.js';
import { picturesInto, flow, texts } from './patch.js';
import { mappingsOf, mappingsText } from './text-kinds.js';
import { awake } from '../cards/frozen-rules.js';
import { address as styleAddress } from '../cards/style-rules.js';
import { eachAs, givesSeveral } from './passed.js';
import { isItemCard } from '../cards/items-rules.js';
import { inWords as placesInWords } from '../cards/places-rules.js';
import { AI } from '../cards/kinds.js';
import { came } from '../friends/came.js';

export function makeFlowing(desk) {
  const {
    acting,
    S,
    board,
    paneEls,
    titleOf,
    showTitle,
    noteText,
    paneById,
    titleFor,
    flows,
    video,
    ai,
    spot,
    listen,
    ais,
    style,
    shot,
    made,
    filed,
    records,
    items,
    inventory,
    flyer,
    appPage,
    gmail,
    system,
  } = desk;
  /** What a Picture boxes card says in words. */
  const placesWords = (p) => {
    const cords = picturesInto(flows(), p.id);
    return placesInWords(
      p,
      cords.map((c) => c.from),
      (from) => cords.find((c) => c.from === from)?.as || titleFor(from),
    );
  };
  /** A card's own text, undefined while it isn't loaded. */
  const ownText = (p, outlet) =>
    came.has(p.id)
      ? came.text(p.id)
      : p.app === 'site'
        ? desk.later().website.here?.textOf(p.id)
        : othersText(p, outlet);
  const othersText = (p, outlet) =>
    p.app === 'flyer'
      ? flyer.here
        ? flyer.textOf(p.id)
        : undefined
      : p.app === 'apppage'
        ? appPage.here
          ? appPage.textOf(p.id)
          : undefined
        : p.app === 'ais'
          ? ais.here
            ? (ais.textOf(p.id) ?? '')
            : undefined
          : p.app === 'browser'
            ? desk.page.here
              ? desk.page.textOf(p.id)
              : ''
            : p.app === 'made'
              ? made.here
                ? made.textOf(p.id, outlet)
                : undefined
              : p.app === 'records'
                ? records.here
                  ? records.textOf(p.id, outlet)
                  : undefined
                : p.app === 'file'
                  ? filed.here
                    ? filed.textOf(p.id)
                    : undefined
                  : isItemCard(p)
                    ? items.here
                      ? items.textOf(p.id)
                      : undefined
                    : p.app === 'places'
                      ? placesWords(p)
                      : p.app === 'style'
                        ? style.here
                          ? style.textOf(p.id)
                          : undefined
                        : AI.has(p.app)
                          ? ai.here
                            ? ai.textOf(p.id, outlet)
                            : undefined
                          : p.app === 'system'
                            ? mappingsText(mappingsOf(S.made)) // only its Mappings has an outlet
                            : noteText.get(p.piece);
  /** What arrives at a text inlet now: [{ id, text }]. */
  const textInto = (id, inlet) => texts(flows(), ownText)(id, inlet);
  /** Send every card's text along the cords. Runs shortly after anything changes: text, a title, a cord, a card's place. */
  let flowTimer = 0;
  function flowSoon() {
    clearTimeout(flowTimer);
    flowTimer = setTimeout(() => (sliding() ? flowSoon() : runFlow()), 100); // cards that glide arrive first: it brings every AI card up to date
  }
  function runFlow() {
    const b = board();
    if (!b) return;
    video.refresh();
    items.show();
    inventory.show();
    desk.later().readouts?.hear();
    if (S.ai) {
      ai.show();
      spot.show();
      listen.show();
      for (const p of b.layout.panes) if (p.app === 'arrival') showTitle(p.id, titleOf(p));
    }
    style.here?.joined();
    system.here?.mapped();
    const arriving = flow(flows(), ownText);
    if (S.ai) {
      const l = awake(b.layout),
        into = texts(l, ownText);
      ai.prompts(
        new Map(
          l.panes
            .filter((p) => p.app === 'ai' && l.cables.some((c) => c.to === p.id && c.in === 'prompt'))
            .map((p) => [p.id, into(p.id, 'prompt').map((x) => ({ title: titleFor(x.id), text: x.text }))]),
        ),
      );
    }
    made.flow(ownText, titleFor);
    desk.later().tool?.draw();
    desk.later().tool?.soon();
    const changes = texts(flows(), ownText);
    for (const p of b.layout.panes)
      if (p.app === 'style' && style.here)
        style.bring(
          p.id,
          changes(p.id, 'text').map((x) => ({ title: titleFor(x.id), text: x.text })),
        );
    for (const p of b.layout.panes)
      if (p.app === 'flyer' && flyer.here)
        flyer.bring(p.id, { text: changes(p.id, 'text'), guests: changes(p.id, 'guests') });
    for (const p of b.layout.panes)
      if (p.app === 'gmail' && gmail.here)
        gmail.bring(p.id, {
          text: changes(p.id, 'text'),
          guests: changes(p.id, 'guests'),
          links: changes(p.id, 'links'),
        });
    for (const p of b.layout.panes)
      if (p.app === 'shot' && shot.here)
        shot.bring(p.id, {
          text: changes(p.id, 'text').map((x) => ({ title: titleFor(x.id), text: x.text })),
          pictures: picturesInto(b.layout, p.id).flatMap((c) => {
            const from = paneById(c.from),
              drawn = from?.app === 'paint',
              title = titleFor(c.from);
            if (givesSeveral(from))
              return ((style.here && style.picturesOf(c.from)) || []).map((id, i, all) => ({
                from: c.from,
                title: eachAs(title, i, all.length),
                drawn: true,
                picture: id,
                src: styleAddress(id),
              }));
            return { from: c.from, title, drawn, picture: drawn && ai.here ? ai.pictureOf(c.from) || '' : '' };
          }),
        });
    acting.places.here?.show();
    for (const p of b.layout.panes) if (p.app === 'records') records.bring(p.id, changes(p.id, 'changes'));
    for (const p of b.layout.panes) {
      const parts = (arriving.get(p.id) || []).map((x) => ({ title: titleFor(x.id), text: x.text }));
      paneEls.get(p.id)?.querySelector('.notes')?.setIncoming?.(parts);
    }
  }

  return { flowSoon, runFlow, textInto };
}
