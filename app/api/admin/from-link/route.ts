import { sameOrigin, sessionFromRequest } from '../../../../lib/admin/auth';
import { json } from '../../../../lib/admin/http';
import { extractListing, type Extracted } from '../../../../lib/admin/extract';
import { discover } from '../../../../lib/admin/discover';
import { fetchPage } from '../../../../lib/admin/fetchpage';
import { research, researchAvailable } from '../../../../lib/admin/research';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const KEYS: [keyof Extracted, string][] = [
  ['title', 'Title'], ['provider', 'Provider'], ['summary', 'Summary'], ['description', 'Description'], ['deadline', 'Deadline'],
  ['location', 'Location'], ['level', 'Level'], ['funding', 'Funding'], ['eligibility', 'Eligibility'], ['benefits', 'Benefits'],
  ['how_to_apply', 'How to apply'], ['image_url', 'Image'],
];

/**
 * Suggests listing details for a pasted link. It reads the page, then (when a research key is set) searches the web
 * for the provider's official details. Nothing is saved; the owner reviews the form first.
 */
export async function POST(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return json({ ok: false, error: 'Request not allowed.' }, 403);
  const session = sessionFromRequest(request);
  if (!session || session.role !== 'owner') return json({ ok: false, error: 'Please sign in again.' }, 401);
  const body = (await request.json().catch(() => null)) as { url?: unknown } | null;
  const url = typeof body?.url === 'string' ? body.url.trim().slice(0, 800) : '';
  if (!url) return json({ ok: false, error: 'Paste a link first.' }, 400);

  const page = await fetchPage(url);
  const base = page.ok ? extractListing(page.html, page.finalUrl) : null;
  const canResearch = researchAvailable();

  if (!base && !canResearch) return json({ ok: false, error: page.ok ? 'Nothing could be read.' : page.error }, 422);

  let values: Extracted = base?.values ?? ({ category: 'scholarships', title: '', link: url, provider: '', summary: '', description: '', location: '', level: '', funding: '', deadline: '', eligibility: '', benefits: '', how_to_apply: '', image_url: '' } as Extracted);
  let sources: { title: string; url: string }[] = [];
  let notes = '';
  let researched = false;
  let researchError = '';

  if (canResearch) {
    try {
      const r = await research(url, values);
      // Researched facts win where they exist; the page's own text fills the rest.
      values = { ...values, ...Object.fromEntries(Object.entries(r.values).filter(([, v]) => typeof v === 'string' && v !== '')) } as Extracted;
      sources = r.sources;
      notes = r.notes;
      researched = true;
    } catch (e) {
      researchError = e instanceof Error ? e.message : 'The web research did not finish.';
    }
  }
  if (!researched && page.ok && base) {
    // Free route: follow the official links on the page (or a plain search) and read the provider's own page.
    try {
      const d = await discover(page.finalUrl, page.html, values);
      if (d.used) {
        values = { ...values, ...Object.fromEntries(Object.entries(d.values).filter(([, v]) => typeof v === 'string' && v !== '')) } as Extracted;
        sources = d.sources;
        notes = d.notes;
        researched = true;
      }
    } catch {
      /* the page alone is still a good start */
    }
  }
  if (!values.link) values.link = url;

  const found = KEYS.filter(([k]) => values[k]).map(([, l]) => l);
  const missing = KEYS.filter(([k]) => !values[k]).map(([, l]) => l);
  return json({
    ok: true,
    values,
    found,
    missing,
    thin: base?.thin ?? true,
    researched,
    researchAvailable: canResearch,
    researchError,
    sources,
    notes,
    pageError: page.ok ? '' : page.error,
    pastedUrl: url,
  });
}
