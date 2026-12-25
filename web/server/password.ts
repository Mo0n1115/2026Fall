/** PBKDF2-SHA256 with a random salt, stored as `pbkdf2$<iterations>$<salt>$<hash>`. */
const ITERATIONS = 600_000; // OWASP's figure for PBKDF2-SHA256
const encoder = new TextEncoder();
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derive(password: string, salt: BufferSource, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256));
}

export async function hashPassword(password: string, iterations = ITERATIONS): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${iterations}$${b64(salt)}$${b64(await derive(password, salt, iterations))}`;
}

export async function checkPassword(password: string, stored: string): Promise<boolean> {
  const [kind, iterations, salt, hash] = stored.split('$');
  if (kind !== 'pbkdf2' || !salt || !hash || !Number(iterations)) return false;
  const made = await derive(password, unb64(salt), Number(iterations));
  const want = unb64(hash);
  // Same time whatever the first differing byte is.
  return made.length === want.length && made.reduce((diff, byte, i) => diff | (byte ^ want[i]!), 0) === 0;
}
