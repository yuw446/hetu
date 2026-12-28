import { get } from '../shared/parts.js';
import { ownId } from '../boards/nest.js';
import { SLOW as NEVER_STARTED, GRABBED, placeHere } from './broken.js';
import { heavy } from './heavy.js';
import { CRASHED } from './last-time.js';
import { ownName } from '../cards/dress.js';
import { frameName } from '../settings/scheme.js';
import { OPEN, WITH } from '../shared/api.js';
import { safe, keyboard } from '../settings/safe.js';
import { apart } from './apart.js';
import { paceOf } from './pace.js';
// Opening a custom card: what the server says of it, whether it may run, and its page.

const SLOW = 12_000; // ms a card may take to start before the desk says so

export function makeOpening(kit) {
  const {
    call,
    mark,
    lastTime,
    sealed,
    taken,
    since,
    allowed,
    allow,
    fedOf,
    late,
    PAUSED,
    stuck,
    pane,
    scheme,
    draws,
    elsewhere,
    foot,
    cardSteps,
    trusted,
    el,
    fill,
    iconButton,
    views,
    outs,
    loadSites,
    loadKeys,
    again,
    stopped,
    heard,
    changedSoon,
    waitsSoon,
    startAll,
    setName,
    inTurn,
    sources,
    fedOfAll,
    heldWords,
    reach,
    safeYes,
    unknown,
    overtaken,
    p,
    holder,
    asking,
    said,
    v,
    wait,
    tell,
    report,
    halt,
    pause,
  } = kit;
  const pace = paceOf(views);
  const opening = async ({ force = false } = {}) => {
    overtaken(v);
    heard?.leave(p.id);
    const mine = ++v.turn,
      made = pane(p.id)?.made || p.made;
    v.port?.close();
    v.port = null;
    v.frame = null;
    v.there = false;
    v.pressing = false;
    v.late = v.silent = v.up = false;
    v.missed = 0;
    v.looking = v.lean = false;
    v.given.clear();
    v.keys.clear();
    stopped(p.id);
    v.asks = [];
    v.busy = 0;
    v.asksRoom = [];
    v.wants = 0;
    v.hosts = [];
    v.reasons = {};
    v.about = '';
    v.wait = null;
    v.askAgain = null;
    v.loaded = v.knows = false;
    waitsSoon();
    fill(asking);
    v.asking = '';
    v.noMoreTicks('The card was opened again.');
    v.shows = [];
    v.parts.clear();
    v.mod = false;
    v.modded();
    v.lookRow?.clear();
    v.lookSaid = null;
    v.chartRow?.end();
    v.chartRow = null;
    draws?.forget(p.id);
    const ask = () => Promise.all([call(`/${made}`), call(`/cards/${ownId(p.id)}`)]),
      still = () => mine === v.turn && views.has(v); // over when it's opened again, or its board is left
    let [a, kept] = await ask();
    if (!still()) return;
    // Before anything is checked, so that what it's let do is looked at when it starts.
    v.heavy = a.heavy ?? heavy(a.code || '');
    if (a.ok && !force && !v.trial && !a.held) {
      const waited = await inTurn(v, still);
      if (!still()) return;
      // Its code, or what it may do, can have changed meanwhile.
      if (waited) {
        [a, kept] = await ask();
        if (!still()) return;
      }
    }
    if (!a.ok)
      return tell(
        el(
          'p',
          {},
          a.status === 404
            ? 'This artifact was deleted. You can close this card.'
            : a.error || 'This card can’t be opened just now.',
        ),
      );
    if (!outs.has(p.id)) outs.set(p.id, kept.outs || {});
    if (kept.ok) setName(p.id, ownName(kept.called));
    const t = v.trial;
    if (a.backs) taken.set(made, a.backs);
    v.version = a.version;
    v.ranAt = a.ranAt || 0;
    v.backs = a.backs || 0;
    v.shaped.start(kept.state ?? null, a.code);
    v.savedAs = kept.kind || ''; // what the code that saved it called it (schema.js)
    v.savedTurn = kept.turn || 0;
    kit.roomIs(kept.room);
    v.fits.start(kept.shapes);
    v.explained = 0;
    v.made = made;
    v.name = a.name;
    v.untried = !!a.untried;
    v.trusts = a.trusts || [];
    v.part = (t || a).kind === 'part';
    v.named = a.parts || [];
    v.chart = t || a.held ? null : a.chart || null;
    v.stamp = a.stamp;
    v.whose = { by: a.by, given: !!a.given, linked: !!a.linked, held: !!a.held };
    v.hosts = t ? [] : a.hosts || [];
    v.reasons = a.reasons || {};
    v.about = a.about || '';
    v.ways = a.ways || {};
    v.read = a.read;
    v.locked.clear();
    v.changing.clear();
    if (force) v.refused.clear();
    v.problem = t ? '' : kept.problem || '';
    said.textContent = '';
    said.title = '';
    changedSoon();
    /** The card waits for them: for a yes to a stranger's code (held), to a browser that can't seal it (open), or to another try (start). */
    const waits = (kind) => {
      v.wait = {
        id: p.id,
        kind,
        made,
        version: a.version,
        stamp: a.stamp,
        name: a.name,
        hosts: v.hosts,
        stuck: stuck(p.id),
        last: kind === 'start' && v.heavy, // "Allow all" leaves it out
        linked: !!a.linked,
        fed: kind === 'held' ? fedOfAll(made) : [],
        yes: kind === 'held' ? { how: '1', fed: sources(v) } : null,
        safe: kind === 'held' && safe.on() ? safeYes(v, a.stamp + since(v.made)) : null,
      };
      waitsSoon();
      if (kind !== 'held' && v.untried) report({ waits: true });
    };
    /** What a waiting card will ask for once it runs, which Access says beside its question. */
    const knows = () =>
      !t && v.hosts.length
        ? Promise.all([loadKeys(), loadSites()]).then((all) => {
            if (mine !== v.turn) return;
            v.knows = all.every(Boolean);
            waitsSoon();
          })
        : null;
    // From someone else's file: nothing of it runs, or is even fetched, until they say so, for this very code.
    if (a.held) {
      waits('held');
      knows();
      const w = v.wait,
        words = heldWords(w),
        run = kit.button(
          'Let it run',
          late(async () => {
            run.disabled = true;
            const no = await startAll([w]);
            if (no) {
              run.disabled = false;
              said.textContent = no;
            }
          }),
          'card-start',
        );
      // Something else at its cords is another question.
      v.askAgain = () => {
        if (v.wait === w && JSON.stringify(fedOfAll(made)) !== JSON.stringify(w.fed)) v.open();
      };
      return kit.short(
        words.map((t) => el('p', {}, t)),
        run,
      );
    }
    let byTrust = false; // it opens only because its agent is trusted now
    // In safe mode nothing opens by itself, whoever wrote it, trusted or not. What's tried in the editor was asked for there.
    if (!t && !safe.may(p.id, { code: a.stamp + since(made), reach: reach(v) })) {
      knows()?.then(() => {
        if (mine === v.turn) v.asksAgain?.();
      });
      return kit.waitsSafe(a, force);
    }
    if (!sealed() && !(t ? kit.editor?.id === p.id && kit.editor.ok : allowed(made, a.version) === '1')) {
      const known =
        !t && kept.ok && (allowed(made, a.version) === 't' || (!!a.trusts && !a.backs && !!trusted?.mine(a.trusts)));
      v.fed = fedOf(p.id);
      const fresh = known ? unknown(v) : [],
        shut = `closed ${made} ${a.version}`,
        closed = !!kept.closed && !v.fed.has(shut);
      if (!known || closed || fresh.length) {
        knows();
        return kit.askToOpen(a, { known, fresh, closed, force, fed: [...sources(v), ...(kept.closed ? [shut] : [])] });
      }
      v.lean = true;
      byTrust = allowed(made, a.version) !== 't';
    }
    if (v.hosts.length)
      Promise.all([loadKeys(), loadSites()]).then(() => {
        if (mine === v.turn) v.access();
      });
    await lastTime.known;
    if (!still()) return;
    if (!force && stuck(p.id)) {
      waits('start');
      knows();
      if (stuck(p.id) === CRASHED)
        return kit.short(
          el('p', {}, 'Hetu closed suddenly last time, so its cards wait.'),
          kit.button('Start it', () => v.open({ force: true }), 'card-start'),
        );
      return tell(
        el(
          'div',
          {},
          el('p', {}, 'This card stopped answering last time.'),
          iconButton('play', 'Start it', () => v.open({ force: true }), { class: 'icon card-start' }),
        ),
      );
    }
    if (keyboard.asking()) {
      tell(PAUSED);
      await keyboard.clear();
      return still() ? v.open({ force }) : undefined;
    }
    // The last wait: the server isn't asked again after it. Whatever changes meanwhile opens the card anew, and then this opening is over. Only the end of a trust doesn't, so that's looked at here,
    // and that this version may open is noted only now.
    if (!t && !document.hidden && !(await pace.turn(v, { still, asked: force }))) return;
    if (byTrust) {
      if (!trusted?.mine(v.trusts)) {
        pace.up(v);
        return v.open({ force });
      }
      if (allowed(made, a.version) !== '1') allow(made, a.version, 't');
    }
    if (!document.hidden) mark(p.id, true);
    const watch = {
      stop: () => halt(GRABBED, 'This card kept taking the keyboard, so it was stopped.'),
      hung: () => halt('', 'This card stopped answering.'), // another card may have held it up, so its agent isn't told
      out: pause,
      did: (what) => {
        v.touched = performance.now();
        if (what === 'press' || what === 'up') v.pressing = what === 'press';
        if (views.has(v) && !v.trial) cardSteps?.did(p.id, what);
      },
      foot: (how) => {
        if (views.has(v)) foot(p.id, how, v.frame);
      },
      back: () => {
        if (views.has(v) && !v.frame) v.open({ force: true });
      },
    };
    // A computer of theirs draws it for this screen (drawn.js), or did until just now.
    v.root.querySelector('.made-there-row')?.remove();
    const there = !t && !v.trial && elsewhere?.at(p.id);
    if (there || elsewhere?.whyBack(p.id)) {
      const { drawThere, cameHome } = await get('custom/drawn.js');
      if (!still()) return;
      if (!there) cameHome(v, { el, choice: elsewhere });
      else {
        v.there = true;
        drawThere(v, {
          ...{ el, keyboard, watch, choice: elsewhere, to: there },
          name: (light) => frameName(v.state, light),
          scheme,
          still: () => mine === v.turn && views.has(v),
          place: (frame) => {
            v.frame = frame;
            wait.classList.remove('done');
            fill(holder, frame, wait);
          },
          up: () => {
            v.opens = 0;
            pace.up(v);
            kit.lastUp = performance.now();
            wait.remove();
          },
          home: () => v.open({ force: true }),
        });
        return void pace.up(v);
      }
    }
    const lane = t || OPEN ? '' : apart.at(p.id); // performance mode
    v.frame = el('iframe', {
      src: `${lane}${t ? `/desk/made/${made}/0?${t.rev}` : WITH ? `card/${made.slice(4)}` : `/desk/${OPEN ? 'open' : 'made'}/${made}/${a.version}?${a.edition}`}${globalThis.hetuFrameKey ? `&key=${globalThis.hetuFrameKey()}` : ''}`,
      name: frameName(v.state, scheme()),
      title: a.name,
      class: (t || a).kind === 'part' ? '' : 'white',
      sandbox: 'allow-scripts allow-forms',
      referrerpolicy: 'no-referrer',
      onload: () => {
        if (mine !== v.turn) return;
        v.opens = 0;
        pace.up(v);
        kit.lastUp = performance.now();
        wait.classList.add('done');
        setTimeout(() => {
          if (mine === v.turn) wait.remove();
        }, 200);
        // It has said so by now if it's the card. Something else came: open it the old way, once this frame is gone (opening again takes it away first).
        if (lane)
          setTimeout(() => {
            if (mine !== v.turn || v.port || !views.has(v)) return;
            apart.fails();
            v.frame?.remove();
            v.open({ force });
          }, 2000);
      },
    });
    keyboard.card(v.frame, watch);
    wait.classList.remove('done');
    fill(holder, v.frame, wait);
    lastTime.note(views);
    // A page that never arrives, or whose code never ends, says nothing itself.
    setTimeout(() => {
      if (mine !== v.turn || v.port || !v.root.isConnected) return;
      v.late = true;
      // One that hangs can hold up the others, so it's this card's only when it's the one that didn't start.
      if (v.untried && !v.trial && !document.hidden && ![...views].some((x) => x !== v && x.frame && !x.port))
        report({ problem: NEVER_STARTED, seen: placeHere() });
      fill(
        asking,
        el('p', {}, 'This card is taking long to start.'),
        el('button', { type: 'button', onclick: again }, 'Start it again'),
      );
    }, SLOW);
  };

  return { opening };
}
