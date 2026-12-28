// Travel mode, this device's half (src/system/travel.js has the server's, client-go/travel.go the computer's, which decides).
//
// - The passkey signs a text that names the computers, the last day and the public half of a key that is made here. That key can't be taken out of this browser.
// - Each opening of a Browser card is signed with it, over a new number from the computer. So whoever copies the sign-in alone opens nothing.
// - Once a day the passkey is asked for again, on each device.
import { api } from '../shared/api.js';
import { canPasskey, deviceHere } from './check.js';

const text = (b) =>
  btoa(Array.from(new Uint8Array(b), (x) => String.fromCharCode(x)).join(''))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const OVER = 'That didn’t work. Try again.';

export async function callTravel(path = '', method = 'GET', body) {
  try {
    const r = await api(`/desk/api/travel${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    return { ok: r.ok, ...(await r.json().catch(() => ({}))) };
  } catch {
    return { ok: false, error: 'You seem to be offline.' };
  }
}

const kept = (mode, go) =>
  new Promise((done, fail) => {
    const open = indexedDB.open('hetu-travel', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('keys');
    open.onerror = () => fail(open.error);
    open.onsuccess = () => {
      const db = open.result,
        t = db.transaction('keys', mode),
        r = go(t.objectStore('keys'));
      t.oncomplete = () => {
        db.close();
        done(r.result);
      };
      t.onabort = t.onerror = () => {
        db.close();
        fail(t.error);
      };
    };
  });
const EC = { name: 'ECDSA', namedCurve: 'P-256' };
/** This browser's key, made the first time: { public, sign(text) }. */
async function deviceKey() {
  let pair = await kept('readonly', (s) => s.get('device'));
  if (!pair) {
    pair = await crypto.subtle.generateKey(EC, false, ['sign', 'verify']);
    await kept('readwrite', (s) => s.put(pair, 'device'));
  }
  return {
    public: text(await crypto.subtle.exportKey('spki', pair.publicKey)),
    sign: async (said) =>
      text(
        await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, new TextEncoder().encode(said)),
      ),
  };
}

/** What is signed, line by line, just as the computer reads it (client-go/travel_proof.go). numbers: { computer: number }. */
export const travelText = (purpose, { until = '', device = '', name = '', numbers }) =>
  [
    `hetu travel ${purpose} v1`,
    `origin ${location.origin}`,
    until && `until ${until}`,
    device && `device ${device}`,
    name && `name ${name}`,
    ...Object.entries(numbers).map(([pc, n]) => `computer ${pc} ${n}`),
  ]
    .filter(Boolean)
    .join('\n');

/** Has a passkey of theirs sign it. Answers { proof } or { error }. */
async function passkeySigns(said, { hostname, passkeys }) {
  if (!canPasskey()) return { error: 'This browser can’t use passkeys. Open Hetu in Safari, Chrome, Edge or Firefox.' };
  if (!passkeys?.length) return { error: 'Add a passkey first, in Settings, Passkeys.' };
  try {
    const c = await navigator.credentials.get({
      publicKey: {
        challenge: await crypto.subtle.digest('SHA-256', new TextEncoder().encode(said)),
        rpId: hostname,
        timeout: 240_000,
        userVerification: 'required',
        allowCredentials: passkeys.map((k) => ({ type: 'public-key', id: bytes(k.id), transports: k.ways })),
      },
    });
    const { clientDataJSON, authenticatorData, signature } = c.response;
    return { proof: { id: c.id, client: text(clientDataJSON), data: text(authenticatorData), sig: text(signature) } };
  } catch {
    return { error: 'It was cancelled, or took too long. Try again.' };
  }
}
const firsts = (numbers) => Object.fromEntries(Object.entries(numbers).map(([pc, x]) => [pc, x.numbers[0]]));

/** Numbers from these computers, a text with them, the passkey, and what the computers say to that. */
async function signFor(purpose, computers, more, state, got = null) {
  try {
    const device = purpose === 'key' ? null : await deviceKey(),
      n = got || (await callTravel('/numbers', 'POST', { computers, device: device?.public }));
    if (!n.ok) return n;
    const said = travelText(purpose, {
        ...more,
        ...(device ? { device: device.public, name: deviceHere() } : {}),
        numbers: firsts(n.numbers),
      }),
      { proof, error } = await passkeySigns(said, state);
    return error
      ? { ok: false, error }
      : callTravel('/signed', 'POST', { do: purpose, said, proof, computers: Object.keys(n.numbers) });
  } catch (e) {
    console.error('travel mode:', e);
    return { ok: false, error: OVER };
  }
}
/** That computer takes this passkey, after a press there. state: what GET answers. */
export const getReady = (computer, state) => signFor('key', [computer], {}, state);
/** On until that day, on each of these. */
export const turnOn = (computers, until, state) => signFor('on', computers, { until }, state);

/** What goes with the opening of a Browser card on that computer: { said, sig }, or { error }. It asks for the passkey once a day. */
export async function signOpening(computer) {
  try {
    const device = await deviceKey(),
      n = await callTravel('/numbers', 'POST', { computers: [computer], device: device.public }),
      its = n.numbers?.[computer];
    if (!its) return { error: n.error || OVER };
    if (!its.fresh) {
      const state = await callTravel();
      if (!state.ok) return { error: state.error || OVER };
      const day = await signFor('day', [computer], {}, state, n);
      if (!day.ok) return { error: day.error || OVER };
    }
    const said = travelText('open', { device: device.public, numbers: { [computer]: its.numbers[1] } });
    return { said, sig: await device.sign(said) };
  } catch (e) {
    console.error('travel mode:', e);
    return { error: OVER };
  }
}
