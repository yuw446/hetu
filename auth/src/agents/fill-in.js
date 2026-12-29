// A typed prompt with its placeholders filled, for a Semantic card (ai-one.js) and a Picture card (ai-draw.js) alike.
import { blanksIn } from '../../desk/agents/blanks.js';
import { filledWith } from '../../desk/agents/field-rules.js';

/** comingIn(chain, layout, card, inlet): what came in there. Answers fillIn(chain, layout, pane, typed) → { ask, fills }, fills being what came in for them. What comes in
 *  is only text: a placeholder written in it stays as it is. Without a cord's text it's what the card's field says, then what the prompt says itself. Without any, the card doesn't run. */
export const makeFillIn =
  ({ comingIn, Trouble }) =>
  async (chain, layout, pane, typed) => {
    const again = chain.over?.card === pane.id ? chain.over.parts.filter((p) => p.into) : [],
      fills = [],
      texts = new Map(),
      portOf = (name) => pane.blanks?.find((b) => b.name === name)?.port;
    for (const { name } of blanksIn(typed)) {
      if (texts.has(name)) continue;
      const before = again.filter((p) => p.into === name),
        port = portOf(name),
        came = before.length ? before : port ? await comingIn(chain, layout, pane.id, port) : [],
        text = came
          .map((p) => p.text.trim())
          .filter(Boolean)
          .join('\n\n');
      texts.set(name, text);
      if (text) fills.push(...came.map((p) => ({ ...p, into: name })));
    }
    const { ask, lacks } = filledWith(typed, pane, (name) => texts.get(name));
    if (lacks !== null) {
      const port = portOf(lacks);
      throw new Trouble(
        port && layout.cables.some((c) => c.to === pane.id && c.in === port)
          ? `Nothing has come in for “${lacks}” yet.`
          : `Plug something into “${lacks}”, or write what to use instead, like {{${lacks}: something}}.`,
      );
    }
    return { ask, fills };
  };
