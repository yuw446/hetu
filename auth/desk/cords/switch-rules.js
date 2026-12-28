// What an If or a Switch card is: its options, the outlets it has for them, and what each outlet gives once it has chosen. For the desk and the server.
//   ways: the options, r1, r2… in this order. The first OUTLETS of them have an outlet each. question: what an AI is asked, when the options alone don't say it.
//   What fits none goes out by "else". With one way it's an If: Yes and No.
// Three more outlets, for what an AI decides (none of them on a Switch that goes by words, but for Choice on one with more options than outlets):
//   choice: the option it went for, in its own words, beside the outlet that carries what came in.
//   unsure: what came in, when a decision model isn't sure enough. Without a cord in it that goes out by "else", as it did before there was one.
//   sure: how sure a decision model was, a number from 0 to 1. For a yes or no it's the chance of yes.

export const MAX_WAYS = 24; // a decision model at Ollama takes 26 answers at most, and "none of them" is one
export const OUTLETS = 5;
export const MAX_QUESTION = 200;
/** How sure a decision model has to be, unless a Switch says otherwise. */
export const SURE = 0.9;
/** Whether a Switch asks an AI: one that writes ('claude', whoever it is), or one made only for deciding ('model'). */
export const asksOne = (p) => p.app === 'route' && ['claude', 'model'].includes(p.by);
export const waysOf = (pane) => (Array.isArray(pane?.ways) && pane.ways.length ? pane.ways : ['']);
/** The options as an AI is given them. A question alone, on an If, is a yes or no. */
export const askedOf = (pane) => {
  const ways = waysOf(pane).map((w) => w.trim());
  return ways.length === 1 && !ways[0] && asksOne(pane) && pane.question?.trim() ? ['Yes'] : ways;
};
/** The question and the options in one text, as the run log keeps them: by it a card knows whether they changed since it decided. */
export const listed = (pane) =>
  [(asksOne(pane) && pane.question?.trim()) || '', ...askedOf(pane).map((w, i) => `${i + 1}. ${w}`)]
    .filter(Boolean)
    .join('\n');

export function switchOut(pane) {
  const ways = waysOf(pane),
    model = asksOne(pane) && pane.by === 'model',
    one = ways.length < 2,
    out = (name, label, short) => ({ name, type: 'text', label, short });
  return [
    ...(one
      ? [out('r1', 'Yes')]
      : ways.slice(0, OUTLETS).map((w, i) => out(`r${i + 1}`, `Way ${i + 1}${w ? `: ${w}` : ''}`, String(i + 1)))),
    one ? out('else', 'No') : out('else', 'Otherwise', 'Else'),
    ...(model ? [out('unsure', 'Not sure: what came in, when the model isn’t sure enough', 'Not sure')] : []),
    ...(!one && (asksOne(pane) || ways.length > OUTLETS)
      ? [out('choice', 'Choice: the option it went for', 'Choice')]
      : []),
    ...(model
      ? [
          {
            name: 'sure',
            type: 'number',
            label: one ? 'Sure: the chance of yes, from 0 to 1' : 'Sure: how sure it is of its choice, from 0 to 1',
            short: 'Sure',
          },
        ]
      : []),
  ];
}
/** What an outlet gives of a choice: way, the outlet it went by, and answer, what came in. */
export const gaveBy = (pane, { way, answer }, outlet) =>
  outlet !== 'choice'
    ? way === outlet
      ? answer
      : ''
    : way === 'else'
      ? 'Otherwise'
      : (/^r\d+$/.test(way || '') && waysOf(pane)[Number(way.slice(1)) - 1]) || '';
/** The outlets that set off what comes next: Choice goes along with the one it went by, but says nothing when it wasn't sure. */
export const goesBy = (way) => (way === 'unsure' ? way : [way, 'choice']);
/** The number of a way by its outlet, or 0. */
export const wayNumber = (out) => (/^r[1-9]\d?$/.test(out) ? Number(out.slice(1)) : 0);

/** A Switch's settings, made safe. */
export const switchOf = (p) => ({
  ways: waysOf(p)
    .slice(0, MAX_WAYS)
    .map((w) => String(w ?? '').slice(0, 200)),
  ...(typeof p.question === 'string' && p.question.trim() ? { question: p.question.slice(0, MAX_QUESTION) } : {}),
  ...(['claude', 'model'].includes(p.by) ? { by: p.by } : {}),
  ...(p.by === 'model' && Number.isFinite(p.sure) && p.sure !== SURE
    ? { sure: Math.min(0.99, Math.max(0.5, p.sure)) }
    : {}),
});
/** The cords of a Switch whose outlet is gone after a change to it. */
export const cordsLost = (pane, change, cables) => {
  const names = (p) => new Set(switchOut(p).map((x) => x.name)),
    had = names(pane),
    has = names({ ...pane, ...change });
  return cables.filter((c) => c.from === pane.id && had.has(c.out) && !has.has(c.out));
};
/** Whether a cord came from an outlet that only a decision model has, on a Switch that asks another kind of AI where its board file lands. */
export const wentWith = (layout, { out }, from) =>
  ['unsure', 'sure'].includes(out) && layout.panes.some((p) => p.id === from && p.app === 'route' && p.by !== 'model');
const NEW_OUT = new Set(['choice', 'unsure', 'sure']);
/** A page from before v70 doesn't know the question, more than five ways, or the three outlets: they stay as they are. */
export function keepSwitches(sent, stored, sameCord) {
  const had = new Map((stored.panes || []).filter((p) => p.app === 'route').map((p) => [p.id, p]));
  if (!had.size || !Array.isArray(sent.panes)) return sent;
  const panes = sent.panes.map((p) => {
    const was = p?.app === 'route' && had.get(p.id);
    if (!was) return p;
    const more = was.ways?.length > OUTLETS && p.ways?.length === OUTLETS ? was.ways.slice(OUTLETS) : [];
    return {
      ...p,
      ...(more.length ? { ways: [...p.ways, ...more] } : {}),
      ...(was.question && p.question === undefined ? { question: was.question } : {}),
    };
  });
  const now = new Map(panes.map((p) => [p?.id, p])),
    cables = Array.isArray(sent.cables) ? sent.cables : [];
  return {
    ...sent,
    panes,
    cables: [
      ...cables,
      ...(stored.cables || []).filter(
        (c) =>
          had.has(c.from) &&
          NEW_OUT.has(c.out) &&
          now.has(c.to) &&
          now.get(c.from)?.app === 'route' &&
          switchOut(now.get(c.from)).some((x) => x.name === c.out) &&
          !cables.some((x) => x && sameCord(x, c)),
      ),
    ],
  };
}
