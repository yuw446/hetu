// Text from outside Hetu, made fit to show and keep (map.js, repo-read.js).

/** One line of plain text, safe to show and to keep: no control or direction characters, no markup, no address. */
export const plain = (s, most) => {
  const t = String(s ?? '')
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cn}<>`]/gu, ' ')
    .replace(/\bhttps?:\/\/\S+/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  return t.length <= most ? t : `${t.slice(0, most - 1).replace(/\s+\S*$/, '')}…`;
};
