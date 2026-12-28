// Who may use Fran's apps: Hetu's tools for inviting people, seeing who brought in whom, and cutting off a branch.
// Every home.test app is invitation only, and invitations are made here, by Fran through Claude, or at hetu.home.test.
// The tools call the shared sign-in's admin API on this server (AUTH_ADMIN_URL, with AUTH_ADMIN_TOKEN, the same as
// ADMIN_TOKEN in auth/.env), acting as Fran. Only someone on ALLOWED_EMAILS reaches Hetu's /mcp, so only Fran can.
import { patient } from './patient.js';

export const PEOPLE_TOOLS = [
  {
    name: 'people_list',
    description:
      "Who may use Fran's apps by invitation: each person, the app, who invited them, how deep in the tree, and whether they may invite others; what waits for Fran's yes; the people cut off; and recent invitations and cut-offs (automatic ones too). Also lists each app's sharing: off, owner (only Fran invites) or tree. This is sign-in access for apps on the shared home.test sign-in; an app that still runs its own sign-in keeps its own list (Invento's: invento_list_friends).",
    inputSchema: {
      type: 'object',
      properties: { app: { type: 'string', description: 'Only this app (erb, invento, garden...)' } },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'people_invite',
    description:
      "Ask to invite someone to one of Fran's apps by their Google address. Nobody is let in until Fran says yes on the desk or at hetu.home.test/account, after a check that it's really Fran: say that it waits there, and don't say they're invited. No tool can answer for Fran, and people_list shows what still waits. After Fran's yes they can sign in at hetu.home.test with that account and use that app only. This gives access to the app; to share an inventory's or box's contents with someone who can already sign in, use invento_share_inventory or invento_share_box. An app that still runs its own sign-in (its tools then include an invite tool, like invento_invite_friend) lets people in through that instead. Only for apps whose sharing is on; Hetu itself can never be shared. Where Hetu's email is on, they get an email after Fran's yes. Make sure of the address and app with Fran before calling.",
    inputSchema: {
      type: 'object',
      properties: {
        app: { type: 'string', description: 'The app, by its name in the sign-in (erb, invento, garden...)' },
        email: { type: 'string', description: 'Their Google account address' },
        may_invite: {
          type: 'boolean',
          description: "Whether they may invite others in turn (only where the app's sharing is tree)",
        },
      },
      required: ['app', 'email'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  {
    name: 'people_cut_off',
    description:
      "Cut someone off, as Fran: they can't sign in again until let back in, their sessions and Claude connections end, and everyone they brought in loses the app. With no app, from every app. Confirm with Fran before calling.",
    inputSchema: {
      type: 'object',
      properties: {
        email: { type: 'string' },
        app: { type: 'string', description: 'Leave out to cut them off from every app' },
      },
      required: ['email'],
    },
    annotations: { readOnlyHint: false, destructiveHint: true },
  },
  {
    name: 'people_let_back_in',
    description:
      "Ask to let a cut-off person sign in again. It waits for Fran's own yes on the desk or at hetu.home.test/account, as an invitation does. Their invitations stay ended: invite them again for what they should have.",
    inputSchema: { type: 'object', properties: { email: { type: 'string' } }, required: ['email'] },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
];

export class PeopleError extends Error {}

export function makePeople({ url, token, fetchImpl = fetch }) {
  const base = String(url || '').replace(/\/$/, ''),
    reach = patient(fetchImpl);
  async function ask(path, body) {
    const r = await reach(base + path, {
      method: body ? 'POST' : 'GET',
      timeout: 10000,
      headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    }).catch(() => null);
    if (!r) throw new PeopleError('The home.test sign-in isn’t answering.');
    const out = await r.json().catch(() => ({}));
    if (r.status === 401)
      throw new PeopleError('The sign-in refused Hetu: AUTH_ADMIN_TOKEN here and ADMIN_TOKEN in auth/.env must match.');
    if (!r.ok) throw new PeopleError(out.message || out.error || `The sign-in answered ${r.status}.`);
    return out;
  }
  /** from: the call this is part of, for the trail and for the desk, which says which AI asked. */
  async function call(name, a = {}, from = null) {
    switch (name) {
      case 'people_list':
        return ask('/admin/people' + (a.app ? `?app=${encodeURIComponent(a.app)}` : ''));
      case 'people_invite':
        return ask('/admin/invite', { app: a.app, email: a.email, can_invite: a.may_invite ? '1' : '', from });
      case 'people_cut_off':
        return ask('/admin/cutoff', { email: a.email, app: a.app || '' });
      case 'people_let_back_in':
        return ask('/admin/unblock', { email: a.email, from });
      default:
        return null;
    }
  }
  return { tools: PEOPLE_TOOLS, call, has: (name) => PEOPLE_TOOLS.some((t) => t.name === name) };
}
