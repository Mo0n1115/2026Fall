// Run with: node --test proxy/worker.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from './worker.js';

const env = { ODSAY_API_KEY: 'SECRET/KEY+1' };
const site = 'https://mo0n1115.github.io';
const req = (path, origin = site) => new Request(`https://proxy.example${path}`, { headers: origin ? { Origin: origin } : {} });

test('rejects other origins and bad coordinates', async () => {
  assert.equal((await worker.fetch(req('/route?sx=127&sy=37.5&ex=127.1&ey=37.51', 'https://evil.example'), env)).status, 403);
  assert.equal((await worker.fetch(req('/route?sx=0&sy=0&ex=127.1&ey=37.51'), env)).status, 400);
});

test('calls ODsay with the encoded key and referer, hides the key, caches', async () => {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ result: { path: [], echo: 'SECRET/KEY+1' } }), { status: 200 });
  };
  const r1 = await worker.fetch(req('/route?sx=126.97071&sy=37.55471&ex=127.1001&ey=37.5133'), env);
  assert.equal(r1.status, 200);
  assert.equal(r1.headers.get('access-control-allow-origin'), site);
  const body = await r1.text();
  assert.ok(!body.includes('SECRET'));
  assert.match(calls[0].url, /apiKey=SECRET%2FKEY%2B1/);
  assert.match(calls[0].url, /SX=126.9707&SY=37.5547/);
  assert.equal(calls[0].init.headers.Referer, 'https://mo0n1115.github.io/');
  const r2 = await worker.fetch(req('/route?sx=126.97072&sy=37.55472&ex=127.1001&ey=37.5133'), env);
  assert.equal((await r2.json()).cached, true);
  assert.equal(calls.length, 1);
});

test('passes ODsay errors through without caching', async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({ error: { code: '-98', msg: '출, 도착지가 700m이내입니다.' } }));
  const r = await worker.fetch(req('/route?sx=126.9&sy=37.5&ex=126.901&ey=37.501'), env);
  assert.equal((await r.json()).error.code, '-98');
});

test('health reports whether the key is set, without revealing it', async () => {
  const r = await worker.fetch(req('/health'), env);
  assert.deepEqual(await r.json(), { ok: true, hasKey: true });
});
