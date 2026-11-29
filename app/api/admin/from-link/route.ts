import { sameOrigin, sessionFromRequest } from '../../../../lib/admin/auth';
import { json } from '../../../../lib/admin/http';
import { extractListing } from '../../../../lib/admin/extract';
import { fetchPage } from '../../../../lib/admin/fetchpage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/** Reads a web page and suggests the listing details. Nothing is saved; the owner reviews the form first. */
export async function POST(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return json({ ok: false, error: 'Request not allowed.' }, 403);
  const session = sessionFromRequest(request);
  if (!session || session.role !== 'owner') return json({ ok: false, error: 'Please sign in again.' }, 401);
  const body = (await request.json().catch(() => null)) as { url?: unknown } | null;
  const url = typeof body?.url === 'string' ? body.url.trim().slice(0, 800) : '';
  if (!url) return json({ ok: false, error: 'Paste a link first.' }, 400);
  const page = await fetchPage(url);
  if (!page.ok) return json({ ok: false, error: page.error }, 422);
  const result = extractListing(page.html, page.finalUrl);
  return json({ ok: true, ...result });
}
