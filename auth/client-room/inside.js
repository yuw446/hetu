// Presses and keys inside a card that is a page of its own. Such a card is sealed in a frame with its own process, and Electron gives what's sent to a
// hidden page (sendInputEvent) to the page itself and never to a frame like that. So page.cjs tells which frame a press fell on, once it passed the
// guard for questions, and it's sent on from here to that frame, by Chromium's own debugging commands. No port is opened for them, and the
// seal stays: turning it off for the whole program would have worked too.
const LIVES = 4000; // ms after which a frame that isn't there is no longer waited for

/** w: the page's webContents. */
export function makeInside(w) {
  const d = w.debugger,
    frames = new Map(), // a frame's id → the session to reach it
    found = new Map(); // page.cjs's number for a frame → its id
  let line = Promise.resolve(),
    closed = false,
    typing = 0;
  const ask = (what, o = {}, session) => d.sendCommand(what, o, session);
  const attach = (session) =>
    ask('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, session);
  d.attach('1.3');
  d.on('message', (_, what, o) => {
    if (what === 'Target.attachedToTarget' && o.targetInfo.type === 'iframe')
      frames.set(o.targetInfo.targetId, o.sessionId);
    if (what === 'Target.detachedFromTarget') for (const [id, s] of frames) if (s === o.sessionId) frames.delete(id);
  });
  attach().catch(() => {});

  /** The session of the frame with this number, which page.cjs wrote on it. */
  async function sessionOf(n) {
    if (frames.has(found.get(n))) return frames.get(found.get(n));
    // Asked again for a while: a frame that's just been given the keyboard may be named without its id, and a new one has no session yet.
    for (const t = Date.now(); Date.now() - t < LIVES;) {
      const id = await ask('Runtime.evaluate', { expression: `document.querySelector('iframe[data-room="${n}"]')` })
        .then(({ result: { objectId } }) =>
          objectId
            ? ask('DOM.describeNode', { objectId }).finally(() =>
                ask('Runtime.releaseObject', { objectId }).catch(() => {}),
              )
            : null,
        )
        .then((x) => x?.node.frameId)
        .catch(() => null);
      if (frames.has(id)) {
        found.set(n, id);
        return frames.get(id);
      }
      await new Promise((r) => setTimeout(r, 30));
    }
    return null;
  }
  /** One after the other, so that a press never overtakes a move. */
  const queue = (what) => {
    line = line.then(() => (closed ? null : what())).catch(() => {}); // a frame that went meanwhile hears nothing
    return line;
  };
  const TYPES = { mousemove: 'mouseMoved', mousedown: 'mousePressed', mouseup: 'mouseReleased', wheel: 'mouseWheel' };
  let waiting = null; // the newest move, while an earlier one is on its way
  function send(m) {
    if (!Object.hasOwn(TYPES, m.type) || !Number.isInteger(m.n) || ![m.x, m.y].every(Number.isFinite)) return;
    if (m.type === 'mousemove') {
      const had = waiting;
      waiting = m;
      if (had) return;
    }
    queue(async () => {
      if (m.type === 'mousemove') {
        m = waiting;
        waiting = null;
      }
      const s = await sessionOf(m.n);
      if (!s) return;
      const pressing = m.type === 'mousedown' || m.type === 'mouseup';
      await ask(
        'Input.dispatchMouseEvent',
        {
          type: TYPES[m.type],
          x: m.x,
          y: m.y,
          button: pressing || m.held ? 'left' : 'none',
          buttons: m.type === 'mousedown' || (m.held && !pressing) ? 1 : 0,
          clickCount: pressing ? m.count || 1 : 0,
          ...(m.type === 'wheel' ? { deltaX: m.dx || 0, deltaY: m.dy || 0 } : {}),
        },
        s,
      );
    });
  }
  let settled = 0; // the frame known to have taken the keyboard
  /** The first press into a frame takes a moment to bring it the keyboard, and a key sent before that is lost. */
  async function takesKeys(n, s) {
    if (settled === n) return;
    for (const t = Date.now(); Date.now() - t < LIVES;) {
      const { result } = await ask('Runtime.evaluate', { expression: 'document.hasFocus()' }, s);
      if (result.value !== false) break;
      await new Promise((r) => setTimeout(r, 20));
    }
    settled = n;
  }
  /** A key for the frame that has the keyboard. Answers whether one has. */
  function key({ key: name, code, keyCode, modifiers = [] }) {
    if (!typing) return false;
    const n = typing,
      bits = { alt: 1, control: 2, meta: 4, shift: 8 },
      plain = !modifiers.includes('control') && !modifiers.includes('meta'),
      text = !plain ? '' : name === 'Enter' ? '\r' : name.length === 1 ? name : '',
      o = {
        key: name,
        code,
        windowsVirtualKeyCode: keyCode,
        modifiers: modifiers.reduce((sum, m) => sum | (bits[m] || 0), 0),
      };
    queue(async () => {
      const s = frames.get(found.get(n));
      if (!s) return;
      await takesKeys(n, s); // it was typed for this card, so it goes there, also when the page finds no card with the keyboard for a moment
      await ask(
        'Input.dispatchKeyEvent',
        { type: text ? 'keyDown' : 'rawKeyDown', ...o, ...(text ? { text } : {}) },
        s,
      );
      await ask('Input.dispatchKeyEvent', { type: 'keyUp', ...o }, s);
    });
    return true;
  }
  return {
    send,
    key,
    /** Which frame has the keyboard, by page.cjs's number, or 0. */
    types: (n) => {
      typing = Number.isInteger(n) ? n : 0;
      if (settled !== typing) settled = 0;
    },
    close: () => {
      closed = true;
    },
  };
}
