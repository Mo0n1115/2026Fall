declare module 'http_ece' {
  const ece: { decrypt(body: Buffer, how: { version: string; privateKey: import('node:crypto').ECDH; authSecret: string }): Buffer };
  export default ece;
}
