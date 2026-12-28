import { ownId } from '../boards/nest.js';
import { readBefore } from '../agents/read-for.js';
import { KEY_IN } from '../cords/patch.js';
import { standing, thereOf, ownYes } from './sites.js';
import { SERVICES } from './services.js';
import { whyLine, whyOf } from './why.js';
import { safe, openToAll, forAll as toAll } from '../settings/safe.js';
// What a custom card still needs a yes for, said on the card: keys, sites and notes, and taking a yes back.

const KEYED = Object.values(SERVICES)
  .map((s) => s.host)
  .filter(Boolean); // sites that answer only with a key

export function makeNeeds(kit) {
  const {
    since,
    late,
    owner,
    addKey,
    settled,
    see,
    away,
    whole,
    boards = () => [],
    el,
    fill,
    sitesCall,
    loadSites,
    keysCall,
    loadKeys,
    waitsSoon,
    UNSAVED,
    fedOfOne,
    outgrown,
    lookAgain,
    p,
    asking,
    said,
    v,
    button,
    toAccess,
    fits,
  } = kit;
  // ---------- requests with an API key ----------
  // The card names the address and never sees the key: the server adds it (src/people/keys.js), and only for a card Fran has
  // allowed here, outside the frame, where the card's code can't press anything. Other code has to be allowed again.
  const byKey = (host) => {
    // A key plugged in here goes before what was allowed on this card. The server judges it the same way.
    const l = whole(p.id);
    for (const c of l.cables) {
      const via = c.to === p.id && c.in === KEY_IN ? l.panes.find((x) => x.id === c.from) : null,
        k = via?.key && kit.keys.find((x) => x.id === via.key && x.host === host);
      if (!k) continue;
      const paused = kit.plugs.paused.includes(ownId(via.id));
      return {
        host,
        key: k,
        via: via.id,
        paused,
        ok: !paused && kit.plugs.cords.some((x) => x.via === ownId(via.id) && x.card === ownId(p.id) && x.key === k.id),
      };
    }
    const there = kit.keys.filter(
        (k) => k.host === host && k.works && k.service !== 'github',
      ) /* only the Repo card's */,
      ours = there.find((k) => k.cards.some((c) => c.card === ownId(p.id) && c.stamp === v.stamp));
    const k = ours || there[0];
    return { host, key: k, only: !!k?.only, ok: !!ours && !k.only };
  };
  /** The way out to a site, to read there or to change something (changes; without it, whether the card has tried to): with a key, or without one where that's enough. A site is asked without one only when nothing says it takes a key. */
  const leave = (host, changes = v.changing.has(host)) => {
    const x = byKey(host),
      says = v.ways[host]?.how,
      me = { id: ownId(p.id), stamp: v.stamp, lean: v.lean },
      there = kit.sites ? thereOf(kit.sites, host, me.id, boards()) : '',
      is = kit.sites ? standing(kit.sites, host, me, changes, there) : null;
    if (is === 'blocked') return { host, blocked: true, ok: false };
    if (['shut', 'none', 'unlisted'].includes(is)) return { host, blocked: true, there: is, ok: false };
    if (!is || x.ok || x.via || (says ? says !== 'none' : x.key || KEYED.includes(host))) return x;
    if (is === 'open')
      return v.locked.has(host) && !x.key
        ? { ...x, locked: true }
        : { host, ok: true, bare: true, own: ownYes(kit.sites, host, me), here: there === 'open' };
    return { ...x, ask: true, change: is === 'change', none: says === 'none' };
  };
  v.changing = new Set(); // sites it has tried to change something at
  v.leave = leave;
  v.toAll = () => openToAll(v.hosts.map((host) => leave(host, false)));
  /**
   * What the card still needs to ask its sites: [{ id, host, says, why, acts: [{ label, yes, go }], counts }]. go() answers what went wrong, or ''. The first act that's a yes stands
   * on the card too. counts: whether it's theirs to answer. A yes is for the code and the cords of now, and the server looks at both again.
   */
  v.needs = () => {
    const name = `“${v.name}”`,
      fed = fedOfOne(p.id),
      { stamp } = v,
      file = whole(p.id).panes.find((x) => x.id === p.id)?.opened?.title,
      open = file ? ` That includes ${file}, which is open in it.` : '',
      card = ownId(p.id);
    const done = async (r, all, host) => {
      if (r.ok && all) safe.widen(p.id, { code: stamp + since(v.made), more: [toAll(host)] });
      await Promise.all([loadKeys(), loadSites()]);
      lookAgain();
      return r.ok ? '' : r.error || 'That didn’t work. Try again.';
    };
    const yes = (ask, all, host) => async () => ((await settled()) ? done(await ask(), all, host) : UNSAVED);
    const sites = v.hosts
      .map((host) => leave(host))
      .filter((x) => !x.ok)
      .map((need) => {
        const { host } = need,
          row = (says, acts = [], counts = true) => ({
            id: `${host} ${need.change ? 'change' : need.ask ? 'site' : need.key?.id || ''}`,
            host,
            key: need.ask ? '' : need.key?.name || '',
            says,
            why: whyOf(v, host),
            acts,
            counts,
            fed,
            stamp,
          });
        const add = (more = {}) => ({
          label: 'Add a key',
          go: async () => {
            addKey(p.id, { title: v.name, host, ...more });
            return '';
          },
          leaves: true,
        });
        // Asking other sites, with a key or without, is for an owner's cards (../src/server.js).
        if (!owner())
          return row(
            `${name} asks ${host} for something. That only works for whoever this Hetu belongs to, so it goes without.`,
            [],
            false,
          );
        if (need.there)
          return row(
            {
              shut: `${name} asks ${host}, which is blocked on this board.`,
              none: `${name} asks ${host}, and cards on this board ask nothing on the internet.`,
              unlisted: `${name} asks ${host}, which isn’t on this board’s list.`,
            }[need.there] + ' That’s set in Access, under Sites.',
            [],
            false,
          );
        if (need.blocked) return row(`${name} asks ${host}, which is blocked in Settings, under Sites.`, [], false);
        const only = () => sitesCall(`/cards/${card}/${host}`, 'PUT', { stamp, fed });
        if (need.change)
          return row(
            `Let ${name} change things at ${host}? What’s in it and what’s plugged into it can go along, and Hetu can’t undo a change there.${open}${readBefore(v.read)} You’ll be asked again if its code changes.`,
            [
              { label: 'Allow', yes: true, go: yes(only) },
              need.none ? null : { ...add(), label: 'It needs a key' },
            ].filter(Boolean),
          );
        if (need.ask) {
          const shares = !v.lean && !kit.sites.alone.includes(card) && !v.changing.has(host),
            forAll = shares && kit.sites.mode === 'list',
            board = shares && boards().find((b) => b.layout.panes.some((x) => x.id === card))?.id;
          return row(
            `Let ${name} read and change things at ${host}? What’s in it and what’s plugged into it can be sent there.${open}${readBefore(v.read)} You’ll be asked again if its code changes.`,
            [
              {
                label: forAll ? 'Only this card' : 'Allow',
                yes: true,
                go: yes(only),
              },
              board
                ? {
                    label: 'For this board',
                    board: true,
                    says: '“For this board” puts it on the board’s list.', // what that means stands below, by the field (access-board.js)
                    go: yes(() => sitesCall(`/boards/${board}/open`, 'POST', { host }), true, host),
                  }
                : null,
              forAll
                ? {
                    label: 'For all cards',
                    says: 'Any other card your agents make can then read there too.',
                    go: yes(() => sitesCall('/open', 'POST', { host }), true, host),
                  }
                : null,
              need.none ? null : { ...add(), label: 'It needs a key' },
            ].filter(Boolean),
          );
        }
        if (need.locked) return row(`${host} turned ${name} down. It may need a key.${readBefore(v.read)}`, [add()]);
        if (!need.key) return row(`${name} needs an API key for ${host}.${readBefore(v.read)}`, [add(v.ways[host])]);
        if (need.via || need.only)
          return row(
            need.via && !need.paused
              ? `Press Allow on the ${need.key.name} card that’s plugged in here${p.id.includes('.') ? ', on this card’s own board' : ''}.`
              : need.paused
                ? `The ${need.key.name} key plugged in here is paused.`
                : `The ${need.key.name} key works only where it’s plugged in. Pull a cord to this card from the key’s card.`,
          );
        return row(
          `Let ${name} use your ${need.key.name} key? What’s plugged into it can be sent to ${host}.${open}${readBefore(v.read)} You’ll be asked again if its code changes.`,
          [
            {
              label: 'Allow',
              yes: true,
              go: yes(() => keysCall(`/${need.key.id}/cards/${card}`, 'PUT', { title: v.name, stamp, fed })),
            },
          ],
        );
      });
    return [...sites, v.roomNeed()].filter(Boolean);
  };
  v.asking = '';
  /** Show what the card still needs, and send the requests that may go now. */
  v.access = () => {
    if (away(p.id)) return;
    if (v.frame && outgrown(v)) return void v.open();
    v.loaded = true;
    v.settleRoom();
    const need = v.needs().find((x) => !v.refused.has(x.host)),
      key = need
        ? JSON.stringify([need.id, need.says, need.why, need.fed, need.stamp, need.acts.map((x) => x.label)])
        : '';
    // It's drawn anew only when it's another question, so that no button moves or changes under a press.
    if (!need) {
      fill(asking);
      v.asking = '';
    } else if (key !== v.asking || !asking.firstChild) {
      v.asking = key;
      const act = need.acts[0],
        notNow = () => {
          v.refused.add(need.host);
          v.access();
        };
      const go =
        act &&
        button(
          act.label,
          late(async () => {
            go.disabled = true;
            const no = await act.go();
            go.disabled = false;
            if (no) said.textContent = no;
          }),
          'video-start',
        );
      const words = el('p', {}, need.says);
      fill(
        asking,
        words,
        need.counts ? whyLine(el, need.why) : null,
        go,
        see ? toAccess() : null,
        see && need.counts ? null : button(need.counts ? 'Not now' : 'OK', notNow),
      );
      if (act?.yes) fits(asking, asking, go);
    }
    waitsSoon();
    const waiting = v.asks;
    v.asks = [];
    for (const a of waiting) kit.pass(a);
  };

  return { leave };
}
