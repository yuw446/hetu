// The apps Hetu knows, and which of their tools agents may have. An agent gets a tool of theirs only when it's in this table, and gives
// it only the fields that stand here: whatever else the app adds later is refused until someone has looked at it and written it down.
//
// - does: 'changes' for one that changes something, which wants Fran's yes for a session. Left out, it only looks and must say so itself.
// - weighs(input, was): whether this use reaches other people or deletes for good, so that it asks each time, also in YOLO mode. true: always. says: that, for the agent.
// - was: how to read what stands there before a change, for weighs and for the list Fran sees: { tool, of(input) }, a tool of this table and its input.
// - An entry holds for one exact address and one exact issuer of its sign-ins.
// - fixed: what Hetu puts in itself, where the tool has such a field, whatever the agent says. So a search stays in the workspace.
// - gives: what goes on of its answer (app-mail.js), for an app where not all of it may.
// - strangers: anyone can write there, so reading in it counts as in an app Hetu doesn't know (app-sessions.js).
// - scopes: exactly what a sign-in asks for, each with what it allows in words, where the app's own list isn't gone by. more: what the window says besides.
// - One that should only look, but says of itself that it changes or destroys something, is refused all the same (app-gate.js).
//
// The fields are as the apps described them on Dec 26, 2026, and Gmail on Dec 28.
import { GOOGLE, MAIL } from './app-google.js';
import { drafts, labels, oneMail, oneThread, threads } from './app-mail.js';
import { editWeighs, HOSTS, newPagesWeigh } from './app-notion.js';

const text = (max = 500) => ({ is: 'text', max }),
  id = { is: 'text', max: 200 },
  number = (from, to) => ({ is: 'number', from, to }),
  one = (...of) => ({ is: 'one', of }),
  list = (max, long = 60) => ({ is: 'list', max, long }),
  yes = { is: 'yes' },
  shape = (of) => ({ is: 'shape', of }), // an object with these fields
  rows = (max, of) => ({ is: 'rows', max, of }), // a list of such objects
  values = { is: 'values' }, // a page's own properties, by name
  addresses = { is: 'list', max: 20, long: 254, like: /^[^\s@<>,;:"]+@[^\s@<>,;:"]+$/ },
  format = one('PLAIN_TEXT', 'MINIMAL', 'METADATA_ONLY');
/** For an agent, what of a change in Notion asks each time. */
const ASKS_FOR =
  'Asks each time when it names a person, or loads something from outside Notion. A bare id in properties counts as a person, so write a relation as links to the pages.';
const task = {
  content: text(500),
  description: text(5000),
  dueString: text(100),
  deadlineDate: text(40),
  duration: text(20),
  priority: one('p1', 'p2', 'p3', 'p4'),
  labels: list(20),
  projectId: id,
  sectionId: id,
  parentId: id,
  order: number(-100_000, 100_000),
};

