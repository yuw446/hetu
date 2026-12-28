// Desk event and Desk action cards: hearing what's done on the desk, doing what a card asks for, and real lights at home. The rules are in happen-rules.js.
//
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { zoomAt, MIN_SCALE } from '../boards/camera.js';
import { isDeskCard } from './happen-rules.js';
import { api, OPEN } from '../shared/api.js';
import { ownId } from '../boards/nest.js';
import { LABELS } from './kinds.js';
import { boxedShape, picturesInto } from '../cords/patch.js';
import { safe } from '../settings/safe.js';
import { makeShaping } from './shaping.js';
import { get } from '../shared/parts.js';

export function makeActing(desk) {
  const {
    crossFade,
    DARK,
    PHONE,
    S,
    board,
    touch,
    ui,
    switchBoard,
    showScheme,
    typesIn,
    standsFor,
    helpers,
    parts,
    refused,
    paneById,
    titleFor,
    comesInto,
  } = desk;
  /** Desk event and Desk action cards (happen.js). They rest unless developer mode is on. */
  const hooksOff = () => (safe.on() ? 'Off in safe mode' : desk.devOn() ? '' : 'Needs Developer mode');
  const happen = parts.part(async () =>
    (await get('cards/happen.js')).makeHappen(helpers, {
      pane: paneById,
      layout: () => board().layout,
      off: hooksOff,
      phone: () => PHONE.matches,
      onBoard: (node) => ui.stage.contains(node),
      save: (id, change) => {
        const p = paneById(id);
        if (!p || refused(p, change)) return;
        Object.assign(p, change);
        for (const k of Object.keys(change)) if (change[k] === undefined) delete p[k];
        touch();
      },
      cards: (not) =>
        board()
          .layout.panes.filter((p) => p.id !== not && !p.id.includes('.') && !isDeskCard(p))
          .map((p) => [p.id, titleFor(p.id)]),
      boards: () => S.boards.map((b) => [b.id, b.name]),
      shield: (on) => ui.stage.classList.toggle('resting', on),
      unfit: unfitNow,
      run: doOnDesk,
    }),
  );
  /** They did this just now, or a custom card says they did, or an agent, undo or a tour: only the first goes to the Desk events. */
  function didIt(what, zoom = null) {
    if (hooksOff()) return;
    if (desk.openedByLink()) return; // an address opened it, not they
    const layout = S.current ? board()?.layout : null;
    if (
      !layout?.panes.some((p) => p.app === 'happen') ||
      desk.others ||
      desk.stepping ||
      document.body.classList.contains('guided') ||
      !desk.hand?.fresh()
    )
      return;
    if (what === 'zoom') happen.here?.zoomed(zoom.from, zoom.to);
    else if (happen.here) happen.here.happened(what);
    else if (what === 'open')
      happen.come().then(
        (x) => x.happened(what),
        () => {},
      );
  }
  /** Why a Desk action may not do anything just now, or ''. It's skipped then, and not done later. asks: where Hetu asks something, as a selector. */
  function unfitNow(does, asks) {
    const on = document.activeElement,
      shows = (n) => {
        const r = n.getBoundingClientRect();
        return (
          r.width > 0 &&
          r.height > 0 &&
          r.bottom > 0 &&
          r.right > 0 &&
          r.top < innerHeight &&
          r.left < innerWidth &&
          getComputedStyle(n).visibility !== 'hidden'
        );
      };
    if (document.hidden || !document.hasFocus()) return 'Skipped: not in front';
    if (on?.tagName === 'IFRAME' || typesIn(on)) return 'Skipped: you were in a card';
    if (
      S.focused ||
      S.deckOpen ||
      desk.beside?.on() ||
      !ui.panel.hidden ||
      !ui.menu.hidden ||
      document.querySelector('dialog[open], [role="menu"]:not([hidden], .fading)')
    )
      return 'Skipped: something was open';
    if (desk.tourShows() || [...document.querySelectorAll(asks)].some(shows)) return 'Skipped: something asks you';
    if (
      desk.holds.size ||
      desk.pinch?.on() ||
      document.body.classList.contains('dragging') ||
      ui.stage.classList.contains('gliding') ||
      ui.world.classList.contains('hush')
    )
      return 'Skipped: the board was moving';
    return does === 'board' && desk.leavingEnds() ? 'Skipped: something here is running' : '';
  }
  /** Do it. It moves the view, or changes how this tab looks and sounds, and nothing else. Answers how many ms the view moves, or false when it can't. */
  function doOnDesk(does, goes) {
    const ms = desk.STILL.matches ? 2 * desk.FADE : desk.GLIDE + 40,
      r = ui.stage.getBoundingClientRect();
    if (does === 'whole') {
      const to = desk.wholeView(MIN_SCALE);
      desk.glide(new Map(), () => to);
      return ms;
    }
    if (does === 'full') {
      const cam = board().layout.camera;
      desk.glide(new Map(), () => zoomAt(cam, 1 / cam.scale, r.width / 2, r.height / 2));
      return ms;
    }
    if (does === 'card') {
      if (!paneById(goes)) return false;
      desk.flyTo([standsFor(goes)]);
      return ms;
    }
    if (does === 'board') {
      if (!S.boards.some((b) => b.id === goes)) return false;
      switchBoard(goes);
      return ms;
    }
    if (does === 'theme') {
      desk.schemeHere = DARK.matches ? 'light' : 'dark';
      if (desk.crossing) showScheme();
      else crossFade(showScheme);
      return 0;
    }
    return !!desk.sounds?.hush() && 0;
  }
  /** Real lights at home (home-light.js). */
  const homeLight = parts.part(async () =>
    (await get('cards/home-light.js')).makeHomeLight(helpers, {
      kind: (app) => LABELS[app] || 'A card',
      far:
        OPEN || S.home
          ? null
          : async (id, body) => {
              const r = await api(`/desk/api/strip/${ownId(id)}`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify(body),
              });
              return { ...(await r.json().catch(() => ({}))), ok: r.ok };
            },
      from: (id) => comesInto(id, 'light')?.from || null,
      runs: (id) => !!desk.made.here?.runs(id),
      nudge: () => desk.flowSoon(),
    }),
  );
  /** Picture boxes (places.js): what goes where in a picture. */
  const places = parts.part(async () => {
    const [{ makePlaces }, video] = await Promise.all([get('cards/places.js'), desk.video.come()]);
    return makePlaces(helpers, {
      pane: paneById,
      set: (id, change) => {
        const p = paneById(id);
        if (!p || refused(p, change)) return;
        Object.assign(p, change);
        for (const k of Object.keys(change)) if (change[k] === undefined) delete p[k];
        touch();
        desk.flowSoon();
      },
      shape: (id) => boxedShape(board().layout, paneById(id)),
      pictures: (id) =>
        picturesInto(board().layout, id).map((c) => {
          const own = paneById(c.from)?.app === 'paint',
            made = own && desk.placing().ai.here?.pictureOf(c.from);
          return {
            id: c.from,
            title: c.as || titleFor(c.from),
            own,
            src: own ? (made ? `/desk/api/ai/drawn/${made}` : '') : video.stillOf(c.from) || '',
          };
        }),
    });
  });
  const shaping = makeShaping({
    openMenu: helpers.openMenu,
    icon: helpers.icon,
    layout: () => board()?.layout ?? { panes: [], cables: [] },
    made: () => desk.made.here,
    menuSize: () => desk.placing().menuSize(),
    flash: desk.flash,
  });
  /** Website cards (website.js): a page of theirs, and what visitors do on it as cords. */
  const website = parts.part(async () => {
    const [{ makeWebsite }, video] = await Promise.all([get('cards/website.js'), desk.video.come()]);
    return makeWebsite(helpers, {
      watch: video.watchView,
      made: desk.made,
      layout: () => board().layout,
      page: (id) => desk.textInto(id, 'page'),
      open: desk.openSite,
      flash: desk.flash,
      here: () => S.current,
      flowSoon: desk.flowSoon,
      shaping,
      menuUnder: (...a) => desk.placing().menuUnder(...a),
      set: (id, change) => {
        const p = paneById(id);
        if (!p || refused(p, change)) return false;
        Object.assign(p, change);
        touch();
        return true;
      },
    });
  });
  /** "Put on a website…" on a card: the window for the Website card its picture goes into, which it gets first. Other cards open the window themselves. */
  async function siteOn(id) {
    const { firstCords, givesPage, siteAfter } = await get('cards/site-start.js'),
      p = paneById(id),
      { addPane, cordsNow, showOnce, drawCords, held, roomsOf } = desk.placing(),
      b = board();
    if (!givesPage(p) || id.includes('.')) return desk.openSite(id);
    let web = siteAfter(b.layout, id);
    if (!web) {
      if (held()) return;
      const was = cordsNow(),
        size = { w: 480, h: 360 };
      const at = { x: p.x + p.w + 48 + size.w / 2, y: p.y + size.h / 2, free: roomsOf(b.layout) };
      web = addPane('site', {}, { at, ...size });
      if (!web) return; // a full board asks first
      const asks = (x) => !!desk.made.here?.codeOf(x.id)?.hosts.length;
      b.layout.cables = [...b.layout.cables, ...firstCords(b.layout, id, web.id, asks)];
      showOnce(was);
      touch(b);
      drawCords();
      desk.flowSoon();
      desk.video.refresh();
    }
    return desk.openSite(web.id);
  }
  const keep = (ids) => {
    for (const x of [happen, homeLight, website]) x.keep(ids);
    shaping.keep();
  };
  return { hooksOff, happen, didIt, homeLight, places, website, shaping, siteOn, keep };
}
