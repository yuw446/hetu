// Which card each type of file opens in, as this person chose in Settings or with "Always" in a card's menu, on every device of theirs:
// { by: { type: opener }, no: [custom card] }. no: the custom cards that asked to open files and were turned down. Only the desk writes it: an agent's card
// asks by what its File inlet says it opens, and nothing goes to it by itself before the person said so. The rules: desk/cards/open-rules.js.
const TYPE = /^(?:[a-z]{2,10}|x-[a-z0-9]{0,10})$/,
  CARD = /^a[a-f0-9]{8,40}$/,
  OPENER = /^(?:file|note|sample|pd|made:a[a-f0-9]{8,40})$/,
  MOST = 60;

export function makeOpeners(db, now) {
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_settings') WHERE name = 'openers'").get())
    db.exec('ALTER TABLE desk_settings ADD COLUMN openers TEXT');
  const read = db.prepare('SELECT openers FROM desk_settings WHERE email = ?'),
    write = db.prepare(
      'INSERT INTO desk_settings (email, openers, updated_at) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET openers = excluded.openers, updated_at = excluded.updated_at',
    );
  const kept = (email) => JSON.parse(read.get(String(email).toLowerCase())?.openers || 'null');
  /** What the settings say of it: { openers }, or {} when nothing was chosen. */
  const of = (email) => {
    const openers = kept(email);
    return openers ? { openers } : {};
  };
  /**
   * Change some of it: { types: [type], opener }, or { no: custom card }. opener null goes back to Hetu's own choice. Only what changed is sent, so a device
   * that hasn't heard of the others' changes leaves them be. Answers false when it isn't that, or there's no room.
   */
  function set(email, change) {
    const { types, opener, no } = change || {},
      had = kept(email) || {},
      by = { ...had.by };
    let nos = had.no || [];
    if (no !== undefined) {
      if (types !== undefined || !CARD.test(String(no))) return false;
      nos = [...nos.filter((x) => x !== no), no].slice(-MOST);
    } else {
      if (!Array.isArray(types) || !types.length || types.length > 20 || !types.every((t) => TYPE.test(String(t))))
        return false;
      if (opener !== null && !OPENER.test(String(opener))) return false;
      for (const t of types)
        if (opener === null) delete by[t];
        else by[t] = opener;
      if (Object.keys(by).length > MOST) return false;
      nos = nos.filter((x) => opener !== `made:${x}`);
    }
    const next = { ...(Object.keys(by).length ? { by } : {}), ...(nos.length ? { no: nos } : {}) };
    write.run(String(email).toLowerCase(), Object.keys(next).length ? JSON.stringify(next) : null, now());
    return true;
  }
  return { of, set };
}
