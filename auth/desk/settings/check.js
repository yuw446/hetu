// "Confirm it's you": a passkey (Touch ID, Face ID, Windows Hello, a phone) before a step that lets someone or something in.
// The server decides which steps ask and whether a check still holds (src/people/check.js). It answers 428 to one that needs it, api.js
// brings this dialog, and sends the same request again once it's passed.
import { icon } from '../shared/icons.js';
import { fadeAway } from '../shared/fading.js';
import { showWindow } from '../shared/typing.js';
import { leaveToSignIn, pressedOn, signInBeside, staysHere } from './back.js';

const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const text = (b) =>
  btoa(Array.from(new Uint8Array(b), (x) => String.fromCharCode(x)).join(''))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const call = async (path, body) => {
  try {
    const r = await fetch(`/desk/api/passkeys${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { ok: r.ok, ...(await r.json().catch(() => ({}))) };
  } catch {
    return { ok: false, error: 'You seem to be offline.' };
  }
};
const ids = (all) => all.map((x) => ({ ...x, id: bytes(x.id) }));

/** What this is, as the server names it too. An iPad says it's a Mac, but only an iPad is touched. */
export const deviceHere = () => {
  const a = navigator.userAgent;
  return /iPhone/.test(a)
    ? 'iPhone'
    : /iPad/.test(a) || (/Macintosh/.test(a) && navigator.maxTouchPoints > 1)
      ? 'iPad'
      : /Android/.test(a)
        ? 'Android'
        : /Macintosh/.test(a)
          ? 'Mac'
          : /Windows/.test(a)
            ? 'Windows'
            : 'Linux';
};
/** What the button calls it. */
export const passkeyHere = () =>
  ({
    Mac: 'Use Touch ID',
    iPad: 'Use Face ID or Touch ID',
    iPhone: 'Use Face ID or Touch ID',
    Windows: 'Use Windows Hello',
  })[deviceHere()] || 'Use your passkey';
export const canPasskey = () => typeof PublicKeyCredential === 'function' && !!navigator.credentials;
const CANT = 'This browser can’t use passkeys. Open Hetu in Safari, Chrome, Edge or Firefox.';

/** What each step is, by the server's name for it (STEPS in src/people/check-steps.js). */
const WORDS = {
  key: 'Hetu is about to keep a new API key.',
  'open-key': 'Any card may ask to use this key then.',
  trust: 'What this agent writes will open here without asking you.',
  gate: 'AIs then change your boards without asking you, in every chat of that account. Hetu can’t know what they read elsewhere.',
  harmless: 'AIs then press and set controls that lead to nothing with a risk, without asking you.',
  users: 'Then they may do more on this board, as you just chose.',
  reads: 'Every chat of that account can then read what you wrote in this board’s chat, your projects’ threads too.',
  auto: 'What Claude Code changes on your boards from a chat will then happen without asking you.',
  versions: 'New versions of your cards from AIs will then go in without asking you. You can go back each time.',
  address: 'This card is about to send to a new address.',
  api: 'This card is about to change something at a service, or use a key there.',
  hook: 'Whoever has this new address can start the cards behind it.',
  judge: 'This changes what agents may do without asking you.',
  sites: 'This lets cards ask more sites without asking you.',
  ai: 'This AI may do more in Hetu again.',
  computer: 'This lets a computer of yours work for Hetu, or do more for it.',
  lend: 'Someone else can then have pictures made on your computer.',
  clips: 'This lets more be spent on clips with your Google key.',
  job: 'Claude Code will work on this by itself, up to the runs you set.',
  routine:
    'Claude Code then does this when you press Start, or by itself at the times you set, on that computer and on your Claude plan. What it suggests waits for you.',
  runs: 'This lets AIs run more than usual, which may cost money.',
  invite: 'You’re about to let someone in.',
  ask: 'You’re about to say yes to what an AI asked for.',
  add: 'You’re about to add a passkey.',
  remove: 'You’re about to remove a passkey.',
  gmail: 'This lets Hetu make drafts in your Gmail.',
  'link-app': 'You’re about to connect an app to Hetu.',
  'let-app':
    'This agent can look things up in that app then. If you let that app go ahead without asking, it starts at once.',
  'let-app-change':
    'This agent can change things in that app then. It asks you first, unless you let that app go ahead without asking.',
  'skip-app':
    'Agents you let into this app go ahead there without asking you, until you switch it off. They may change pages other people can see. If Hetu doesn’t know the app, what they look up goes to it too, and Hetu goes by what it says its tools do.',
  yolo: 'For 8 hours, agents change things in your connected apps without asking.',
  google: 'This lets that computer use your Google key, for your cards.',
  files: 'This computer will get copies of the large files in your notes.',
  takes: 'AIs you allowed can put files from your boards on this computer.',
  publish: 'Anyone on the internet can see this page then.',
  show: 'The friends you named can see these cards live then.',
  wait: 'From now on, one check will count for most risky steps, for the minutes you chose.',
  loosen: 'AIs connected to your Hetu, X-ray and chats can read this card again then, and what it gave to other cards.',
  visit:
    'This browser is kept in Work. Personal opens in it for an hour then, and what it keeps of Personal is cleared afterwards.',
  unkeep: 'This browser is kept in Work. It isn’t any more then, and Personal opens without a passkey.',
  unlock: 'This card is sensitive. This lets you change the sensitive cards on its board.',
};

/** Asks for a passkey of theirs for a step, and tells the server. of: what the step is about. Answers '' when it's passed, or what went wrong. */
export async function usePasskey(step, of = '') {
  if (!canPasskey()) return CANT;
  const a = await call('/ask', { step, of });
  if (!a.ok) return a.error || 'That didn’t work. Try again.';
  let c;
  try {
    c = await navigator.credentials.get({
      publicKey: {
        ...a.options,
        challenge: bytes(a.options.challenge),
        allowCredentials: ids(a.options.allowCredentials),
      },
    });
  } catch {
    return 'It was cancelled, or took too long. Try again.';
  }
  const r = await call('/check', {
    id: c.id,
    client: text(c.response.clientDataJSON),
    data: text(c.response.authenticatorData),
    sig: text(c.response.signature),
  });
  return r.ok ? '' : r.error || 'That didn’t work. Try again.';
}
/** Makes a passkey. ask(path, body): the request, which may bring the dialog first. Answers { passkeys } or { error }. */
export async function makePasskey(ask) {
  if (!canPasskey()) return { error: CANT };
  const a = await ask('/new', {});
  if (!a.ok) return { error: a.error || 'That didn’t work. Try again.' };
  const o = a.options;
  let c;
  try {
    c = await navigator.credentials.create({
      publicKey: {
        ...o,
        challenge: bytes(o.challenge),
        user: { ...o.user, id: bytes(o.user.id) },
        excludeCredentials: ids(o.excludeCredentials),
      },
    });
  } catch (e) {
    return {
      error:
        e.name === 'InvalidStateError' || o.excludeCredentials.length
          ? 'Nothing was added. Your passkey may already work on this device.'
          : 'It was cancelled, or took too long. Try again.',
    };
  }
  const key = c.response.getPublicKey?.();
  if (!key) return { error: 'Hetu can’t read this kind of passkey. Try another one.' };
  const r = await ask('', {
    id: c.id,
    client: text(c.response.clientDataJSON),
    data: text(c.response.getAuthenticatorData()),
    key: text(key),
    alg: c.response.getPublicKeyAlgorithm(),
    ways: c.response.getTransports?.() || [],
    device: deviceHere(),
  });
  return r.ok ? { passkeys: r.passkeys } : { error: r.error || 'That didn’t work. Try again.' };
}

const make = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs))
    if (k === 'onclick') n.addEventListener('click', v);
    else if (v !== null) n.setAttribute(k, v);
  n.append(...kids.filter(Boolean));
  return n;
};
/** The dialog. way: 'passkey', or 'google' for someone who has none. step, of: what it's for. lasts: the minutes it counts, or 0. Answers whether they've passed.
 *  Google opens in a window of its own (back.js), so this page and what's on it stay, and what they pressed goes on once they've signed in, or have added a passkey and used it. */
export function confirmYou({ way, step, of = '', lasts = 0 } = {}) {
  return new Promise((done) => {
    const before = document.activeElement,
      pressed = pressedOn(before),
      adds = step === 'add',
      here = way === 'google' && staysHere();
    let passed = false,
      sign = null; // the window for Google, while it's open
    const said = make('p', { id: 'sure-text' }),
      more = make('p', { class: 'quiet' }),
      problem = make('p', { class: 'bad', role: 'alert' }),
      acts = make('div', { class: 'sure-go' });
    const close = make(
      'button',
      { type: 'button', class: 'icon', 'aria-label': 'Close', title: 'Close', onclick: () => dialog.close() },
      icon('close'),
    );
    const button = (words, onclick, plain = false) =>
      make('button', { type: 'button', class: plain ? 'plain' : 'card-go', onclick }, words);
    /** What it says now, and its buttons. The last one is the one to press. */
    const show = (words, quiet, ...buttons) => {
      said.textContent = words;
      more.textContent = quiet;
      more.hidden = !quiet;
      acts.replaceChildren(...buttons);
      if (dialog.open) buttons.at(-1).focus();
    };
    const pass = () => {
      passed = true;
      dispatchEvent(new CustomEvent('hetu-checked', { detail: { step, of, lasts } }));
      dialog.close();
    };
    /** A press that takes a moment. go(): answers what went wrong, or ''. */
    const busy = (go) => async (e) => {
      const b = e.currentTarget;
      b.disabled = true;
      b.setAttribute('aria-busy', 'true');
      problem.textContent = '';
      const no = await go();
      b.disabled = false;
      b.removeAttribute('aria-busy');
      if (!no) return;
      problem.textContent = no;
      if (b.isConnected) b.focus();
    };
    const use = () =>
      button(
        passkeyHere(),
        busy(async () => {
          const no = await usePasskey(step, of);
          if (!no) pass();
          return no;
        }),
      );
    /** Sign in with Google. adding: for a passkey that's added after that, else for the step itself. */
    const google = (adding) => {
      problem.textContent = '';
      const why = adding ? { step: 'add', of: '' } : { step, of };
      sign?.stop();
      sign = here ? signInBeside(why) : null;
      if (!sign) return leaveToSignIn({ ...why, adding, pressed, own: adds });
      show(
        'Sign in with Google in the window that opened.',
        'What you were doing stays here, and goes on by itself after that.',
        button('Open it again', () => google(adding), true),
      );
      sign.back.then(() => {
        if (!dialog.open) return;
        if (!adding) pass();
        else if (adds) show('You’re signed in. Now add your passkey.', '', button('Add a passkey', pass));
        else show('You’re signed in. Now add your passkey.', '', button('Add a passkey', busy(addOne)));
      });
    };
    async function addOne() {
      const r = await makePasskey(call);
      if (r.error) {
        begin(); // that sign-in is used up
        return r.error;
      }
      show('Your passkey is added. Use it once, and what you were doing goes on.', '', use());
      return '';
    }
    function begin() {
      const what = WORDS[step] || 'This lets something new into Hetu.';
      if (way !== 'google')
        return show(
          what,
          !lasts
            ? 'This is asked every time.'
            : step === 'unlock'
              ? 'They lock again after 10 minutes, or when you press a lock.'
              : step === 'judge'
                ? 'You can change that board for 10 minutes then.'
                : `Most risky steps won’t ask again for ${lasts} minutes.`,
          use(),
        );
      const back = here
        ? ' Google opens in its own window, and what you’re doing stays here.'
        : ' You go to Google first and come back here.';
      if (adds)
        return show(
          what,
          `For the first one, sign in with Google again.${back}`,
          button('Sign in with Google', () => google(true)),
        );
      show(
        what,
        `With a passkey, Touch ID or Face ID is enough from now on.${back}${here || step === 'invite' || step === 'trust' ? '' : ' What you just typed isn’t kept.'}`,
        button('Only sign in again', () => google(false), true),
        button('Set up a passkey', () => google(true)),
      );
    }
    const dialog = make(
      'dialog',
      { class: 'connect prefs sure', 'aria-labelledby': 'sure-title', 'aria-describedby': 'sure-text' },
      make(
        'div',
        { class: 'connect-body' },
        make('header', {}, make('h2', { id: 'sure-title' }, 'Confirm it’s you'), close),
        said,
        more,
        problem,
        acts,
      ),
    );
    begin();
    dialog.addEventListener('keydown', (e) => e.stopPropagation());
    dialog.addEventListener('close', () => {
      sign?.stop();
      fadeAway(dialog);
      if (before?.isConnected) before.focus({ preventScroll: true });
      done(passed);
    });
    document.body.append(dialog);
    showWindow(dialog);
    if (way === 'google') {
      // Several steps in one window: it keeps its size, and its buttons their place.
      dialog.classList.add('steps');
      dialog.style.setProperty('--steps', `${dialog.firstChild.offsetHeight}px`);
    }
    acts.lastChild.focus();
  });
}
