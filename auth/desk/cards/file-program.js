// The button "Open in a program" on a File card (file.js) while no program can be reached: grey, with what to do about it on hover or a tap.

const either = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names.at(-1)}` : names[0]);
/** What to do. why: { is, computer, programs }, from missing() in src/cards/opened.js. */
export function whatToDo({ is, computer, programs }) {
  const program = either(programs),
    mac = computer || 'your Mac';
  if (is === 'away') return `${mac} isn’t connected. Wake it, and check that the Hetu app is running there.`;
  if (is === 'off')
    return `Hetu may not open files in ${program} yet. On ${mac}, click Hetu’s five dots in the menu bar, open Settings and tick ${program} under Programs.`;
  if (is === 'pair')
    return `${mac} can’t open files for Hetu yet. Press “Let it…” beside it in Hetu’s Settings, then tick ${program} in the Hetu app’s Settings there.`;
  return `To open this in ${program}, your Mac needs the Hetu app. Get it in Hetu’s Settings, under “Add a computer”.`;
}

/** h: the desk's helpers. id: the card's. */
export function notYet({ el, iconButton }, why, id) {
  const tip = `file-why-${id}`;
  const b = iconButton('open', 'Open in a program, not ready', null, {
    class: 'icon resting',
    'aria-expanded': 'false',
    'aria-describedby': tip,
  });
  b.removeAttribute('title'); // the tip says more
  return el(
    'span',
    { class: 'card-info' },
    b,
    el('span', { class: 'card-tip', id: tip, role: 'tooltip' }, whatToDo(why)),
  );
}
