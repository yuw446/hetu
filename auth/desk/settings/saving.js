// Saving one of a person's settings, and in words what went wrong when it didn't save: why, and what to do about it.
import { api } from '../shared/api.js';

/** What to say of an answer that isn't a yes. r: the Response, or null when none came. said: what the server says itself, if it does. */
export function whyNot(r, said = '') {
  if (!r) return 'That didn’t save, because Hetu can’t be reached. Check your connection, then try again.';
  if (r.status === 401) return 'That didn’t save, because you’re signed out. Reload the page to sign in again.';
  if (r.status >= 500)
    return `That didn’t save, because Hetu’s server had a problem (${r.status}). Try again in a minute. If it goes on, reload the page.`;
  if (said && r.status !== 404) return said;
  return `That didn’t save, because Hetu’s server doesn’t take it here (${r.status}). Reload the page, in case Hetu was updated.`;
}

/** body: the setting, as PUT /desk/api/settings takes it. Answers true, or what to say. */
export async function keepSetting(body) {
  const r = await api('/desk/api/settings', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => null);
  return r?.ok || whyNot(r, (await r?.json().catch(() => null))?.error);
}
