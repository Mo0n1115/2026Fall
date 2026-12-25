/** Sending through Resend. Only confirmation and password-reset links are sent. */
export interface MailEnv {
  RESEND_API_KEY?: string;
  MAIL_FROM?: string;
}

/** Links are built on this address, never on the request's host. */
export const SITE = 'https://teum.m0on1115.com';
const FROM = '틈 <no-reply@mail.m0on1115.com>';

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** The plain text with the icon above it and the link as a button. */
export function mailHtml(text: string, link: string, button: string): string {
  const body = text
    .split('\n\n')
    .map((part) =>
      part === link
        ? `<p style="margin:24px 0"><a href="${escape(link)}" style="display:inline-block;padding:14px 24px;border-radius:14px;background:#0071e3;color:#ffffff;font-weight:700;text-decoration:none">${escape(button)}</a></p>`
        : `<p>${escape(part).replace(/\n/g, '<br>')}</p>`,
    )
    .join('');
  return `<div lang="ko" style="max-width:480px;margin:0 auto;padding:32px 24px;font-family:-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;font-size:15px;line-height:1.6;color:#1d1d1f"><img src="${SITE}/icon-192.png" width="56" height="56" alt="틈" style="display:block;border-radius:13px;margin-bottom:20px">${body}<p style="margin-top:32px;font-size:12px;color:#636368">버튼이 열리지 않으면 아래 주소를 브라우저에 붙여 넣어 주세요.<br>${escape(link)}</p></div>`;
}

export async function sendMail(env: MailEnv, to: string, subject: string, text: string, html: string, f: typeof fetch): Promise<boolean> {
  const res = await f('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY?.trim()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.MAIL_FROM?.trim() || FROM, to: [to], subject, text, html }),
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  // The status only, never the address.
  if (!res?.ok) console.warn(`mail not sent: ${res?.status ?? 'no answer'}`);
  return !!res?.ok;
}

/** An address that is safe to put into a database filter and a mail header; lowercased. */
export function cleanEmail(value: unknown): string | null {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return email.length <= 254 && /^[a-z0-9._%+-]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(email) ? email : null;
}
