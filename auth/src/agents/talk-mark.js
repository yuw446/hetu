// What a card was when an AI answered in its chat (talks.js), so that the chat can say when it has changed since.
import crypto from 'node:crypto';

/** What a card is, as a short mark: itself, the cards in it if it's a stack, and what they're plugged into. Not where it is, how it looks or where a slider stands. */
export function makeMark({ promptOf, versionOf }) {
  return function markOf(email, { p, b }) {
    const l = b.layout,
      own = [p, ...l.panes.filter((x) => x.folder === p.id)],
      ids = new Set(own.map((x) => x.id)),
      app = (id) => l.panes.find((x) => x.id === id)?.app || '';
    const about = [
      own.map((x) => [
        x.id,
        x.app,
        x.made || '',
        x.made ? versionOf(email, x.made) || 0 : 0,
        x.piece || '',
        x.service || '',
        x.board || '',
        x.filter?.kind || '',
        x.every || '',
        x.rounds || '',
        promptOf(email, x.id),
      ]),
      (l.cables || [])
        .filter((c) => ids.has(c.from) || ids.has(c.to))
        .map((c) => [c.from, c.out, app(c.from), c.to, c.in, app(c.to)].join(' '))
        .sort(),
    ];
    return crypto.createHash('sha256').update(JSON.stringify(about)).digest('hex').slice(0, 16);
  };
}
