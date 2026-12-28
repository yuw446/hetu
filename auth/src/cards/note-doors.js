// Files for notes that an agent sends (the tool note_add_files). A picture can't come through the MCP itself, so the agent asks for an
// address for each file, sends the file there with plain PUTs, and gets back the line of Markdown to write into a note. The files go to
// the pieces service the way the desk's do (files.js), under the same limits. An address is a secret for one file and half an hour, it
// only takes that file in, and it stops when its agent is paused or cut off. Nothing changes a note here: pieces_write_note does,
// with its own rules, and a file that no note points at is gone a week later.
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { fileMark } from '../../desk/notes/markdown.js';
import { PART } from './files.js';

const OPEN_FOR = 30 * 60_000,
  AT_ONCE = 20,
  OPEN = 60,
  DAY = 24 * 3600_000,
  NAME = 200;
const ADAY = 500 * 1024 * 1024; // bytes that agents may send in 24 hours, all together, so they can't use up the room for a person's own files
export const DOOR = '/desk/api/files/uploads/given/'; // nginx takes 4 MB at a time here already (deploy/nginx-hetu.conf)
const HOW =
  'f=\'FILE\'; u=\'ADDRESS\'; s=$(wc -c < "$f"); at=0; while [ $at -lt $s ]; do tail -c +$((at+1)) "$f" | head -c 4194304 | curl -sS --fail-with-body -X PUT --data-binary @- "$u?at=$at" || break; at=$((at+4194304)); done';

/**
 * files: noteFiles (files.js). base: Hetu's own address. still(email, conn): whether that agent is connected and not paused.
 */
export function noteDoors({ files, base, still = () => true, now = Date.now }) {
  const doors = new Map(); // what an address ends with → { email, conn, name, size, until, upload }
  let sent = []; // what agents sent lately: { at, size }
  const no = (status, message) => ({ status, message });
  const lately = () => {
    sent = sent.filter((s) => s.at > now() - DAY);
    return sent.reduce((n, s) => n + s.size, 0);
  };

  /** The tool: { files: [{ name, size }] }. Answers an address for each. */
  function tool(email, a, conn = '') {
    const list = a?.files;
    if (!Array.isArray(list) || !list.length || list.length > AT_ONCE)
      return no(400, `files is a list of 1 to ${AT_ONCE} files, each { name, size }.`);
    for (const f of list) {
      if (typeof f?.name !== 'string' || !f.name.trim() || f.name.length > NAME)
        return no(400, `Each file needs a name, up to ${NAME} characters, with its ending: "stairs.mp4".`);
      if (!Number.isSafeInteger(f.size) || f.size < 1)
        return no(400, `size is how many bytes the file has, from wc -c or stat. “${f.name}” has none.`);
    }
    if (lately() + list.reduce((n, f) => n + f.size, 0) > ADAY)
      return no(
        429,
        `That’s more than agents may add in a day: ${ADAY / 1024 / 1024} MB in 24 hours. Nothing was added. Send smaller files, or ask Fran to add these on the desk.`,
      );
    for (const [k, d] of doors) if (d.until <= now()) doors.delete(k);
    while (doors.size + list.length > OPEN) doors.delete(doors.keys().next().value);
    const out = list.map(({ name, size }) => {
      const token = crypto.randomBytes(24).toString('hex');
      doors.set(token, { email, conn, name, size, until: now() + OPEN_FOR, upload: null });
      return { name, address: `${base}${DOOR}${token}` };
    });
    return {
      status: 200,
      files: out,
      minutes: OPEN_FOR / 60_000,
      how: `Send the files one after the other, each to its own address. In a shell, for a file of any size: ${HOW}`,
      next: 'The answer to a file’s last part has its markdown. Put that line in the note with pieces_edit_note, on a line of its own, just as it is. The addresses are secrets, so don’t show them.',
    };
  }

  /** What an address stands for, or null. */
  function behind(token) {
    const d = doors.get(String(token));
    if (d && d.until > now() && still(d.email, d.conn)) return d;
    doors.delete(String(token));
    return null;
  }

  /** The upload at the pieces service begins with the first part, so an address nobody uses takes no room. */
  async function begin(d, res) {
    if (lately() + d.size > ADAY) return { status: 429, error: 'Agents have added as much as they may in a day.' };
    const one = { at: now(), size: d.size };
    sent.push(one); // before asking, so files that start at the same moment see each other
    let r;
    try {
      return (r = await files.begin(res, d.email, { name: d.name, size: d.size }));
    } finally {
      if (r?.status !== 201) sent = sent.filter((x) => x !== one);
    }
  }

  /** A part of a file, sent to an address. Answers what to say: { status, ... }. at: where the part goes, 0 when left out. */
  async function part(req, res, token, at) {
    const d = behind(token);
    if (!d) return { status: 404, error: 'This address doesn’t work any more. note_add_files gives a new one.' };
    if (!d.upload) {
      if (Number(at || 0) !== 0) return { status: 409, error: 'Start with the first part.', got: 0 };
      d.upload = begin(d, res);
    }
    const u = await d.upload;
    if (u.status !== 201) {
      d.upload = null;
      return u;
    }
    const r = await files.part(req, res, d.email, u.id, at || '0');
    if (r.status === 404) d.upload = null; // it stood still too long
    return r.file ? marked(r.file) : r;
  }
  function marked(file) {
    const { name, url, kind, size, w, h, n } = file,
      dims = w && h ? `${w}x${h}` : '';
    const hint =
      kind === 'image' ? dims : kind === 'video' ? [dims, n].filter(Boolean).join(',') : kind === 'audio' ? n : size;
    return {
      status: 200,
      kind,
      markdown: fileMark({ name, href: `${url}${hint ? `#${hint}` : ''}`, shown: kind === 'image' }),
    };
  }
  /** A file that came to Hetu itself, for an agent's note: a frame of a render from a computer (far-tools.js). It counts as one an agent sent. */
  async function keep(email, conn, name, bytes) {
    if (!still(email, conn)) return { status: 400, error: 'Hetu has no notes of yours to keep a picture for.' };
    const nobody = new EventEmitter(), // no request waits for it that could be closed
      u = await begin({ email, conn, name, size: bytes.length }, nobody);
    if (u.status !== 201) return u;
    for (let at = 0; at < bytes.length; at += PART) {
      const piece = bytes.subarray(at, at + PART),
        req = Object.assign(Readable.from([piece]), { headers: { 'content-length': String(piece.length) } });
      const r = await files.part(req, nobody, email, u.id, String(at));
      if (!still(email, conn)) return { status: 400, error: 'That AI isn’t connected any more, or is paused.' };
      if (r.file) return marked(r.file);
      if (r.status !== 200) return r;
    }
    return { status: 502, error: 'The picture couldn’t be kept.' };
  }
  /** Its person signed out. */
  const shut = (email) => {
    for (const [k, d] of doors) if (d.email === email) doors.delete(k);
  };
  return { tool, part, keep, shut };
}
