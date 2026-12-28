// An agent's change to a custom card's code that waits: what stands under the card, and its buttons. Of a card that keeps tests it says how they went (kept-tests.js in src/custom).
import { farSaid, readFor } from '../agents/read-for.js';
import { makeGoes } from './goes-use.js';
import { goesSay, saysOf, seeAll } from './goes-with.js';
import { icon } from '../shared/icons.js';
import { late } from '../shared/late.js';
import { SOON, testsSay } from './update-rules.js';

const since = new Map(); // offer → when this page first saw it

/** Of the changes that wait, the one on this artifact's code, or null. */
export const offerFor = (offered, made) => (made && offered.find((o) => o.id === made)) || null;
/**
 * Fill hint, the strip under the card. x: the change, as in /desk/api/changes, with tests. x.all: { n, open } when others wait too (updating.js). seals: this browser runs a card's tests by itself. unsealed: what a yes means in one that doesn't.
 * edit(): show it in the editor. answer(method): take it or leave it. run(): test it. name(card): what a card is called, or ''. again(): draw it anew.
 * sets: what goes-use.js needs of the desk, for a change that goes with those of other cards. its(): what this card is called.
 */
export function drawOffer(kit, hint, x, { seals, unsealed, edit, answer, run, name, again, sets, its }) {
  const { el, fill } = kit,
    together = makeGoes(kit, sets);
  if (!since.has(x.offer)) since.set(x.offer, Date.now());
  const age = Date.now() - since.get(x.offer),
    t = testsSay(x.tests, age);
  if (t?.quiet) {
    setTimeout(again, Math.max(500, SOON - age));
    return fill(hint);
  }
  const button = (text, onclick, kind = 'plain') => el('button', { type: 'button', class: kind, onclick }, text),
    said = el('p', { role: 'status' });
  /** Press one of them: the rest wait. go() answers { ok, error }. */
  const does = (go) =>
    late(async (e) => {
      const all = [...hint.querySelectorAll('button')],
        b = e.currentTarget;
      for (const o of all) o.disabled = true;
      b.setAttribute('aria-busy', 'true');
      const r = await go().catch(() => ({}));
      if (r.ok) return;
      for (const o of all) o.disabled = false;
      b.removeAttribute('aria-busy');
      said.textContent = r.error || 'That didn’t work. Try again.';
    });
  const goes = goesSay(x.goes),
    says = [
      goes?.head && x.says.length ? ` ${saysOf('This card', x.says)}` : '',
      goes ? ` ${(goes.head ? goes.says.slice(1) : goes.says).join(' ')} ` : '',
      x.says.length && !x.joins && !goes?.head ? ` ${x.says.join(' ')} ` : ' ', // the window beside Hetu's tells them
      readFor(el, x.read, name),
      x.from ? ` ${farSaid(x.from)}` : '',
    ],
    look = (kind = 'plain', words = 'See the changes') => button(x.whole ? words : 'Look at it', edit, kind),
    no = button(
      'Not now',
      does(() => (goes?.use ? together.leave(x.goes) : answer('DELETE'))),
    );
  if (t?.fails)
    return fill(
      hint,
      el('p', { class: 'offer-fails' }, icon('close'), el('b', {}, t.title)),
      t.lines.map((line) => el('p', { class: 'offer-why' }, line)),
      t.more ? el('p', { class: 'offer-why' }, `And ${t.more} more.`) : null,
      x.says.length || x.read || x.from ? el('p', {}, says) : null,
      x.whole
        ? button(
            'Use it anyway',
            does(() => answer('POST')),
          )
        : null,
      look('plain', 'Changes'),
      no,
      said,
    );
  const tries = t?.untested && x.whole;
  // With others it's one press for all of them, and this one alone is the smaller choice.
  if (goes?.waits && x.whole && !tries)
    return fill(
      hint,
      el('p', {}, goes.head || 'Claude has a new version of this card.', says),
      goes.use
        ? button(
            goes.use,
            does(() => together.use(x.goes, its())),
            'video-start',
          )
        : null,
      goes.first
        ? button(
            'Use this first',
            does(() => answer('POST')),
            'video-start',
          )
        : null,
      goes.more ? button('See all of it', () => seeAll(x.goes), goes.first ? 'plain' : 'video-start') : null,
      look(),
      goes.use || goes.more
        ? null
        : button(
            'Use only this',
            does(() => answer('POST')),
          ),
      no,
      said,
    );
  fill(
    hint,
    el(
      'p',
      {},
      tries
        ? 'Claude’s new version hasn’t been tested.'
        : x.whole
          ? 'Claude has a new version of this card.'
          : x.joins
            ? 'Claude joined Hetu’s changes.'
            : 'Claude suggests a change to this card’s code.',
      t?.untested && !tries ? ' Its tests haven’t run on it.' : '',
      says,
    ),
    tries && !seals ? el('p', { class: 'offer-why' }, `Testing it runs its code here. ${unsealed}`) : null,
    tries ? button('Test it', does(run), 'video-start') : null,
    x.whole
      ? button(
          tries ? 'Use it' : 'Use the new version',
          does(() => answer('POST')),
          tries ? 'plain' : 'video-start',
        )
      : null,
    tries ? look('plain', 'Changes') : look(x.whole ? 'plain' : 'video-start'),
    no,
    x.all ? button(`Update all ${x.all.n}…`, x.all.open) : null,
    said,
  );
}
