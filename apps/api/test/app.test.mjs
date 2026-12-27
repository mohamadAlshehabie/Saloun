import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.mjs';

let server, base;
before(async () => {
  server = createApp({ databaseUrl: undefined, version: 'test' });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise((r) => server.close(r)));

test('/health يعيد ok دون لمس قاعدة البيانات', async () => {
  const res = await fetch(`${base}/health`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { status: 'ok', version: 'test' });
  assert.equal(res.headers.get('cache-control'), 'no-store');
});

test('/health/db يعيد 503 عند غياب DATABASE_URL', async () => {
  const res = await fetch(`${base}/health/db`);
  assert.equal(res.status, 503);
  assert.equal((await res.json()).status, 'down');
});

test('/health/db يعيد 503 دون تسريب تفاصيل الاتصال عند فشله', async () => {
  const s = createApp({ databaseUrl: 'postgres://secret_user:secret_pw@127.0.0.1:1/x' });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const res = await fetch(`http://127.0.0.1:${s.address().port}/health/db`);
  const text = await res.text();
  await new Promise((r) => s.close(r));
  assert.equal(res.status, 503);
  assert.ok(!text.includes('secret'));
});

test('الصفحة الرئيسية عربية RTL مع ترويسات أمان', async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  const html = await res.text();
  assert.match(html, /lang="ar" dir="rtl"/);
});

test('مسار مجهول 404 والطرق غير GET مرفوضة', async () => {
  assert.equal((await fetch(`${base}/..%2f..%2fetc/passwd`)).status, 404);
  assert.equal((await fetch(`${base}/nope`)).status, 404);
  assert.equal((await fetch(`${base}/health`, { method: 'POST' })).status, 405);
});
