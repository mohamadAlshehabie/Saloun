// خادم تجريبي صغير (بدون تبعيات) لتأكيد أن النشر والرابط يعملان.
// يُستبدل بـ NestJS في الشريحة S1؛ العقود (/health و/health/db) تبقى كما هي.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const INDEX = fileURLToPath(new URL('../public/index.html', import.meta.url));

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:",
};

function send(res, status, type, body, extra = {}) {
  res.writeHead(status, { 'content-type': type, ...SECURITY_HEADERS, ...extra });
  res.end(body);
}
const json = (res, status, obj) =>
  send(res, status, 'application/json; charset=utf-8', JSON.stringify(obj), { 'cache-control': 'no-store' });

// يفحص الاتصال بقاعدة البيانات. لا يُستدعى من /health حتى لا يُبقي Neon مستيقظة.
async function checkDb(databaseUrl) {
  const { default: pg } = await import('pg'); // استيراد كسول: /health لا يحتاجه
  const client = new pg.Client({ connectionString: databaseUrl, connectionTimeoutMillis: 15000 });
  await client.connect();
  try {
    const r = await client.query(
      `SELECT (SELECT count(*)::int FROM pg_extension WHERE extname IN ('btree_gist','citext','pgcrypto')) AS ext,
              to_regclass('public.bookings') IS NOT NULL AS has_bookings`,
    );
    return r.rows[0];
  } finally {
    await client.end();
  }
}

export function createApp({ databaseUrl = process.env.DATABASE_URL, version = process.env.RENDER_GIT_COMMIT ?? 'dev' } = {}) {
  return http.createServer(async (req, res) => {
    try {
      const { pathname } = new URL(req.url, 'http://localhost');
      if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'method_not_allowed' });

      if (pathname === '/health') return json(res, 200, { status: 'ok', version });

      if (pathname === '/health/db') {
        if (!databaseUrl) return json(res, 503, { status: 'down', reason: 'DATABASE_URL غير معيّن' });
        try {
          const info = await checkDb(databaseUrl);
          const ok = info.ext === 3 && info.has_bookings;
          return json(res, ok ? 200 : 503, { status: ok ? 'ok' : 'schema_missing', ...info });
        } catch {
          // لا نُظهر رسالة الخطأ الأصلية: قد تحوي اسم المضيف أو المستخدم.
          return json(res, 503, { status: 'down', reason: 'تعذّر الاتصال بقاعدة البيانات' });
        }
      }

      if (pathname === '/') {
        const html = await readFile(INDEX);
        return send(res, 200, 'text/html; charset=utf-8', html, { 'cache-control': 'public, max-age=300' });
      }
      return json(res, 404, { error: 'not_found' });
    } catch {
      return json(res, 500, { error: 'internal' });
    }
  });
}
