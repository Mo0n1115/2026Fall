/** Sending through Resend. Only confirmation and password-reset links are sent. */
export interface MailEnv {
  RESEND_API_KEY?: string;
  MAIL_FROM?: string;
}

/** Links are built on this address, never on the request's host. */
export const SITE = 'https://teum.m0on1115.com';
const FROM = '틈 <no-reply@mail.m0on1115.com>';

export async function sendMail(env: MailEnv, to: string, subject: string, text: string, f: typeof fetch): Promise<boolean> {
  const res = await f('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY?.trim()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.MAIL_FROM?.trim() || FROM, to: [to], subject, text }),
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
