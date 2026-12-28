// "Render" on a File card with a .blend: one picture of it, made with Blender on this person's own Mac (src/cards/rendered.js). It's a row in
// the panel of "Open in a program" (file.js), and the finished picture gets a File card of its own beside this one.
const send = (method, body) => ({
  method,
  ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
});
export const going = (r) => ['asking', 'rendering'].includes(r?.now?.state);
/** A card whose render goes on is at work, like any other. */
export const atWork = (root, r) => root.closest('.pane')?.classList.toggle('working', going(r));

/** Why it can't be rendered now, and what to do. mac: the computer whose Blender opens it. */
export function whyNot(why, mac) {
  if (why === 'closed') return 'A private card’s file isn’t rendered, since its picture wouldn’t be private.';
  if (why === 'other')
    return 'Only a file you picked yourself can be rendered. Press Content version history, then “Replace with a new version”, and pick it on your computer.';
  if (why === 'pair')
    return `${mac} can’t render for Hetu yet. Update the Hetu app there, then press “Let it…” beside it in Hetu’s Settings.`;
  if (why === 'old') return `Rendering needs Blender 5.3.1 or a later 5.3 on ${mac}.`;
  return `${mac} isn’t connected. Wake it, and check that the Hetu app is running there.`;
}

/** Tell Hetu that this person picked this file here, which is what lets it be rendered. */
export const picked = (call, f) =>
  /\.blend$/i.test(f.name)
    ? call('/rendered/own', send('POST', { file: /^\/desk\/files\/([0-9a-f]{16})\//.exec(f.href)?.[1] }))
    : null;

/** What the card says while it goes on, or ''. */
export const saysOf = (r) =>
  !going(r) ? '' : r.now.state === 'asking' ? `Asking at ${r.now.computer}` : `Rendering on ${r.now.computer}`;

/** The picture is there and no page has shown it yet: this one does, beside the card. beside(note, title) gives false when there's no place for it now. */
export async function show(call, r, beside) {
  const n = r?.now;
  if (n?.state !== 'done' || n.placed || !beside(n.picture, n.name, { only: true })) return;
  n.placed = true; // for this card: another look at it comes soon
  if ((await call(`/rendered/${n.job}`, send('POST'))).ok) beside(n.picture, n.name);
}

/** Its rows. note: the .blend's. mac: as for whyNot. took(answer): what Hetu said to a press. beside: as above. */
export function renderRows({ el, call, note, r, mac, took, beside }) {
  if (!r) return [];
  const row = (first, more, ...rest) =>
      el('li', {}, el('span', {}, first, more ? el('small', {}, more) : null), ...rest),
    button = (text, onclick, more = {}) =>
      el(
        'button',
        {
          type: 'button',
          ...more,
          onclick: (e) => {
            e.currentTarget.disabled = true;
            onclick();
          },
        },
        text,
      ),
    n = r.now;
  if (going(r)) {
    const asks = n.state === 'asking',
      stop = async () => took(await call(`/rendered/${n.job}`, send('DELETE')));
    return [
      row(
        asks ? `Waiting for a yes at ${n.computer}` : `Rendering on ${n.computer}`,
        asks ? 'The Hetu app there asks first.' : 'The picture comes beside this card, in 10 minutes at most.',
        button(asks ? 'Cancel' : 'Stop', stop),
      ),
    ];
  }
  const to = r.to[0],
    start = async () => took(await call('/rendered', send('POST', { note, to: to.id })));
  return [
    n?.problem ? el('li', {}, el('span', { class: 'bad', role: 'alert' }, n.problem)) : null,
    row(
      'Render a picture',
      to
        ? 'The frame it was saved at, with Blender’s own settings. It comes beside this card.'
        : whyNot(r.why, mac || 'Your Mac'),
      button('Render', start, { disabled: !to }),
    ),
    n?.state === 'done' && beside(n.picture, n.name, { missing: true })
      ? row(
          'The last picture',
          new Date(n.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }),
          button('Show it', () => beside(n.picture, n.name)),
        )
      : null,
  ];
}
