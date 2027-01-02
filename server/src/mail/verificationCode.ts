import sanitizeHtml from 'sanitize-html';
import type { ParsedMail } from 'mailparser';

// A multipart message can have a generic plain-text part and the code only in HTML.
export function messageCode({ subject, text, html }: Pick<ParsedMail, 'subject' | 'text' | 'html'>) {
  const plain = verificationCode(subject, text);
  if (!html || plain) return plain;
  const visible = sanitizeHtml(html.slice(0, 128000), {
    allowedTags: [], nonTextTags: ['head', 'style', 'script', 'textarea', 'option', 'blockquote'],
  }).replace(/&nbsp;|&#160;/gi, ' ');
  return verificationCode(subject, visible);
}

const label = /\b(?:(?:verification|verify|security|authentication|auth|confirmation|log[ -]?in|sign[ -]?in|access|one[ -]?time|temporary|2fa|mfa|two[ -]factor|password reset)\s*(?:code|pin|passcode|pass code)|one[ -]?time password|otp|code de v[ée]rification|c[ó]digo de verifica(?:ci[ó]n|ção)|bestätigungscode|sicherheitscode|passcode)\b/i;
const endsWithLabel = new RegExp(label.source + '$', 'i');
const token = /\b(?:\d{3}[ -]\d{3}|\d{4}[ -]\d{4}|\d(?:\s\d){3,7}|[a-zA-Z0-9]{4,8})\b/g;

export function verificationCode(subject = '', text = ''): string | null {
  if (/^\s*(?:re|fw|fwd):/i.test(subject)) return null;
  const clean = (s: string) => s.replace(/[\u200b-\u200f\ufeff]/g, '').replace(/[\u2010-\u2015]/g, '-').replace(/\s+/g, ' ').trim();
  const title = clean(subject.slice(0, 512));
  const body = text.slice(0, 16000).split(/^(?:>|On .+ wrote:|--+\s*(?:Original|Forwarded) message|From: )/im, 1)[0]!;
  const titleHasLabel = label.test(title);
  const found = new Set<string>();
  function scan(line: string, standalone = false) {
    for (const match of line.matchAll(token)) {
      const code = match[0].replace(/[ -]/g, '');
      if (!/\d/.test(code)) continue;
      const before = line.slice(0, match.index);
      const after = line.slice(match.index + match[0].length);
      if (/[\d][ -]$|[/$#@=]$/.test(before) || /^[ -]\d|^[/@]|^\.\d/.test(after)) continue;
      const left = before.slice(-90);
      const right = after.slice(0, 90);
      const prefix = left.replace(/(?:\s+is|\s+below|\s+is as follows)?[\s:=-]*$/i, '');
      const suffix = right.replace(/^[\s,.:=-]*(?:is\s+)?(?:your\s+|the\s+)?/i, '');

      if (endsWithLabel.test(prefix) || suffix.search(label) === 0 ||
          (/^ is your [\w.-]{1,32} /i.test(right) && right.replace(/^ is your [\w.-]{1,32} /i, '').search(label) === 0) ||
          (/\byour code is $/i.test(left) && titleHasLabel) ||
          (standalone && !before && /^[.!]?$/.test(after)) ||
          (/\buse(?: the code)? $/i.test(left) && /^ to (?:verify|sign in|log in|authenticate)\b/i.test(right))) {
        found.add(code);
      }
    }
  }
  scan(title, label.test(body));
  scan(clean(body));
  if (titleHasLabel) {
    for (const line of body.split(/\r?\n/).slice(0, 30)) scan(clean(line), true);
  }
  return found.size === 1 ? [...found][0]! : null;
}
