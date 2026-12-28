// How the desk looks and works for this person, as they chose in Settings: showing each choice, and keeping it.
//
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { isFolder, OUT } from '../boards/folder.js';
import { api, OPEN } from '../shared/api.js';
import { isBoardCard } from '../boards/nest.js';
import { MODES, modes } from './modes.js';
import { safe } from './safe.js';
import { apart } from '../custom/apart.js';
import { chartLook, lookCss } from '../custom/looks.js';
import { get } from '../shared/parts.js';
import { icon } from '../shared/icons.js';
import { wearProfile } from './profile-pick.js';

export function makeChoices(desk) {
  const {
    iconOf,
    accentOf,
    crossFade,
    SCHEME,
    DARK,
    fill,
    el,
    S,
    board,
    here,
    appOf,
    cacheSave,
    flush,
    ui,
    settings,
    missing,
    showCard,
    closeUp,
    paneById,
    titleFor,
    mayDev,
  } = desk;
  // ---------- modes (modes.js): what one holds is shown from there, and a change to it by hand is that mode's ----------
  const devNow = () => modes.on('dev', S.settings.dev);
  /** change(): turn a mode on, or change one. The page loads again when developer mode changes with it, as it does for the switch in Settings. */
  async function inMode(change) {
    const was = devNow();
    let turned = false;
    changing = true;
    try {
      change();
      turned = mayDev() && devNow() !== was;
    } finally {
      changing = false;
    }
    if (turned) {
      clearTimeout(desk.saveTimer);
      await flush().catch(() => {});
      location.reload();
    } else dev = devNow();
    return true;
  }
  const keptBy = (key, on) => inMode(() => modes.change(key, on));
  async function setMode(mode) {
    await inMode(() => modes.choose(mode, here().id));
    if (MODES[mode].wants === 'dev' && mayDev() && !S.settings.dev) settings({ at: 'Developer' });
  }
  /** The mark in the bar wears the mode's icon in place of its dots, so it's seen from every board. */
  function showMode() {
    const m = modes.now() === 'everyday' ? null : MODES[modes.now()],
      says = `Hetu menu${S.profile === 'work' ? '. Work is open' : ''}${m ? `. ${m.name} is on` : ''}`;
    fill(ui.menuButton.querySelector('.mark-more'), icon(m ? m.icon : 'more'));
    ui.menuButton.classList.toggle('in-mode', !!m);
    wearProfile({ fill }, { S, mark: ui.menuButton });
    ui.menuButton.title = says;
    ui.menuButton.setAttribute('aria-label', says);
  }
  let changing = false, // from this tab
    dev = null;
  modes.hear(() => {
    if (!S.current) return;
    showMarks();
    desk.drawCords();
    showMotion();
    showLoad();
    desk.made.here?.pace();
    if (!changing && dev !== false && !devNow()) devOff();
    if (!changing) dev = devNow();
  });
  addEventListener('storage', (e) => modes.heard(e));
  /** Sockets show what they carry, unless this person hid that. */
  const showMarks = () => {
    showMode();
    document.body.classList.toggle('no-marks', !modes.on('marks', S.settings.marks !== false));
  };
  async function setMarks(on) {
    if (modes.holds('marks')) return keptBy('marks', on);
    const was = S.settings.marks;
    S.settings.marks = on;
    showMarks();
    desk.drawCords();
    const r = await api('/desk/api/settings', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ marks: on }),
    }).catch(() => null);
    if (!r?.ok) {
      S.settings.marks = was;
      showMarks();
      desk.drawCords();
      return false;
    }
    cacheSave();
    return true;
  }
  /** The borders given to cards (edge.js) are dimmed, unless this person wants them at full strength. */
  const showStrong = () => document.body.classList.toggle('strong-borders', !!S.settings.strongBorders);
  async function setStrong(on) {
    const was = S.settings.strongBorders;
    S.settings.strongBorders = on;
    showStrong();
    const r = await api('/desk/api/settings', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ strongBorders: on }),
    }).catch(() => null);
    if (!r?.ok) {
      S.settings.strongBorders = was;
      showStrong();
      return false;
    }
    cacheSave();
    return true;
  }
  /** "Animations" in Settings: Dynamic, where cards grow and shrink as they come, go and change size, or Less Motion, where they only fade. Dynamic
   *  until this person chooses. A device that asks for less motion gets neither (STILL). */
  const calm = () => modes.on('lessMotion', S.settings.lessMotion);
  const showMotion = () => document.body.classList.toggle('less-motion', calm());
  async function setCalm(on) {
    if (modes.holds('lessMotion')) return keptBy('lessMotion', on);
    const was = S.settings.lessMotion;
    S.settings.lessMotion = on;
    showMotion();
    const r = await api('/desk/api/settings', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ lessMotion: on }),
    }).catch(() => null);
    if (!r?.ok) {
      S.settings.lessMotion = was;
      showMotion();
      return false;
    }
    cacheSave();
    return true;
  }
  /** "Performance on the board" in Settings: how much the open board asks of this device (boardload.js). A board that takes a lot says so once, with this off too,
   *  so the part comes a while after the page, when nothing waits for it. */
  const loadPart = () =>
    (desk.loadComes ||= Promise.all([get('boards/boardload.js'), desk.made.come()])
      .then(([m]) => {
        desk.boardLoad = m.makeBoardLoad(desk.helpers, {
          on: () => modes.on('boardLoad', S.settings.boardLoad),
          board: () => here(),
          logs: () => S.owner && !S.home,
          camera: () => board()?.layout.camera,
          faster: {
            chance: apart.chance,
            async turn() {
              if (apart.chance() === 'off') apart.set(true);
              if (apart.chance() !== 'next') return false;
              clearTimeout(desk.saveTimer);
              await flush().catch(() => {});
              location.reload();
              return true;
            },
          },
          watch: (hear) =>
            desk.made.here?.watch(
              hear &&
                ((id, m) => {
                  apart.heard(id, m);
                  hear(id, m);
                }),
            ),
          stored: (id) => desk.made.here?.stored(id) || '',
          cards: () =>
            board()
              .layout.panes.filter((p) => p.id !== OUT && !isFolder(p) && !isBoardCard(p) && !p.empty)
              .map((p) => ({
                id: p.id,
                kind: p.app === 'made' ? 'made' : appOf(p) || p.app === 'browser' ? 'app' : 'own',
              })),
          name: titleFor,
          icon: (id) => {
            const p = paneById(id);
            return p ? iconOf(p) : 'close';
          },
          colour: (id) => {
            const p = paneById(id);
            return p ? accentOf(p) : 'var(--dim)';
          },
          go: showCard,
          settings: (from) => settings({ at: 'Board', restore: from || ui.menuButton }),
        });
        document.body.append(desk.boardLoad.root, desk.boardLoad.panel);
        desk.boardLoad.moved();
      })
      .catch((e) => {
        desk.loadComes = null;
        throw e;
      }));
  function showLoad() {
    if (OPEN) return;
    if (desk.boardLoad) desk.boardLoad.moved();
    else if (modes.on('boardLoad', S.settings.boardLoad)) loadPart().catch(missing);
    else desk.loadSoon ||= setTimeout(() => loadPart().catch(() => {}), 8000);
  }
  async function setLoad(on) {
    if (modes.holds('boardLoad')) return keptBy('boardLoad', on);
    const was = S.settings.boardLoad;
    S.settings.boardLoad = on;
    showLoad();
    const r = await api('/desk/api/settings', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ boardLoad: on }),
    }).catch(() => null);
    if (!r?.ok) {
      S.settings.boardLoad = was;
      showLoad();
      return false;
    }
    cacheSave();
    return true;
  }
  /** "Theme" in Settings: Light, Dark, or what each device is set to. Everything on the desk follows at once, custom cards too (scheme.js). */
  function showScheme() {
    const now = (desk.schemeHere ?? S.settings.scheme) || '',
      root = document.documentElement;
    if (now === SCHEME.now) return;
    if (now) root.dataset.scheme = now;
    else delete root.dataset.scheme;
    SCHEME.set(now);
    desk.made.here?.dressAll();
    desk.mods?.dress();
  }
  /** Hetu's look as they set it (looks.js), on everything here and in the cards written for Hetu. Never in safe mode, nor on a board that's open to all. */
  const lookNow = () => (OPEN || safe.on() ? null : S.settings.look || null),
    lookSheet = new CSSStyleSheet();
  let lookShown = 'null',
    chartAs = null;
  function showLook() {
    const look = lookNow(),
      key = JSON.stringify(look);
    if (key === lookShown) return;
    lookShown = key;
    lookSheet.replaceSync(lookCss(look));
    if (!document.adoptedStyleSheets.includes(lookSheet))
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, lookSheet];
    chartAs = chartLook(look);
    get('shared/kit.js')
      .then((m) => m.wearChart(chartAs))
      .catch(() => {});
    for (const p of board()?.layout.panes || []) if (p.app === 'made') desk.showDress(p);
    desk.made.here?.dressAll();
    desk.drawCordsNext();
  }
  // Charts people wrote themselves, in use in the cards here (shapes.js, draws.js). Not in safe mode either, nor on a board that's open to all.
  const drawsNow = () => (OPEN || S.home || S.offline || safe.on() ? [] : S.draws || []),
    drawsOf = () =>
      drawsNow()
        .map((d) => `${d.as} ${d.key}`)
        .join();
  const drawsHow = () => ({
    look: chartAs,
    dark: SCHEME.now ? SCHEME.now === 'dark' : DARK.matches,
    still: matchMedia('(prefers-reduced-motion: reduce)').matches,
  });
  const drawer = () =>
    (desk.drawing ||= get('custom/draws.js').then(({ makeDraws }) => makeDraws({ el, list: drawsNow, now: drawsHow })));
  function showDraws() {
    desk.drawing?.then((d) => d.changed());
    desk.made.here?.redraw();
  }
  /** Use a chart, or without which one go back to Hetu's own: for this name, or for all. Answers what went wrong, or ''. */
  async function setDraws(which, as) {
    if (which && safe.on()) return 'Safe mode always shows Hetu’s own charts.';
    const r = await api('/desk/api/draws', {
        method: which ? 'PUT' : 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(which || { as }),
      }).catch(() => null),
      said = await r?.json().catch(() => null);
    if (!r?.ok) return said?.error || (r ? 'That didn’t work. Try again.' : 'You seem to be offline.');
    S.draws = said.draws;
    showDraws();
    return '';
  }
  /** Use this look, or with null Hetu's own. card: the one that offers it. Answers what went wrong, or ''. */
  async function setLook(look, card = '') {
    if (look && safe.on()) return 'Safe mode always shows Hetu’s own look.';
    const r = await api('/desk/api/settings', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ look, ...(look ? { card } : {}) }),
      }).catch(() => null),
      said = await r?.json().catch(() => null);
    if (!r?.ok) return said?.error || (r ? 'That didn’t work. Try again.' : 'You seem to be offline.');
    if (said.settings.look) S.settings.look = said.settings.look;
    else delete S.settings.look;
    crossFade(showLook);
    cacheSave();
    return '';
  }
  async function setScheme(scheme) {
    desk.schemeHere = null;
    const was = S.settings.scheme;
    S.settings.scheme = scheme;
    crossFade(showScheme);
    const r = await api('/desk/api/settings', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ scheme: scheme || null }),
    }).catch(() => null);
    if (!r?.ok) {
      S.settings.scheme = was;
      crossFade(showScheme);
      return false;
    }
    cacheSave();
    return true;
  }
  /**
   * "Stable layout" in Settings: things keep their places, even if that leaves gaps. Anything that would move or resize what's on the
   * desk by itself, only to look tidier, asks this first. On until this person turns it off.
   */
  const stable = () => S.settings.stableLayout !== false;
  async function setStable(on) {
    const was = S.settings.stableLayout;
    S.settings.stableLayout = on;
    closeUp();
    const r = await api('/desk/api/settings', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ stableLayout: on }),
    }).catch(() => null);
    if (!r?.ok) {
      S.settings.stableLayout = was;
      closeUp();
      return false;
    }
    cacheSave();
    return true;
  }
  /** The line round the board while someone else is on it (rim.js). On until this person turns it off. */
  const edgeOn = () => S.settings.edge !== false;
  async function setEdge(on) {
    const was = S.settings.edge;
    S.settings.edge = on;
    desk.ais.again();
    const r = await api('/desk/api/settings', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ edge: on }),
    }).catch(() => null);
    if (!r?.ok) {
      S.settings.edge = was;
      desk.ais.again();
      return false;
    }
    cacheSave();
    return true;
  }
  /** Whether an agent may ask what's in view (view.js). */
  async function setSee(on) {
    const was = S.settings.seeView;
    S.settings.seeView = on;
    const r = await api('/desk/api/settings', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ seeView: on }),
    }).catch(() => null);
    if (!r?.ok) {
      S.settings.seeView = was;
      return false;
    }
    cacheSave();
    return true;
  }
  /** Save which cards are in the quick menu, by key; null for the usual ones. */
  async function setQuick(keys) {
    const r = await api('/desk/api/settings', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ quick: keys }),
    }).catch(() => null);
    if (!r?.ok) return false;
    S.settings.quick = keys;
    cacheSave();
    return true;
  }
  /** Whether a double-click opens the quick menu (quickOn in ring.js). */
  async function setQuickMenu(on) {
    const was = S.settings.quickMenu;
    S.settings.quickMenu = on;
    desk.showEmpty();
    const r = await api('/desk/api/settings', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ quickMenu: on }),
    }).catch(() => null);
    if (!r?.ok) {
      S.settings.quickMenu = was;
      desk.showEmpty();
      return false;
    }
    cacheSave();
    return true;
  }
  /** Developer mode, on or off. The page reloads, because the apps it may frame change with it. */
  async function setDevMode(on) {
    if (on && modes.holds('dev') && S.settings.dev) return keptBy('dev', null);
    if (on && modes.holds('dev')) modes.change('dev', null);
    clearTimeout(desk.saveTimer);
    await flush().catch(() => {});
    const r = await api('/desk/api/settings', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ dev: on }),
    }).catch(() => null);
    if (!r?.ok) return false;
    S.settings.dev = on;
    cacheSave();
    try {
      localStorage.setItem('hetu-dev', on ? '1' : '0');
    } catch {} // other tabs hear it
    location.reload();
    return true;
  }
  /** It was turned off in another tab: what needs it stops here at once. Turned on, it waits until this page loads again, since that may have been someone else who signed in there. */
  function followDev(e) {
    if (e.key !== 'hetu-dev' || e.newValue !== '0' || !mayDev()) return;
    S.settings.dev = false;
    if (!devNow()) devOff();
  }
  function devOff() {
    desk.mods?.again();
    desk.happen.here?.again();
    if (S.current) desk.showStarts();
  }

  return {
    showMarks,
    setMarks,
    showStrong,
    setStrong,
    calm,
    showMotion,
    setCalm,
    loadPart,
    showLoad,
    setLoad,
    showScheme,
    lookNow,
    showLook,
    drawsNow,
    drawsOf,
    drawsHow,
    drawer,
    showDraws,
    setDraws,
    setLook,
    setScheme,
    stable,
    setStable,
    edgeOn,
    setEdge,
    setSee,
    setQuick,
    setQuickMenu,
    setDevMode,
    setMode,
    inMode,
    followDev,
  };
}
