// In the story of a card made yours (card-story.js): what Hetu's own version of it gained since, under the list of yours. The two begin at the same code.
// compare: opens the two side by side (basics/comparing.js). There's no button without it, as when Hetu isn't online, nor while Hetu's is as it was.
import { labelFor } from '../cards/kinds.js';
import { dress, rowsOf } from '../cards/hetu-story.js';
import { when } from '../custom/card-versions.js';

const changes = (n) => `${n} change${n === 1 ? '' : 's'}`;
/** The line under the list. hetu: { kind, moved, since, line }, as the server gives it. */
export const sinceText = ({ moved, line }) =>
  line?.length ? `${changes(line.length)} since yours` : moved ? 'Its code changed since' : 'Nothing new since yours';
/** What the panel says when no lines can be shown, or ''. */
export function noneText({ kind, moved, line }) {
  const its = `Hetu’s ${labelFor(kind)}`;
  if (line?.length) return '';
  if (!line) return `The first version of yours isn’t kept any more, so it isn’t known what came to ${its} since.`;
  return moved
    ? `${its} has other code by now, but nothing is written down about what changed.`
    : `${its} is as it was when you made this one yours.`;
}

/** The press under the list, and what the panel then shows: { button, title, body }. */
export async function hetuSince({ el, icon }, { hetu, compare = null, onclick }) {
  await dress();
  const { kind, since, line } = hetu,
    name = `Hetu’s ${labelFor(kind)}`;
  return {
    button: el(
      'button',
      { type: 'button', class: 'v-sealed s-hetu', onclick },
      icon('history'),
      el('span', {}, el('b', {}, name), el('small', {}, sinceText(hetu))),
    ),
    title: [
      el('h3', {}, name),
      el('small', {}, since ? `Since you made yours, ${when(since)}` : 'Since you made yours'),
    ],
    body: el(
      'div',
      { class: 'v-changes hetu-story s-since' },
      line?.length ? rowsOf({ el, icon }, line) : el('p', { class: 'v-quiet' }, noneText(hetu)),
      compare && (hetu.moved || !line || line.length)
        ? el('button', { type: 'button', class: 'v-plain', onclick: () => compare() }, 'Compare with yours')
        : null,
    ),
  };
}
