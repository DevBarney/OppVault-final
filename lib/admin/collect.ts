// Nightly: look for new internships at the public listing sites named in the sources file, keep them aside in a hidden
// table, and CHECK that each one is still open before it can ever be published:
//   1. the site itself still marks it as active,
//   2. any deadline found in the text is at least a few days away,
//   3. there is an official apply link, and that link opens.
// Anything that cannot be confirmed is marked "needs a person to check", never "live". The wording kept here is only raw
// material: it is rewritten in our own words before anything reaches the site.

import { parseDeadline } from '../deadlineParse';
import { call, dbConfigured, headers } from './db';
import { compare, type Facts } from '../dedupe';
import { checkUrl } from './linkcheck';

const UA = 'OVBot/1.0 (+https://www.oppvault.app; hello@oppvault.app)';
const MIN_DAYS_LEFT = 5;
const FRESH_DAYS_NO_DEADLINE = 30;

type Candidate = {
  source: 'rmcv' | 'od' | 'sp';
  source_id: string;
  category: 'internships' | 'scholarships' | 'fellowships' | 'grants';
  title: string;
  org: string | null;
  location: string | null;
  deadline: string | null;
  apply_url: string | null;
  raw_text: string;
  posted_at: string | null;
  source_active: boolean | null;
};

export type CollectReport = { ok: boolean; found: number; added: number; verified: { live: number; needs_check: number; dead: number; expired: number }; error?: string };

