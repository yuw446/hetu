// A browser that's kept in Work (src/people/keep.js) has nothing of Personal in it. The server closes Personal; this clears what the desk itself keeps on
// the device: before Work is first drawn, and again after an hour in Personal.
import { openProfile } from './whose.js';

const FLAG = 'hetu-kept', // this device, or this tab, was cleared and has had only Work since
  VISIT = 'hetu-visit', // when the hour in Personal ends, for a page that opens without internet
  SAFE = 'hetu-safe', // safe mode (settings/safe.js), which comes with it
  EARLY = 20_000; // ms before the hour ends, to save what's open

const all = (store) => Array.from({ length: store.length }, (_, i) => store.key(i));
function clear() {
  const { localStorage: disk, sessionStorage: tab } = globalThis;
  disk.clear();
  tab.clear();
  disk.setItem(FLAG, '1');
  tab.setItem(FLAG, '1');
  disk.setItem(SAFE, '1');
}

/** What the server says of this browser: kept, and visit, the ms that Personal is still open in it. Answers whether something was cleared, so that the page has to load again. */
export function tidyKept({ kept = false, visit = 0 } = {}, now = Date.now()) {
  try {
    const { localStorage: disk, sessionStorage: tab } = globalThis;
    if (!kept || visit) {
      for (const s of [disk, tab]) s.removeItem(FLAG);
      if (visit) disk.setItem(VISIT, String(now + visit));
      else disk.removeItem(VISIT);
      return false;
    }
    // Another tab may write down Personal's boards once more as it goes, so each tab looks again.
    if (disk.getItem(FLAG) === '1' && (tab.getItem(FLAG) === '1' || !tab.length)) {
      for (const k of all(disk)) if (k.includes('@')) disk.removeItem(k); // under the person's address, which Work's never are
      tab.setItem(FLAG, '1');
      return false;
    }
    clear();
    return disk.getItem(FLAG) === '1' && tab.getItem(FLAG) === '1';
  } catch {
    return false; // a browser that keeps nothing has nothing to clear
  }
}
/** Without the server's word: the hour is over, so what this device has of Personal goes too. */
export function visitOver(now = Date.now()) {
  try {
    const until = Number(localStorage.getItem(VISIT));
    if (!until || until > now) return;
    clear();
  } catch {}
}
/** Go back to Work when the hour is over, also on a computer that slept through it. */
export function endVisit(ms) {
  const at = Date.now() + ms - EARLY;
  let going = false;
  const look = async () => {
    if (going || Date.now() < at) return;
    going = true;
    if (!(await openProfile('work'))) location.reload();
  };
  setTimeout(look, Math.max(0, ms - EARLY));
  for (const what of ['visibilitychange', 'focus', 'pageshow']) addEventListener(what, look, true);
}
