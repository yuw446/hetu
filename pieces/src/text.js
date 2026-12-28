// A note's text: its first line is its title.
/** A note's text is Markdown whose first line is its title ("# Title" or plain). */
export function splitNote(text) {
  const lines = String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n');
  const first = lines.findIndex((l) => l.trim());
  if (first < 0) return { title: '', body: '' };
  const title = lines[first].replace(/^\s{0,3}#{1,6}\s+/, '').trim();
  return {
    title,
    body: lines
      .slice(first + 1)
      .join('\n')
      .replace(/^\n+/, ''),
  };
}
export const joinNote = (title, body) =>
  `# ${String(title).replace(/\s+/g, ' ').trim()}\n\n${String(body ?? '').trim()}`.trim() + '\n';
