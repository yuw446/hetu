// Words of a card on their way to an AI: nothing in them can close the tag they're in, and keys and passwords are taken out.
/** A text that can't close the tag it's in, or turn the lines round it with characters that don't show. */
export const shown = (s) =>
    String(s ?? '').replace(
      /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g,
      '',
    ),
  safe = (s) => shown(s).replace(/<(?=\/?(?:board|website|card|part|around|earlier|question|system)\b)/gi, '&lt;');
export const line = (s, most = 120) => safe(s).replace(/\s+/g, ' ').trim().slice(0, most);
/** Keys and passwords that are part of an address, or look like a key by themselves. */
export const withoutKeys = (s) =>
  String(s ?? '')
    .replace(
      /([?&#](?:[\w-]*(?:key|token|secret|sig|signature|auth|password|pass|code))=)[^&\s"'`<>)]+/gi,
      '$1[hidden]',
    )
    .replace(/(\/\/)[^/\s:@]+:[^/\s@]+@/g, '$1[hidden]@')
    .replace(/\b(?:sk|pk|rk|ghp|gho|ghs|github_pat|xox[abp]|AIza|glpat)[-_]?[A-Za-z0-9_-]{16,}/g, '[hidden]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]{16,}=*/gi, 'Bearer [hidden]')
    .replace(
      /https?:\/\/(?:hooks\.|discord(?:app)?\.com\/api\/webhooks|[\w.-]*webhook)[^\s"'`<>)]*/gi,
      '[an address, hidden]',
    )
    .replace(/(\/hook\/)[^\s"'`<>)/?#&]+/gi, '$1[hidden]'); // Hetu's own: whoever has it can set off its chain
