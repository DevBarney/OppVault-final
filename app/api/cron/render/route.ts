import { timingSafeEqual } from 'node:crypto';
import { call, dbConfigured, headers } from '../../../../lib/admin/db';
import { assertPublic } from '../../../../lib/admin/linkcheck';

// The page reader (a GitHub Actions job, see .github/workflows/render-official.yml) asks for a short list of apply pages
// to read (GET), opens each in a real browser, and sends back the text it found (POST). Only the CRON_SECRET opens this door.

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const reply = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

function authorised(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const given = Buffer.from(request.headers.get('authorization') ?? '');
  const want = Buffer.from(`Bearer ${secret}`);
  return given.length === want.length && timingSafeEqual(given, want);
}

// Apply links that only open a form (Google Forms, Microsoft Forms, Typeform and similar) say little about the opportunity itself.
// For these the description is written from the listing's article instead, so the reader never opens them.
const FORM_HOST = /(^|\.)(docs\.google\.com|forms\.gle|forms\.office\.com|forms\.cloud\.microsoft|jotform\.com|typeform\.com|tally\.so|airtable\.com|smartsheet\.com|surveymonkey\.com|forms\.zohopublic\.com|formstack\.com|cognitoforms\.com)$/i;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request: Request): Promise<Response> {
  if (!authorised(request)) return reply({ ok: false, error: 'Not allowed.' }, 401);
  if (!dbConfigured()) return reply({ ok: false, error: 'The database is not connected.' }, 503);
  const r = await call('opp_candidates?select=id,apply_url&status=eq.new&verify_status=in.(live,needs_check)&apply_url=not.is.null&official_read_at=is.null&order=first_seen_at.asc&limit=40', { headers: headers() });
  const rows = r.ok && Array.isArray(r.body) ? (r.body as { id: string; apply_url: string }[]) : [];
  const items: { id: string; url: string }[] = [];
  for (const row of rows) {
    try {
      const u = new URL(row.apply_url);
      if (u.protocol !== 'https:') continue;
      if (FORM_HOST.test(u.hostname)) {
        await call(`opp_candidates?id=eq.${row.id}`, {
          method: 'PATCH',
          headers: headers({ prefer: 'return=minimal' }),
          body: JSON.stringify({ official_status: 'blocked', official_read_at: new Date().toISOString() }),
        });
        continue;
      }
      await assertPublic(u); // never point the reader at a private address
      items.push({ id: row.id, url: u.toString() });
    } catch {
      /* skipped */
    }
    if (items.length >= 25) break;
  }
  return reply({ ok: true, items });
}

export async function POST(request: Request): Promise<Response> {
  if (!authorised(request)) return reply({ ok: false, error: 'Not allowed.' }, 401);
  if (!dbConfigured()) return reply({ ok: false, error: 'The database is not connected.' }, 503);
  let body: { id?: unknown; status?: unknown; method?: unknown; text?: unknown };
  try {
    body = await request.json();
  } catch {
    return reply({ ok: false, error: 'Bad request.' }, 400);
  }
  const id = typeof body.id === 'string' ? body.id : '';
  const status = body.status;
  const method = body.method;
  if (!UUID.test(id) || !['ok', 'thin', 'blocked', 'failed'].includes(String(status))) return reply({ ok: false, error: 'Bad request.' }, 400);
  const text = typeof body.text === 'string' ? body.text.slice(0, 30000) : null;
  const r = await call(`opp_candidates?id=eq.${id}`, {
    method: 'PATCH',
    headers: headers({ prefer: 'return=minimal' }),
    body: JSON.stringify({ official_text: text, official_status: status, official_method: method === 'ocr' ? 'ocr' : method === 'page' ? 'page' : null, official_read_at: new Date().toISOString() }),
  });
  return reply({ ok: r.ok }, r.ok ? 200 : 502);
}
