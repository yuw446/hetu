// The words that chains bring along: what a Usage card gives out at its limit, and a new record as text for a card.

const money = (n) => (n > 0 && n < 0.01 ? 'under $0.01' : `$${n.toFixed(2)}`),
  many = (n) => n.toLocaleString('en-US');
/** What a Usage card gives out when it reaches its limit. */
export function reached({ what, limit, of }, value) {
  const where = of === 'all' ? 'on all boards' : 'on this board';
  if (what === 'waiting')
    return `**${many(value)} runs** are waiting their turn ${where}. The limit is ${many(limit)}.`;
  const [now, most] = what === 'cost' ? [`About ${money(value)}`, money(limit)] : [many(value), many(limit)];
  return `**${now}${{ cost: ' of metered AI', tokens: ' tokens', runs: ' AI runs', failed: ' failures' }[what]}** in the last 24 hours ${where}. The limit is ${most}.`;
}

/** One new record as text for a card. */
export function describe(n) {
  const p = n.props || {},
    line = (name, v) => (v || v === 0 ? `- ${name}: ${v}` : null);
  const about =
    n.type === 'item'
      ? [
          line('Quantity', p.qty),
          line('Box', [p.box, p.box_name].filter(Boolean).join(' ')),
          line('Place', p.place),
          line('Photos', p.photos),
        ]
      : [];
  // An item's own notes; for the rest, the graph's text, which begins with the title.
  const own =
    n.type === 'item'
      ? p.notes
      : String(n.text || '')
          .replace(n.label, '')
          .trim();
  return [
    `**${n.label}**`,
    [...about, line('Tags', (p.tags || []).join(', ')), line('Link', n.url)].filter(Boolean).join('\n'),
    String(own || '').slice(0, 8000),
  ]
    .filter(Boolean)
    .join('\n\n');
}
