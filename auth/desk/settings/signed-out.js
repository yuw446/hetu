// On the page that says they're signed out (src/routes/signing-in.js): this tab keeps the steps to undo, which may hold words out of the cards (boards/undoing.js), and messages that
// weren't sent (agents/talk-out.js).
for (const key of Object.keys(sessionStorage))
  if (/^hetu-(desk|home|open):(steps|out):/.test(key)) sessionStorage.removeItem(key);
