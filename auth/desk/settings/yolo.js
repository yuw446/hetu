// YOLO mode, a row in Settings under Developer, there only while Developer mode is on: agents change things in the connected apps without asking, for 8 hours.
// The server decides what it covers (src/agents/app-sessions.js) and asks for a fresh check to switch it on.
import { api } from '../shared/api.js';

const ABOUT =
  'Agents you let change things in a connected app do so without asking you first. It goes off after 8 hours, when Hetu restarts and when you stop everything, and a mark in the top bar shows it for as long as it’s on.';
const STILL =
  'It still asks before deleting for good, sharing or inviting, paying, and sending to other people, and when an agent has just read in an app Hetu doesn’t know. It doesn’t reach apps on your Mac.';

/** The page's part: { view, load() }. settingRow: from window.js. */
export function yoloPart({ el, fill, settingRow }) {
  const view = el('div', { class: 'yolo-row' });
  const send = async (method, on) => {
    try {
      const r = await api(`/desk/api/linked${method === 'PUT' ? '/yolo' : ''}`, {
        method,
        ...(method === 'PUT' ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify({ on }) } : {}),
      });
      return r.ok ? await r.json() : null;
    } catch {
      return null;
    }
  };
  const clock = (at) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  async function load() {
    const x = await send('GET');
    if (!x) return fill(view, el('p', { class: 'bad' }, 'YOLO mode can’t be read just now.'));
    const until = el('p', { class: 'quiet' }),
      say = (at) => {
        until.textContent = at ? `On until ${clock(at)}.` : '';
        until.hidden = !at;
      };
    say(x.yolo);
    fill(
      view,
      settingRow({
        id: 'set-yolo',
        name: 'YOLO mode',
        about: ABOUT,
        on: x.yolo > 0,
        set: async (on) => {
          const r = await send('PUT', on);
          if (r) say(r.yolo);
          return !!r && r.yolo > 0 === on;
        },
      }),
      until,
      el('p', { class: 'quiet win-note' }, STILL),
    );
  }
  return { view, load };
}
