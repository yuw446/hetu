// Back to what they were doing, after a sign-in with Google that a risky step began (check.js).
//
// - Google opens in a window of its own, so the desk stays as it is, with what's typed and the step that waits. The page that window ends on
//   (signed-in.js) says so to this one, over a channel only Hetu's own pages hear, and closes. That's only a nudge: the server decides whether the check counts.
// - Where a window can't open, as from the Home Screen, Google's page takes this one's place. Then the window or card they were at waits in this tab, and opens
//   once they're back, with what to press. Nothing is pressed for them, and nothing they typed is kept.
import { PAGES, readLink } from '../shared/links.js';

const KEEP = 'hetu-back',
  WAITS = 15 * 60_000;
export const CHANNEL = 'hetu-signed-in';

const login = ({ step, of }, to) =>
  `/login?${new URLSearchParams({ check: step, ...(of ? { of } : {}), rd: to }).toString()}`;

/** Whether Google can open beside this page. Hetu on a Home Screen has only the one window. */
export const staysHere = () =>
  typeof BroadcastChannel === 'function' &&
  !navigator.standalone &&
  !matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;

/** Opens it, from a press. Answers { back, stop }: back is done once they've signed in there. Null when the browser didn't let it open. */
export function signInBeside(why) {
  const id = crypto.randomUUID(),
    [w, h] = [480, 680];
  const beside = window.open(
    login(why, `/signed-in#${id}`),
    '_blank',
    `popup,width=${w},height=${h},left=${Math.round(screenX + (outerWidth - w) / 2)},top=${Math.round(screenY + (outerHeight - h) / 2)}`,
  );
  if (!beside) return null;
  beside.opener = null; // what it shows can't lead this page elsewhere
  const line = new BroadcastChannel(CHANNEL);
  const stop = () => {
    line.close();
    beside.close();
  };
  const back = new Promise((done) => {
    line.onmessage = ({ data }) => {
      if (data !== id) return;
      stop();
      done();
    };
  });
  return { back, stop };
}

const topWindow = () => [...document.querySelectorAll('dialog[open]:not(.sure)')].at(-1);
/** What the button is called that they pressed, to name it again later. It may be off while it works, and then node, which had the focus, isn't it. */
export const pressedOn = (node) => {
  const b =
    node?.closest?.('button, [role="menuitem"]') || (topWindow() || document).querySelector('button[aria-busy="true"]');
  return (b?.getAttribute('aria-label') || b?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 40);
};

/** Where they are, as an address of Hetu's own (links.js), or '': the window on top, else the card they're in. */
function placeNow() {
  const top = topWindow();
  if (top?.matches('.keys-win')) return '/?settings=keys';
  if (top?.matches('.linked-win')) return '/?apps';
  if (top?.matches('.settings-win')) {
    const name = top.querySelector('.win-list [aria-current="page"]')?.textContent.trim(),
      page = Object.keys(PAGES).find((k) => PAGES[k] === name);
    return page ? `/?settings=${page}` : '';
  }
  const card = (document.activeElement?.closest('.pane') || document.querySelector('.pane:is(.focused, .chosen)'))
    ?.dataset.id;
  return card ? `/?card=${card}` : '';
}

/** Google's page comes in this one's place. adding: a passkey is added after that. own: that was all they wanted. pressed: the button that began it. */
export function leaveToSignIn({ step, of, adding, pressed, own }) {
  try {
    // Trust goes on by itself when they're back (agents/trust.js).
    if (own || (step === 'trust' && !adding)) sessionStorage.removeItem(KEEP);
    else sessionStorage.setItem(KEEP, JSON.stringify({ to: placeNow(), pressed, at: Date.now() }));
  } catch {}
  location.href = login({ step, of }, adding ? '/?passkeys' : '/?again');
}

/** What waits, once: { to, pressed }, or null. */
export function takeBack({ store = () => sessionStorage, now = Date.now } = {}) {
  try {
    const x = JSON.parse(store().getItem(KEEP) || 'null');
    store().removeItem(KEEP);
    return x && now() - x.at >= 0 && now() - x.at < WAITS
      ? { to: String(x.to || ''), pressed: String(x.pressed || '') }
      : null;
  } catch {
    return null;
  }
}

/** A window that's on its way is there, so that what's said lies in it and not under it. */
async function windowOpen() {
  for (let i = 0; i < 40 && !document.querySelector('dialog:modal'); i++) await new Promise((go) => setTimeout(go, 50));
}
/** The page is back from Google. adding: they're about to add a passkey, and go on after that. desk: { settings(o), follow(link), linkedApps(), say(text, more) }. */
export async function comeBack(adding, { settings, follow, linkedApps, say }) {
  const x = takeBack();
  const go = async (first) => {
    if (!x) return;
    if (x.to === '/?apps') await linkedApps();
    else if (x.to) await follow(readLink(x.to, location.origin));
    if (x.to && !x.to.startsWith('/?card=')) await windowOpen();
    say(first, x.pressed ? `Press “${x.pressed}” once more to go on.` : 'Do that step once more to go on.');
  };
  if (!adding) return go('You’re signed in again.');
  await settings({ at: 'Passkeys' });
  say('You’re signed in again.', `Press + to add your passkey${x ? ', then you go back to where you were' : ''}.`);
  document.querySelector('dialog.settings-win [aria-label="Add a passkey"]')?.focus();
  if (x)
    addEventListener(
      'hetu-passkey-added',
      () => {
        document.querySelector('dialog.settings-win[open]')?.close();
        go('Your passkey is added.');
      },
      { once: true },
    );
}
