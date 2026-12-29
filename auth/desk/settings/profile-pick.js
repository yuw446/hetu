// Personal and Work, in the Hetu menu: which one is open in this browser, opening the other, and how the bar shows Work. What each keeps apart is up to the
// server (src/people/profiles.js); this only asks for the other one and loads the page again. Below them, whether this browser is kept in Work (src/people/keep.js).
import { changeProfile } from '../shared/whose.js';

const PROFILES = {
  personal: { name: 'Personal', icon: 'person' },
  work: { name: 'Work', icon: 'work' },
};
const FAILED = 'That didn’t work, so nothing was switched. Try again in a moment.';

/** S.profile: 'personal' or 'work', or '' for someone who has none. made: whether Work was opened before. shut(): close the menu. flash(text): say something at the foot of the page. */
export function profilePick({ el, icon, fill }, { S, shut, flash }) {
  if (!Object.hasOwn(PROFILES, S.profile || '')) return null;
  const box = el('div', { class: 'profile-pick', role: 'group', 'aria-label': 'Profile, for this browser' });
  let going = false;
  const held = S.kept && !S.visit; // Personal asks for a passkey here
  async function go(what, how) {
    if (going) return;
    going = true;
    for (const b of box.querySelectorAll('button')) b.disabled = true;
    const r = await changeProfile(what, how);
    if (r.ok) return; // the page loads again
    going = false;
    draw();
    shut();
    if (!r.cancelled) flash(r.error || FAILED);
  }
  const button = (attrs, sign, text) => el('button', { type: 'button', ...attrs }, icon(sign), el('span', {}, text));
  function draw() {
    fill(
      box,
      Object.entries(PROFILES).map(([id, p]) =>
        button(
          {
            role: 'menuitemradio',
            'aria-checked': String(S.profile === id),
            'data-profile': id,
            disabled: S.offline || null,
            onclick: (e) => {
              if (!e.isTrusted) return; // only a real press
              if (id === S.profile) return shut();
              if (id === 'work' && !S.worked) return first();
              go({ open: id });
            },
          },
          held && id === 'personal' ? 'lock' : p.icon,
          p.name,
        ),
      ),
      S.visit
        ? el(
            'p',
            {},
            `Personal is open here until ${new Date(S.visit).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. Then this browser goes back to Work.`,
          )
        : null,
      S.worked
        ? el(
            'button',
            {
              type: 'button',
              role: 'menuitemcheckbox',
              'aria-checked': String(S.kept),
              class: 'profile-keep',
              disabled: S.offline || null,
              onclick: (e) => e.isTrusted && (S.kept ? go({ keep: false }) : keeping()),
            },
            el('span', {}, 'Keep this browser in Work'),
            el('i', { class: 'ctx-switch', 'aria-hidden': 'true' }),
          )
        : null,
    );
  }
  /** A question in the menu, in a card of its own in place of the two profiles. yes: { sign, text, go }. back: where the focus goes after Not now. */
  function ask(title, words, yes, back) {
    const id = 'profile-ask';
    fill(
      box,
      el(
        'div',
        { class: 'menu-ask', role: 'group', 'aria-labelledby': id },
        el('h3', { id }, title),
        words.map((w) => el('p', {}, w)),
        el(
          'div',
          { class: 'menu-ask-row' },
          el(
            'button',
            {
              type: 'button',
              role: 'menuitem',
              onclick: () => {
                draw();
                box.querySelector(back).focus();
              },
            },
            'Not now',
          ),
          button(
            { role: 'menuitem', class: 'profile-go', onclick: (e) => e.isTrusted && yes.go() },
            yes.sign,
            yes.text,
          ),
        ),
      ),
    );
    box.querySelector('.profile-go').focus();
  }
  /** What keeping it in Work does, before it's done. */
  const keeping = () =>
    ask(
      'Keep this browser in Work?',
      [
        'For a computer others use. Personal and your other apps then need your passkey here, for an hour at a time.',
        'Safe mode comes on, and what this browser has of Personal is cleared. Someone who can sign in to your Google account can still get past it.',
        'Two things stay as they are: Hetu Room, if you let it in on this computer (take that back in Settings, Computers), and Invento, if it’s signed in here by itself. Sign out there first.',
      ],
      { sign: 'lock', text: 'Keep it', go: () => go({ keep: true }, { whole: true }) },
      '.profile-keep',
    );
  /** What Work is, before it's opened for the first time. */
  const first = () =>
    ask(
      'Open Work?',
      [
        'Work starts empty, with boards, notes, cards and keys of its own. Neither profile shows what’s in the other.',
        'AI cards there need a key you add in Work. Your computers, Claude and other AIs you connected stay in Personal, and Work can have its own.',
        'It opens in all of this browser’s tabs. You can come back at any time.',
      ],
      { sign: 'work', text: 'Open Work', go: () => go({ open: 'work' }) },
      '[data-profile="work"]',
    );
  draw();
  return box;
}

/** The bar wears Work's name and colour, so it's seen from every board. */
export function wearProfile({ fill }, { S, mark }) {
  if (S.profile !== 'work') return;
  mark.classList.add('in-work');
  fill(mark.querySelector('.bar-name'), 'Work');
}
