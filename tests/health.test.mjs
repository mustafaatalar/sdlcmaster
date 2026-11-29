import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { waitHealthy } from '../lib/health.mjs';

function serve(status) {
  return new Promise((resolve) => {
    const s = http.createServer((_req, res) => {
      res.statusCode = status;
      res.end('x');
    });
    s.listen(0, '127.0.0.1', () => resolve(s));
  });
}

test('waitHealthy: 200 dönen sunucu sağlıklı', async () => {
  const s = await serve(200);
  try {
    const r = await waitHealthy(`http://127.0.0.1:${s.address().port}/`, { timeoutMs: 3000, intervalMs: 50 });
    assert.deepEqual(r, { ok: true, status: 200 });
  } finally {
    s.close();
  }
});

test('waitHealthy: 302 (yönlendirme) sağlıklı sayılır', async () => {
  const s = await serve(302);
  try {
    const r = await waitHealthy(`http://127.0.0.1:${s.address().port}/`, { timeoutMs: 3000, intervalMs: 50 });
    assert.deepEqual(r, { ok: true, status: 302 });
  } finally {
    s.close();
  }
});

test('waitHealthy: 500 dönen sunucu zaman aşımında ok:false, status 500', async () => {
  const s = await serve(500);
  try {
    const r = await waitHealthy(`http://127.0.0.1:${s.address().port}/`, { timeoutMs: 300, intervalMs: 50 });
    assert.deepEqual(r, { ok: false, status: 500 });
  } finally {
    s.close();
  }
});

test('waitHealthy: kapalı port ok:false, status null', async () => {
  const probe = net.createServer();
  await new Promise((r) => probe.listen(0, '127.0.0.1', r));
  const port = probe.address().port;
  await new Promise((r) => probe.close(r));
  const r = await waitHealthy(`http://127.0.0.1:${port}/`, { timeoutMs: 300, intervalMs: 50 });
  assert.deepEqual(r, { ok: false, status: null });
});