export const CHECKED = {
  notion: {
    name: 'Notion',
    about: 'Looks up and changes pages in one workspace.',
    url: 'https://mcp.notion.com/mcp',
    issuer: 'https://mcp.notion.com',
    hosts: HOSTS,
    tools: {
      'notion-search': {
        fields: { query: text(), page_size: number(1, 25), page_url: { is: 'place', max: 300 }, teamspace_id: id },
        fixed: { query_type: 'internal', content_search_mode: 'workspace_search' },
      },
      'notion-fetch': { fields: { id: { is: 'place', max: 300 } } },
      'notion-create-pages': {
        does: 'changes',
        fields: {
          pages: rows(10, { properties: values, content: text(20_000), icon: text(8) }),
          parent: shape({ type: one('page_id', 'data_source_id'), page_id: id, data_source_id: id }),
        },
        weighs: newPagesWeigh,
        says: ASKS_FOR,
      },
      // Left out: allow_deleting_content, which deletes the pages inside, and a cover or icon from another site.
      'notion-update-page': {
        does: 'changes',
        fields: {
          page_id: { is: 'place', max: 300 },
          command: one('update_properties', 'update_content', 'insert_content', 'replace_content'),
          properties: values,
          content: text(20_000),
          new_str: text(20_000),
          content_updates: rows(20, { old_str: text(5000), new_str: text(5000), replace_all_matches: yes }),
          position: shape({ type: one('start', 'end', 'after_content', 'before_content'), anchor: text(1000) }),
        },
        weighs: editWeighs,
        says: ASKS_FOR,
        was: { tool: 'notion-fetch', of: (input) => ({ id: input.page_id }) },
      },
      // A comment is told to whoever follows the page.
      'notion-create-comment': {
        does: 'changes',
        fields: { page_id: { is: 'place', max: 300 }, markdown: text(2000), selection_with_ellipsis: text(200) },
        weighs: true,
      },
    },
  },
  // Its address for a program that never sends: the tools that do aren't there. Left out besides: changing a draft, since Fran may be about to send
  // it, and whatever moves, labels or deletes mail.
  gmail: {
    name: 'Gmail',
    about: 'Reads your mail and creates drafts. It can’t send.',
    url: 'https://gmailmcp.googleapis.com/mcp/v1self',
    issuer: GOOGLE,
    hosts: ['mail.google.com'],
    strangers: true,
    scopes: MAIL,
    more: 'Mails with a sign-in code, a new password or a warning about an account are held back, but Hetu can miss one.',
    tools: {
      search_threads: {
        fields: {
          query: text(),
          pageSize: number(1, 50),
          pageToken: text(2000),
          view: one('THREAD_VIEW_MINIMAL', 'THREAD_VIEW_METADATA_ONLY', 'THREAD_VIEW_SUMMARY'),
        },
        gives: threads,
      },
      get_thread: { fields: { threadId: id, messageFormat: format }, gives: oneThread },
      get_message: { fields: { messageId: id, messageFormat: format }, gives: oneMail },
      list_drafts: {
        fields: {
          query: text(),
          pageSize: number(1, 50),
          pageToken: text(2000),
          view: one('DRAFT_VIEW_METADATA_ONLY', 'DRAFT_VIEW_FULL'),
        },
        gives: drafts,
      },
      get_draft: { fields: { draftId: id, messageFormat: format }, gives: oneMail },
      list_labels: { fields: {}, gives: labels },
      create_draft: {
        does: 'changes',
        fields: {
          to: addresses,
          cc: addresses,
          bcc: addresses,
          subject: text(500),
          body: text(20_000),
          replyToMessageId: id,
          includeSignature: yes,
        },
        gives: oneMail,
      },
    },
  },
  todoist: {
    name: 'Todoist',
    about: 'Looks up and changes tasks and projects.',
    url: 'https://ai.todoist.net/mcp',
    issuer: 'https://todoist.com',
    hosts: ['todoist.com'],
    tools: {
      'find-tasks': {
        fields: {
          searchText: text(),
          projectId: id,
          sectionId: id,
          parentId: id,
          labels: list(10),
          limit: number(1, 100),
          cursor: id,
        },
      },
      'find-tasks-by-date': {
        fields: {
          startDate: text(40),
          daysCount: number(1, 30),
          overdueOption: one('overdue-only', 'include-overdue', 'exclude-overdue'),
          limit: number(1, 100),
          cursor: id,
        },
      },
      'find-projects': { fields: { searchText: text(), limit: number(1, 100), cursor: id } },
      'find-sections': { fields: { projectId: id, searchText: text() } },
      'find-labels': { fields: { searchText: text(), limit: number(1, 100), cursor: id } },
      'find-comments': { fields: { taskId: id, projectId: id, limit: number(1, 50), cursor: id } },
      'get-overview': { fields: { projectId: id } },
      search: { fields: { query: text() } },
      fetch: { fields: { id } },
      'add-tasks': { does: 'changes', fields: { tasks: rows(25, { ...task, responsibleUser: one('me') }) } },
      'update-tasks': {
        does: 'changes',
        fields: { tasks: rows(25, { ...task, id, responsibleUser: one('me', 'unassign'), replaceRecurrence: yes }) },
      },
      'complete-tasks': { does: 'changes', fields: { ids: list(50, 200) } },
      'uncomplete-tasks': { does: 'changes', fields: { ids: list(50, 200) } },
      'reschedule-tasks': {
        does: 'changes',
        fields: { tasks: rows(50, { id, date: text(40), duration: text(20) }) },
      },
      'add-sections': {
        does: 'changes',
        fields: { sections: rows(25, { name: text(200), projectId: id, description: text(2000) }) },
      },
      'add-projects': {
        does: 'changes',
        fields: {
          projects: rows(10, {
            name: text(200),
            description: text(2000),
            parentId: id,
            viewStyle: one('list', 'board', 'calendar', 'table'),
            isFavorite: yes,
          }),
        },
      },
      // Todoist tells the others in a project of a comment, unless it's told not to.
      'add-comments': {
        does: 'changes',
        fields: { comments: rows(10, { content: text(2000), taskId: id, projectId: id, notifyUsers: list(10, 200) }) },
        weighs: ({ comments }) => comments.some((c) => c.notifyUsers?.length !== 1 || c.notifyUsers[0] !== 'none'),
      },
    },
  },
};

const plainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
/** Whether an object has only these fields, each with a value that fits. */
const holds = (v, of, hosts) =>
  plainObject(v) && Object.entries(v).every(([k, x]) => Object.hasOwn(of, k) && fits(x, of[k], hosts));
const within = (host, domain) => host === domain || host.endsWith(`.${domain}`);
/** Whether a value fits its field in the table. hosts: where a link may lead. */
export function fits(v, f, hosts) {
  if (f.is === 'number') return Number.isInteger(v) && v >= f.from && v <= f.to;
  if (f.is === 'one') return f.of.includes(v);
  if (f.is === 'yes') return typeof v === 'boolean';
  if (f.is === 'list')
    return (
      Array.isArray(v) &&
      v.length <= f.max &&
      v.every((x) => typeof x === 'string' && x.length <= f.long && (!f.like || f.like.test(x)))
    );
  if (f.is === 'rows')
    return Array.isArray(v) && v.length > 0 && v.length <= f.max && v.every((x) => holds(x, f.of, hosts));
  if (f.is === 'shape') return holds(v, f.of, hosts);
  if (f.is === 'values')
    return (
      plainObject(v) &&
      Object.entries(v).length <= 40 &&
      Object.entries(v).every(
        ([k, x]) =>
          k.length <= 200 &&
          (x === null ||
            Number.isFinite(x) ||
            (typeof x === 'string' && x.length <= 2000) ||
            (Array.isArray(x) && x.length <= 100 && x.every((y) => typeof y === 'string' && y.length <= 300))),
      )
    );
  if (typeof v !== 'string' || v.length > f.max) return false;
  if (f.is !== 'place') return true;
  // An id, or a link on that app's own site.
  if (/^[A-Za-z0-9-]{1,64}$/.test(v)) return true;
  if (/[\s\\]/.test(v)) return false;
  let u = null;
  try {
    u = new URL(v);
  } catch {}
  return (
    !!u && u.protocol === 'https:' && !u.port && !u.username && !u.password && hosts.some((h) => within(u.hostname, h))
  );
}
