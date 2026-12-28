// When a person's notes ask before a link opens (desk/notes/links-out.js): 'away', before other sites, which is how it starts, 'all' or 'never'.
import { START, isLeaving } from '../../desk/cards/leaving-rules.js';

export function makeNoteLinks(db, now) {
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_settings') WHERE name = 'note_links'").get())
    db.exec('ALTER TABLE desk_settings ADD COLUMN note_links TEXT');
  const read = db.prepare('SELECT note_links FROM desk_settings WHERE email = ?'),
    write = db.prepare(
      'INSERT INTO desk_settings (email, note_links, updated_at) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET note_links = excluded.note_links, updated_at = excluded.updated_at',
    );
  /** What the settings say of it: { noteLinks }, or {} as it starts. */
  const of = (email) => {
    const it = read.get(String(email).toLowerCase())?.note_links;
    return it ? { noteLinks: it } : {};
  };
  /** Answers false when it's none of the three. */
  function set(email, choice) {
    if (!isLeaving(choice)) return false;
    write.run(String(email).toLowerCase(), choice === START ? null : choice, now());
    return true;
  }
  return { of, set };
}
