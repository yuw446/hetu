// What an agent gets to read of a mailbox (Gmail, app-checked.js). The app's answer is taken apart here, in the process that holds the sign-ins, before
// anything of it goes on, and before it's cut to length.
//
// - Only the fields named here go on. An answer that can't be read as mail doesn't go on at all.
// - A mail that lets someone in somewhere is held back: a sign-in code, a link for a new password, a warning about an account. Whoever reads those can
//   take over accounts, and a stranger's words could tell an agent to look for one. The agent hears that there is one, from whom and when, and no more.
// - Some words are enough on their own (SECRET). A list of them misses some, so new mail is judged by its shape too: for a day, one that speaks of signing
//   in, or that has a link and speaks of confirming or resetting something, and for an hour, one with a number that could be a code, in any language.
// - A mail too long to look through (TEXT) is held back too.
// - It can still miss one, and the window says so where Fran connects the mailbox.
import { AppTrouble } from './app-net.js';

const HOUR = 3600_000,
  DAY = 24 * HOUR;
const LONG = 'Hetu holds this one back, since it’s too long to check for sign-in codes. Fran can read it in Gmail.';
const HELD =
  'Hetu holds this one back, since it looks like a sign-in code, a password or a warning about an account. Fran can read it in Gmail.';

const SECRET = [
  /\b(verification|verify|security|sign[- ]?(in|on|up)|log[- ]?(in|on)|access|one[- ]?time|single[- ]use|authenticat\w+|authoriz\w+|activation|recovery|backup|reset|2fa|mfa|two[- ](factor|step)|device|pairing) ?(codes?|pin|passcodes?|passwords?|links?|keys?|phrase|token)\b/,
  /\b(otp|passcode|2fa|magic link|seed phrase|private key|secret key|api key|access token|app password)\b/,
  /\b(your|this|following|the) (\w+ ){0,3}codes?( is:? [a-z0-9 -]{0,12}\d| below\b| to (sign|log|verify|confirm|continue|finish|complete)|:)/,
  /\b(enter|use|type|copy) (this|the|your) (\w+ ){0,3}code\b/,
  /\bcode: ?[a-z]{0,3}-?\d{3}/,
  /\b\d{4,8} is your\b/,
  /\bpasswords?\b/,
  /\b(verify|confirm|validate|activate|recover|unlock|restore) (\w+ ){0,2}(e-?mail|account|identity|address|device|sign[- ]?in|log[- ]?in)\b/,
  /\b(security|sign[- ]?in|log[- ]?in|account) (alert|warning|notification|attempt|request|recovery|activity)\b/,
  /\b(new|unusual|suspicious|unrecogni[sz]ed|unknown) (\w+ ){0,2}(sign[- ]?in|log[- ]?in|device|access|activity)\b/,
  /\b(click|tap|press|use|follow) (\w+ ){0,5}to (sign|log) ?in\b/,
  /验证码|驗證碼|校验码|校驗碼|确认码|確認碼|动态码|動態碼|登录码|登入碼|激活码|密码|密碼|口令|安全(提醒|警报|警報|提示|通知)|异常登录|異常登入|新设备登录|账号恢复/,
  /認証コード|確認コード|セキュリティコード|ログインコード|ワンタイム|パスワード|不正なログイン|인증 ?번호|인증 ?코드|보안 ?코드|비밀번호|일회용/,
  /passwort|kennwort|(bestätigungs|sicherheits|anmelde|zugangs|einmal)-?(code|pin)|mot de passe|code (de|à) (vérification|sécurité|confirmation|connexion|usage)/,
  /contraseña|contrasena|(código|codigo|codice) (de |di )?(verificaci|verificaç|seguridad|segurança|acces|acceso|acesso|confirma|sicurezza|verifica)|\bsenha\b|wachtwoord|verificatiecode|код (подтверждения|доступа|безопасности)|парол/,
];
/** Speaks of signing in or up: held for a day, with or without a link. */
const DOOR = [
  /\b(sign|log|logg)(ed|ing)?[- ]?(in|on|up|into)\b|\blog-?ins?\b|\bsign-?(in|up)s?\b|\bmagic\b|\bpasskey\b|\bauthenticat\w+/,
  /\b(it['’]?s|that|this is|if it was) (really )?you\b.{0,40}\b(button|link|click|tap|press)|\bconfirm (that )?it['’]?s you\b/,
  /anmeld|einlogg|registrier|connexion|connecter|connectez|inscri|iniciar sesi|inicia sesi|inicio de sesi|acceder a|entrar na|fazer login|accedi|inloggen|aanmeld|войти|вход/,
  /登录|登錄|登入|登陆|注册|註冊|ログイン|サインイン|新規登録|로그인|가입/,
];
/** Speaks of confirming or resetting something: held for a day when there's a link. */
const STEP =
  /\b(confirm|verif|validat|activat|reset|recover|unlock|restor|authori[sz]|approv|expire|one[- ]time|temporary)\w*|best[äa]tig|aktivier|zur[üu]cksetz|v[ée]rifi|activer|activez|r[ée]initialis|restablec|recuper|activa|redefin|reimpost|bevestig|подтвер|сброс|восстанов|确认|確認|验证|驗證|激活|啟用|重置|重設|恢复|認証|再設定|리셋|재설정|확인|인증/;
const LINK = /https?:|\bwww\.|[^\s./]\.[^\s./]{1,63}\/\S|\]\(/;
// A stranger writes these texts, so nothing here may take long on one made for it: a mail over TEXT is held without a look, a long row of accents is cut
// before normalize (which sorts them, slowly), and no pattern may look at the same stretch again from each place in it (app-gmail.test.js times them).
const TEXT = 200_000;
const plain = (s) =>
  s
    .replace(/([\p{M}\uff9e\uff9f]{8})[\p{M}\uff9e\uff9f]+/gu, '$1')
    .normalize('NFKC')
    .replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
/** A number that could be a code: four to eight figures standing alone, not a year. */
const NUMBER = /(?<![\d.,:/#$€£¥-])(?!(?:19|20)\d\d(?!\d))(\d{4,8}|\d{3}[ -]\d{3})(?![\d.,:/%-]?\d)/;

const allOf = (m) =>
  [
    m.subject,
    m.snippet,
    m.plaintextBody,
    ...(Array.isArray(m.attachments) ? m.attachments.map((a) => a?.filename) : []),
  ]
    .filter((x) => typeof x === 'string')
    .join(' \n ');

/** Whether a mail lets someone in somewhere, or is too long to tell. */
export function isSecret(m, now = Date.now()) {
  const all = allOf(m);
  if (all.length > TEXT) return true;
  const text = plain(all);
  if (text.length > TEXT) return true;
  if (SECRET.some((r) => r.test(text))) return true;
  const at = /^\d{12,14}$/.test(m.date) ? Number(m.date) : Date.parse(m.date),
    within = (ms) => !(at < now - ms); // without a date it counts as new
  if (within(DAY) && (DOOR.some((r) => r.test(text)) || (LINK.test(text) && STEP.test(text)))) return true;
  return within(HOUR) && NUMBER.test(text);
}

const word = (v, max) => (typeof v === 'string' ? v.slice(0, max) : undefined),
  words = (v, max) => (Array.isArray(v) && v.length ? v.slice(0, 100).map((x) => word(x, max) ?? '') : undefined),
  whole = (v) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : undefined),
  object = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const listOf = (v, one) => {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || !v.every(object)) throw new AppTrouble('What came back can’t be read as mail.');
  return v.map(one);
};

function mail(m, now) {
  const ids = {
    id: word(m.id, 200),
    threadId: word(m.threadId, 200),
    date: word(m.date, 60),
    sender: word(m.sender, 320),
  };
  if (isSecret(m, now)) return { ...ids, held: allOf(m).length > TEXT ? LONG : HELD };
  return {
    ...ids,
    toRecipients: words(m.toRecipients, 320),
    ccRecipients: words(m.ccRecipients, 320),
    bccRecipients: words(m.bccRecipients, 320),
    subject: word(m.subject, 1000),
    snippet: m.plaintextBody ? undefined : word(m.snippet, 1000),
    plaintextBody: word(m.plaintextBody, 200_000),
    labelIds: words(m.labelIds, 200),
    attachments: Array.isArray(m.attachments)
      ? listOf(m.attachments, (a) => ({ filename: word(a.filename, 300), mimeType: word(a.mimeType, 100) }))
      : undefined,
    viewUrl: word(m.viewUrl, 500),
  };
}
const thread = (t, now) => ({
  id: word(t.id, 200),
  messageCount: whole(t.messageCount),
  messages: listOf(t.messages, (m) => mail(m, now)),
  viewUrl: word(t.viewUrl, 500),
});
/** How many the app itself left out, and why. */
const left = (o) =>
  object(o)
    ? listOf(o.omittedReasonCounts, (x) => ({ reason: word(x.reason, 60), count: whole(x.omittedCount) }))
    : undefined;
const page = (r) => ({ nextPageToken: word(r.nextPageToken, 2000), left_out_by_gmail: left(r.omittedContent) });

/** For the table: what goes on of each kind of answer. */
export const threads = (r, now) => ({ threads: listOf(r.threads, (t) => thread(t, now)), ...page(r) }),
  oneThread = thread,
  oneMail = mail,
  drafts = (r, now) => ({ drafts: listOf(r.drafts, (m) => mail(m, now)), ...page(r) }),
  labels = (r) => ({
    labels: listOf(r.labels, (l) => ({
      labelId: word(l.labelId, 200),
      name: word(l.name, 300),
      messagesTotal: whole(l.messagesTotal),
      messagesUnread: whole(l.messagesUnread),
    })),
  });

/** An app's answer, as text, with only what goes on. result: what the tool answered (app-mcp.js). read: one of those above. */
export function sifted(result, read, now = Date.now()) {
  const texts = (Array.isArray(result.content) ? result.content : []).filter((p) => p?.type === 'text');
  let r = object(result.structuredContent) ? result.structuredContent : null;
  if (!r)
    try {
      r = JSON.parse(texts.length === 1 ? texts[0].text : '');
    } catch {}
  if (!object(r)) throw new AppTrouble('What came back can’t be read as mail.');
  return JSON.stringify(read(r, now), null, 1);
}
