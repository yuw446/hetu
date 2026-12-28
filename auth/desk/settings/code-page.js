// The page that shows an invite code (src/people/codes-pages.js): draws the QR code, copies the link, and who came shows by itself. The page
// it looks at again never has the code's letters, which need a check.
import { qrPicture } from './qr.js';

const EVERY = 4000,
  at = document.getElementById('script').dataset.at,
  qr = document.getElementById('qr'),
  copy = document.getElementById('copy');
if (qr) qr.innerHTML = qrPicture(qr.dataset.link, 'QR code of the invitation');

if (copy && navigator.clipboard) {
  const words = copy.textContent;
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(qr.dataset.link);
      copy.textContent = 'Copied';
    } catch {
      copy.textContent = 'It couldn’t be copied';
    }
    setTimeout(() => (copy.textContent = words), 2000);
  });
}

async function look() {
  if (!document.hidden)
    try {
      const r = await fetch(at, { signal: AbortSignal.timeout(10_000) });
      if (r.ok && !r.redirected) {
        const next = new DOMParser().parseFromString(await r.text(), 'text/html');
        for (const id of ['stands', 'came']) {
          const was = document.getElementById(id),
            now = next.getElementById(id);
          // Not while a button there is in use: what's under the finger stays.
          if (now && now.innerHTML !== was.innerHTML && !was.contains(document.activeElement))
            was.replaceWith(document.adoptNode(now));
        }
        if (document.getElementById('stands').dataset.on === '0') {
          document.getElementById('code').classList.add('off');
          document.getElementById('end')?.remove();
        }
      }
    } catch {}
  setTimeout(look, EVERY);
}
setTimeout(look, EVERY);
