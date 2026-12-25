import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign } from 'node:crypto';

/** One encrypted push message (RFC 8291, aes128gcm), signed for its push service (VAPID, RFC 8292). */
export interface Address {
  endpoint: string;
  p256dh: string;
  auth: string;
}
export interface PushKeys {
  /** Base64url, as browsers want it (uncompressed point) and as a JWK has it. */
  publicKey: string;
  privateKey: string;
}

const hkdf = (salt: Buffer | string, key: Buffer, info: Buffer | string, length: number) => Buffer.from(hkdfSync('sha256', key, salt, info, length));

/** P-256 group order minus one. */
const N1 = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632550n;
const cache = new Map<string, PushKeys>();
/** The site's key pair, derived one way from the server's secret, so there is no second one to keep. */
export function pushKeys(secret: string): PushKeys {
  let pair = cache.get(secret);
  if (!pair) {
    const bytes = hkdf('', Buffer.from(secret), 'teum web push vapid v1', 48).toString('hex');
    const scalar = Buffer.from(((BigInt(`0x${bytes}`) % N1) + 1n).toString(16).padStart(64, '0'), 'hex');
    const ecdh = createECDH('prime256v1');
    ecdh.setPrivateKey(scalar);
    pair = { publicKey: ecdh.getPublicKey('base64url'), privateKey: scalar.toString('base64url') };
    cache.set(secret, pair);
  }
  return pair;
}

function encrypt(text: string, to: Address): Buffer {
  const phone = Buffer.from(to.p256dh, 'base64url');
  const salt = randomBytes(16);
  const once = createECDH('prime256v1');
  const mine = once.generateKeys();
  const shared = hkdf(Buffer.from(to.auth, 'base64url'), once.computeSecret(phone), Buffer.concat([Buffer.from('WebPush: info\0'), phone, mine]), 32);
  const cipher = createCipheriv('aes-128-gcm', hkdf(salt, shared, 'Content-Encoding: aes128gcm\0', 16), hkdf(salt, shared, 'Content-Encoding: nonce\0', 12));
  const recordSize = Buffer.alloc(4);
  recordSize.writeUInt32BE(4096);
  // 2 marks the last record.
  return Buffer.concat([salt, recordSize, Buffer.from([mine.length]), mine, cipher.update(text), cipher.update(Buffer.from([2])), cipher.final(), cipher.getAuthTag()]);
}

function authorization(endpoint: string, keys: PushKeys, contact: string, now: number): string {
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const claim = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: contact })}`;
  const point = Buffer.from(keys.publicKey, 'base64url');
  const key = createPrivateKey({ key: { kty: 'EC', crv: 'P-256', d: keys.privateKey, x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') }, format: 'jwk' });
  return `vapid t=${claim}.${sign('sha256', Buffer.from(claim), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}, k=${keys.publicKey}`;
}

/** `ttl`: seconds the service may hold it for a phone that is offline. */
export function pushRequest(to: Address, text: string, keys: PushKeys, contact: string, ttl: number, now = Date.now()): RequestInit {
  return {
    method: 'POST',
    headers: { Authorization: authorization(to.endpoint, keys, contact, now), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: String(ttl), Urgency: 'high' },
    body: encrypt(text, to) as unknown as BodyInit,
    redirect: 'error',
  };
}
