// Somebody would like to vouch for this person: a dot on the Hetu menu's button, until they answer in Settings (vouching.js).
export const vouchAsks = (S) => (S.offline ? 0 : S.vouch?.asks || 0);
/** says: what the button is called without it. */
export function wearVouch({ S, mark }, says = mark.title.replace(/\. Someone would like to vouch.*$/, '')) {
  const on = vouchAsks(S) > 0,
    now = on ? `${says}. Someone would like to vouch for you` : says;
  mark.classList.toggle('vouch-asks', on);
  mark.title = now;
  mark.setAttribute('aria-label', now);
}