const decode = (t: string): string =>
  t.replace(/&nbsp;/g, ' ').replace(/&amp;|&#038;/g, '&').replace(/&#8211;|&#8212;|&ndash;|&mdash;/g, '-').replace(/&#8217;|&#8216;|&rsquo;|&lsquo;/g, "'").replace(/&#8220;|&#8221;|&quot;|&ldquo;|&rdquo;/g, '"').replace(/&#\d+;/g, ' ').replace(/&[a-z]+;/g, ' ');

const plain = (html: string): string => decode(html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<\/(p|div|li|h\d|br)>|<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ')).replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();

const publicHttps = (u: unknown): string | null => {
  if (typeof u !== 'string') return null;
  try {
    const x = new URL(u.trim());
    return x.protocol === 'https:' ? x.toString() : null;
  } catch {
    return null;
  }
};

/** ReviceMyCv: structured list, newest first. The official link is `redirect_url` (never their own page). */
async function fromRmcv(): Promise<Candidate[]> {
  const out: Candidate[] = [];
  for (let page = 1; page <= 2; page++) {
    const res = await fetch(`https://jobs.revicemycv.com/api/get-jobs.php?category=Internship&page=${page}`, { headers: { 'user-agent': UA, accept: 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(5000) });
    if (!res.ok) break;
    const body = (await res.json()) as { data?: Record<string, unknown>[] };
    const rows = Array.isArray(body.data) ? body.data : [];
    if (rows.length === 0) break;
    for (const r of rows) {
      const id = typeof r.id === 'string' ? r.id : '';
      const title = typeof r.title === 'string' ? decode(r.title) : '';
      if (!id || !title) continue;
      const text = plain(typeof r.description === 'string' ? r.description : '');
      const link = publicHttps(r.redirect_url);
      out.push({
        source: 'rmcv', source_id: id, category: 'internships', title: title.slice(0, 300),
        org: typeof r.company === 'string' ? decode(r.company).slice(0, 200) : null,
        location: typeof r.location === 'string' ? decode(r.location).slice(0, 200) : null,
        deadline: parseDeadline(text),
        apply_url: link && !/revicemycv\.com/i.test(link) ? link : null,
        raw_text: text.slice(0, 8000),
        posted_at: typeof r.created_at === 'string' ? new Date(r.created_at.replace(' ', 'T') + 'Z').toISOString() : null,
        source_active: typeof r.is_active === 'boolean' ? r.is_active : null,
      });
    }
    await new Promise((r) => setTimeout(r, 1100)); // the site asks for a one second pause
  }
  return out;
}

/** Opportunity Desk: category 161 (internships). The deadline and the "apply" link are in the article. */
const OD_CATEGORIES: { id: number; category: Candidate['category'] }[] = [
  { id: 161, category: 'internships' },
  { id: 6, category: 'scholarships' },
  { id: 24, category: 'fellowships' },
  { id: 30, category: 'grants' },
];

async function fromOd(): Promise<Candidate[]> {
  const all = await Promise.all(OD_CATEGORIES.map((c) => fromOdCategory(c.id, c.category).catch(() => [])));
  return all.flat();
}

async function fromOdCategory(catId: number, category: Candidate['category']): Promise<Candidate[]> {
  return fromWp('https://opportunitydesk.org', `categories=${catId}`, 'od', category);
}

/** Scholar Positions: every post is a scholarship. */
function fromSp(): Promise<Candidate[]> {
  return fromWp('https://scholarpositions.com', '', 'sp', 'scholarships').catch(() => []);
}

async function fromWp(base: string, filter: string, source: 'od' | 'sp', category: Candidate['category']): Promise<Candidate[]> {
  const res = await fetch(`${base}/wp-json/wp/v2/posts?${filter}&per_page=20&_fields=id,date_gmt,modified_gmt,title,content`, { headers: { 'user-agent': UA, accept: 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(5000) });
  if (!res.ok) return [];
  const posts = (await res.json()) as { id: number; date_gmt?: string; modified_gmt?: string; title?: { rendered?: string }; content?: { rendered?: string } }[];
  const out: Candidate[] = [];
  for (const p of posts) {
    const html = p.content?.rendered ?? '';
    const title = decode(p.title?.rendered ?? '');
    if (!p.id || !title) continue;
    let apply: string | null = null;
    for (const a of html.matchAll(/<a\s[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
      const anchor = plain(a[2]);
      const href = publicHttps(decode(a[1]));
      if (href && /apply|application|official (web)?(site|page|link)|more information|read more here/i.test(anchor) && !href.includes(new URL(base).hostname.replace(/^www\./, ''))) {
        apply = href;
        break;
      }
    }
    const text = plain(html);
    out.push({
      source, source_id: String(p.id), category, title: title.slice(0, 300), org: null, location: null,
      deadline: parseDeadline(text), apply_url: apply, raw_text: text.slice(0, 8000),
      posted_at: p.date_gmt ? `${p.date_gmt}Z` : null, source_active: null,
    });
  }
  return out;
}

type Verdict = { verify_status: 'live' | 'needs_check' | 'dead' | 'expired'; verify_note: string };

export async function verify(c: Pick<Candidate, 'deadline' | 'apply_url' | 'posted_at' | 'source_active'>): Promise<Verdict> {
  if (c.source_active === false) return { verify_status: 'dead', verify_note: 'The listing site marks it as no longer active.' };
  if (c.deadline) {
    const days = Math.floor((Date.parse(`${c.deadline}T23:59:59Z`) - Date.now()) / 86400000);
    if (days < 0) return { verify_status: 'expired', verify_note: `Deadline ${c.deadline} has passed.` };
    if (days < MIN_DAYS_LEFT) return { verify_status: 'expired', verify_note: `Deadline ${c.deadline} is only ${days} day(s) away, too soon to be useful.` };
  } else if (c.posted_at && Date.now() - Date.parse(c.posted_at) > FRESH_DAYS_NO_DEADLINE * 86400000) {
    return { verify_status: 'needs_check', verify_note: 'No deadline found and it was posted over 30 days ago.' };
  }
  if (!c.apply_url) return { verify_status: 'needs_check', verify_note: 'No official apply link found. A person has to find it.' };
  const r = await checkUrl(c.apply_url);
  if (r.verdict === 'broken') return { verify_status: 'dead', verify_note: `The apply link does not work (${r.detail}).` };
  if (r.verdict === 'unsure') return { verify_status: 'needs_check', verify_note: `The apply link could not be confirmed (${r.detail}).` };
  return { verify_status: 'live', verify_note: c.deadline ? `Open until ${c.deadline}; the apply link works.` : 'No deadline stated (rolling); the apply link works.' };
}

export async function runCollect(budgetMs = 14000): Promise<CollectReport> {
  const report: CollectReport = { ok: false, found: 0, added: 0, verified: { live: 0, needs_check: 0, dead: 0, expired: 0 } };
  if (!dbConfigured()) return { ...report, error: 'The database is not connected.' };
  try {
    const [a, b, c] = await Promise.all([fromRmcv().catch(() => []), fromOd().catch(() => []), fromSp()]);
    const found = [...a, ...b, ...c];
    report.found = found.length;
    if (found.length) {
      // new ones only: what we already hold keeps its status and its work
      const have = await call('opp_candidates?select=source,source_id&limit=5000', { headers: headers() });
      const held = new Set(have.ok && Array.isArray(have.body) ? (have.body as { source: string; source_id: string }[]).map((r) => `${r.source}:${r.source_id}`) : []);
      const fresh = found.filter((c) => !held.has(`${c.source}:${c.source_id}`));
      if (fresh.length) {
        // Compare on facts (official link, organisation, programme name, deadline), never on wording, against
        // everything on the site, everything already held from any source, and the rest of tonight's batch.
        const mine = await call('opportunities?select=title,provider,source_url,deadline,category&limit=6000', { headers: headers() });
        const known: Facts[] = mine.ok && Array.isArray(mine.body) ? (mine.body as { title: string; provider: string | null; source_url: string | null; deadline: string | null; category: string }[]).map((r) => ({ title: r.title, org: r.provider, url: r.source_url, deadline: r.deadline, category: r.category })) : [];
        const heldRows = await call('opp_candidates?select=title,org,apply_url,deadline,category&limit=5000', { headers: headers() });
        if (heldRows.ok && Array.isArray(heldRows.body)) for (const r of heldRows.body as { title: string; org: string | null; apply_url: string | null; deadline: string | null; category: string }[]) known.push({ title: r.title, org: r.org, url: r.apply_url, deadline: r.deadline, category: r.category });
        const rows = fresh.map((c) => {
          const me: Facts = { title: c.title, org: c.org, url: c.apply_url, deadline: c.deadline, category: c.category };
          let maybe: string | null = null;
          for (const k of known) {
            const m = compare(me, k);
            if (m === 'same') return { ...c, status: 'skipped', verify_note: 'Duplicate of a listing we already have.', dup_of: k.title.slice(0, 200) };
            if (m === 'maybe' && !maybe) maybe = k.title.slice(0, 200);
          }
          known.push(me);
          return { ...c, status: 'new', verify_note: null, dup_of: maybe };
        });
        const r = await call('opp_candidates?on_conflict=source,source_id', { method: 'POST', headers: headers({ prefer: 'resolution=ignore-duplicates,return=minimal' }), body: JSON.stringify(rows) });
        if (r.ok) report.added = fresh.length;
      }
      // keep "last seen" and the site's active flag current for the ones still listed
      for (const c of found.filter((x) => held.has(`${x.source}:${x.source_id}`)).slice(0, 8)) {
        await call(`opp_candidates?source=eq.${c.source}&source_id=eq.${encodeURIComponent(c.source_id)}`, { method: 'PATCH', headers: headers({ prefer: 'return=minimal' }), body: JSON.stringify({ last_seen_at: new Date().toISOString(), source_active: c.source_active }) });
      }
    }
    // check the ones not yet checked, then re-check the oldest checks (anything unpublished must be fresh when we look at it)
    const queue = await call('opp_candidates?select=id,deadline,apply_url,posted_at,source_active&status=eq.new&order=verified_at.asc.nullsfirst&limit=40', { headers: headers() });
    if (queue.ok && Array.isArray(queue.body)) {
      const vstart = Date.now();
      const list = queue.body as { id: string; deadline: string | null; apply_url: string | null; posted_at: string | null; source_active: boolean | null }[];
      for (let i = 0; i < list.length && Date.now() - vstart < budgetMs - 6000; i += 5) {
        await Promise.all(list.slice(i, i + 5).map(async (q) => {
          const v = await verify(q);
          report.verified[v.verify_status]++;
          await call(`opp_candidates?id=eq.${q.id}`, { method: 'PATCH', headers: headers({ prefer: 'return=minimal' }), body: JSON.stringify({ ...v, verified_at: new Date().toISOString() }) });
        }));
      }
    }
    report.ok = true;
    return report;
  } catch (err) {
    return { ...report, error: err instanceof Error ? err.message : 'failed' };
  }
}
