// Settings, Storage: which of their own computers take files for the AIs that work there (src/agents/takers.js).
import { api } from '../shared/api.js';

/** What to say of one. */
export const aboutTaker = (c) =>
  !c.offers
    ? 'Switched off in the Hetu app there'
    : [c.allowed ? 'Takes files' : 'Takes no files yet', c.on ? '' : 'not connected'].filter(Boolean).join(' · ');

/** The list: { view, show(computers) }. It isn't there while no computer offers it. */
export function takersPart({ el, fill, info, knob }) {
  const view = el('div', { class: 'store-homes', hidden: true });
  function show(computers = []) {
    view.hidden = !computers.length;
    fill(
      view,
      el(
        'p',
        { class: 'set-name' },
        'Files for your AI',
        info(
          'set-takers-tip',
          'About files for your AI',
          'An AI that works on one of these computers can have Hetu put a file from your boards or notes there, in the folder “Hetu files”. Only an AI you let fetch files, and nothing from private cards. The files are deleted after 24 hours.',
        ),
      ),
      computers.map((c) => {
        const facts = el('small', { class: 'quiet' }, aboutTaker(c)),
          bad = el('small', { class: 'bad', hidden: true }),
          id = `taker-${c.id}`;
        return el(
          'div',
          { class: 'set-row' },
          el('span', { class: 'set-what' }, el('label', { class: 'set-name', for: id }, c.name), facts, bad),
          knob({
            id,
            on: c.allowed,
            async set(on) {
              const r = await api(`/desk/api/storage/taker/${c.id}`, { method: on ? 'PUT' : 'DELETE' }).catch(
                () => null,
              );
              if (!r?.ok) return false;
              facts.textContent = aboutTaker({ ...c, allowed: on });
              return true;
            },
            failed(text) {
              bad.textContent = text;
              bad.hidden = !text;
            },
          }),
        );
      }),
    );
  }
  return { view, show };
}
