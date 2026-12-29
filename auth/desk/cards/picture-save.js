// Save a picture that a card made to their computer, called after the card.
const ENDS = { 'image/png': 'png', 'image/webp': 'webp' };

/** from: its address. title: the card's name, or ''. Answers whether it worked. */
export async function savePicture(el, from, title) {
  try {
    const r = await fetch(from);
    if (!r.ok) throw new Error('gone');
    const blob = await r.blob(),
      url = URL.createObjectURL(blob),
      name = (title || 'Picture')
        .replace(/[\\/:*?"<>|]+/g, ' ')
        .trim()
        .slice(0, 60),
      a = el('a', { href: url, download: `${name}.${ENDS[blob.type] || 'jpg'}`, hidden: true });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return true;
  } catch {
    return false;
  }
}
