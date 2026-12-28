// A friend's side of a computer that's lent to them (src/system/loans.js), on the Picture card: what they agree to before the first picture, the
// same words to read again later, and how many they have left today.
import { api } from '../shared/api.js';

/** The version of the words below. It goes up with WORDS in src/system/loans.js whenever they change, and everyone is asked again. */
const WORDS = 1,
  HOLD = 600; // ms the words are in sight before a press counts

/** Whether this maker is a computer, one's own or a lent one: it has no key, takes few pictures, and its model has to be named. */
export const atHome = (m) => m?.id === 'client' || m?.id === 'lent';
/** Whose it is: "Fran", from "Fran’s computer". */
const owner = (by) => by.replace(/’s computer.*$/, '');

/** Why a card set to a lent computer can't make one now, or ''. its: the loan as the painters have it. */
export function lentNo(its) {
  if (!its) return 'That computer isn’t lent to you any more. Choose another maker.';
  if (its.lent.left) return '';
  return `You’ve made today’s ${its.lent.most === 1 ? 'one picture' : `${its.lent.most} pictures`} on ${its.name}.`;
}

/** Under the choices: where it goes, and the way back to the words. its: the loan as the painters have it. */
export function lentSays(el, where, its, open) {
  const text = its
    ? `What you write and plug in goes to ${its.name}. ${owner(its.name)} can see it, and what’s made. `
    : '';
  if (where.dataset.says === text) return;
  where.dataset.says = text;
  where.replaceChildren(text);
  if (its) where.append(el('button', { type: 'button', class: 'lent-again', onclick: open }, 'What you agreed to'));
}

/**
 * The words over a card, in place of all that's on it. card: its root. agreed(): after a yes that counted. refuse(): "Not now".
 * refresh(its): the loan it's set to, or null. open(): to read them again. left(its): about today.
 */
export function lentNotice({ el, fill }, { card, agreed, refuse }) {
  let now = null, // the loan whose words are up
    again = false, // to read them once more
    since = 0,
    asking = false;
  const words = el('div', { class: 'lent-words', tabindex: '0', role: 'group' }),
    said = el('span', { class: 'card-said', role: 'status' }),
    yes = el('button', { type: 'button', class: 'card-go', onclick: agree }, 'Agree'),
    no = el('button', { type: 'button', onclick: () => (again ? shut() : refuse()) }),
    root = el('div', { class: 'lent-notice', hidden: true }, words, el('div', { class: 'card-bar' }, yes, no, said));
  // Counted from when the words can be seen, so a card far off the screen doesn't begin.
  new IntersectionObserver(
    (all) => {
      since = all.at(-1).intersectionRatio > 0.5 ? Date.now() : 0;
    },
    { threshold: [0, 0.51] },
  ).observe(yes);

  async function agree(e) {
    if (!e.isTrusted || asking || !since || Date.now() - since < HOLD) return;
    asking = true;
    yes.disabled = true;
    const r = await api(`/desk/api/lent/${now.id}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ words: WORDS }),
    })
      .then(async (y) =>
        y.ok ? {} : { error: (await y.json().catch(() => ({}))).error || 'That didn’t work. Try again.' },
      )
      .catch(() => ({ error: 'Hetu can’t be reached. Try again.' }));
    asking = false;
    yes.disabled = false;
    said.textContent = r.error || '';
    said.classList.toggle('bad', !!r.error);
    if (!r.error) await agreed();
  }
  function draw(its) {
    const who = owner(its.name);
    words.setAttribute('aria-label', `Made on ${its.name}`);
    fill(
      words,
      el('h3', {}, `Made on ${its.name}`),
      el(
        'p',
        {},
        el('b', {}, `${who} can see`),
        its.lent.adds
          ? ' your words, the pictures you add and the ones made. Copies stay on that computer for 7 days.'
          : ' your words and the pictures made. Copies stay on that computer for 7 days.',
      ),
      el(
        'p',
        {},
        el('b', {}, 'Leave out'),
        ' private things, photos of people who haven’t said yes, and anything sexual, hateful or illegal.',
      ),
      el(
        'p',
        {},
        `${its.lent.most} ${its.lent.most === 1 ? 'picture' : 'pictures'} a day, when the computer is free. ${who} can stop this at any time.`,
      ),
    );
  }
  function show(its) {
    const up = !!its;
    if (up && (now?.id !== its.id || root.hidden)) draw(its);
    now = its;
    yes.hidden = again;
    no.textContent = again ? 'Back' : 'Not now';
    if (root.hidden !== up) return;
    root.hidden = !up;
    if (up)
      card.append(root); // there only while it asks
    else root.remove();
    card.classList.toggle('lent-asks', up);
    said.textContent = '';
  }
  function shut() {
    again = false;
    show(null);
  }
  let its = null;
  return {
    refresh(loan) {
      its = loan;
      if (!its) again = false;
      show(its && (again || !its.lent.agreed) ? its : null);
    },
    open() {
      if (!its) return;
      again = its.lent.agreed;
      show(its);
      words.focus({ preventScroll: true });
    },
    left: (loan) => (loan?.lent?.left ? `${loan.lent.left} left today` : ''),
  };
}
