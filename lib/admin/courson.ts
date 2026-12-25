// Nightly: read the public list of live free-course coupons and save the NUMBERS for courses we already list
// (rating, reviews, learners, coupon uses left). No wording from the source is ever stored or shown.
// Matching is strict: a wrong rating on the wrong course is worse than no rating.

import { call, dbConfigured, headers } from './db';

const ENDPOINT = 'https://courson.xyz/load-more-coupons';
const PAGE = 30;

type Coupon = Record<string, unknown>;

export type CoursonReport = {
  ok: boolean;
  fetched: number;
  total: number | null;
  matched: { byId: number; byTitle: number; byClose: number };
  unmatched: number;
  saved: number;
  candidates: { added: number; refreshed: number; urlsResolved: number; waiting: number };
  error?: string;
};

const num = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number.parseFloat(v) : typeof v === 'number' ? v : Number.NaN;
  return Number.isFinite(n) ? n : null;
};
const int = (v: unknown): number | null => {
  const n = num(v);
  return n === null ? null : Math.max(0, Math.round(n));
};

/** Lower case, no accents or punctuation, single spaces. */
export function normTitle(t: string): string {
  return t
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function tokens(t: string): Set<string> {
  return new Set(normTitle(t).split(' ').filter((w) => w.length > 1));
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let both = 0;
  for (const w of a) if (b.has(w)) both++;
  return both / (a.size + b.size - both);
}

const UDEMY = /https?:\/\/(?:www\.)?udemy\.com\/course\/([a-z0-9][a-z0-9_-]*)\/?/i;

/** The plain Udemy course address with the coupon code on it, and nothing else (no tracking). */
export function udemyLink(slug: string, code: string | null): string {
  return `https://www.udemy.com/course/${slug}/${code ? `?couponCode=${encodeURIComponent(code)}` : ''}`;
}

/** Looks for a Udemy course address in any text field of a coupon record. */
function udemySlugIn(c: Coupon): string | null {
  for (const v of Object.values(c)) {
    if (typeof v !== 'string') continue;
    const m = v.match(UDEMY);
    if (m) return m[1];
  }
  return null;
}

/** The Udemy course number is in the picture address: .../course/750x422/6932825_f3c9_2.jpg */
export function udemyCourseId(imageUrl: string | null | undefined): string | null {
  const m = (imageUrl ?? '').match(/udemycdn\.com\/course\/\d+x\d+\/(\d+)_/i);
  return m ? m[1] : null;
}

/** Udemy's public course lookup turns that number into the course's web address (a few a night, politely). */
async function udemySlugFromCourseId(courseId: string): Promise<string | null> {
  try {
    const res = await fetch(`https://www.udemy.com/api-2.0/courses/${courseId}/?fields[course]=url`, {
      headers: { 'user-agent': 'OVBot/1.0 (+https://www.oppvault.app; hello@oppvault.app)', accept: 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { url?: string };
    const m = (body.url ?? '').match(/^\/course\/([a-z0-9][a-z0-9_-]*)\/?$/i);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

const decode = (t: string): string =>
  t.replace(/&amp;/g, '&').replace(/&#8211;|&#8212;/g, '-').replace(/&#8217;|&#8216;/g, "'").replace(/&#8220;|&#8221;|&quot;/g, '"').replace(/&#038;/g, '&').replace(/&#\d+;/g, ' ').replace(/&[a-z]+;/g, ' ');

/**
 * Order: the course number from the picture address, looked up on Udemy's public course lookup; then StudyBullet by exact title.
 * Courson's own "Claim coupon" button goes through a page its robots.txt asks bots to leave alone, and the coupon page itself
 * has no Udemy course address. So the address is looked up in StudyBullet's public post list (robots.txt allows it) by exact
 * course title, and the coupon code from Courson is added to it. A title that does not match exactly is left for a person.
 */
async function udemySlugFromStudyBullet(title: string): Promise<string | null> {
  try {
    const url = `https://studybullet.com/wp-json/wp/v2/posts?search=${encodeURIComponent(title.slice(0, 120))}&per_page=6&_fields=title,content`;
    const res = await fetch(url, { headers: { 'user-agent': 'OVBot/1.0 (+https://www.oppvault.app; hello@oppvault.app)', accept: 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(10000) });
    if (!res.ok) return null;
    const posts = (await res.json()) as { title?: { rendered?: string }; content?: { rendered?: string } }[];
    const want = normTitle(title);
    const hits = posts.filter((p) => normTitle(decode(p.title?.rendered ?? '')) === want);
    if (hits.length !== 1) return null;
    const m = (hits[0].content?.rendered ?? '').match(UDEMY);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

async function fetchAll(budgetMs: number): Promise<{ coupons: Coupon[]; total: number | null }> {
  const started = Date.now();
  const coupons: Coupon[] = [];
  let total: number | null = null;
  for (let offset = 0; offset < 3000; offset += PAGE) {
    if (Date.now() - started > budgetMs) break;
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'user-agent': 'OVBot/1.0 (+https://www.oppvault.app; hello@oppvault.app)', accept: 'application/json' },
      body: JSON.stringify({ offset, filters: {} }),
      cache: 'no-store',
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) throw new Error(`The coupon list answered ${res.status}.`);
    const body = (await res.json()) as { coupons?: Coupon[]; total_count?: number };
    if (typeof body.total_count === 'number') total = body.total_count;
    const batch = Array.isArray(body.coupons) ? body.coupons : [];
    if (batch.length === 0) break;
    coupons.push(...batch);
    await new Promise((r) => setTimeout(r, 400)); // be gentle
  }
  return { coupons, total };
}

type Ours = { slug: string; title: string; source_url: string | null };

export async function runCoursonSync(budgetMs = 20000): Promise<CoursonReport> {
  const startedAt = Date.now();
  const report: CoursonReport = { ok: false, fetched: 0, total: null, matched: { byId: 0, byTitle: 0, byClose: 0 }, unmatched: 0, saved: 0, candidates: { added: 0, refreshed: 0, urlsResolved: 0, waiting: 0 } };
  if (!dbConfigured()) return { ...report, error: 'The database is not connected.' };
  try {
    const { coupons, total } = await fetchAll(budgetMs);
    report.fetched = coupons.length;
    report.total = total;
    if (coupons.length === 0) return { ...report, error: 'The coupon list returned nothing.' };

    const rows = await call('opportunities?select=slug,title,source_url&category=eq.courses&limit=5000', { headers: headers() });
    if (!rows.ok || !Array.isArray(rows.body)) return { ...report, error: 'Could not read our courses.' };
    const ours = rows.body as Ours[];

    const byId = new Map<string, Ours>();
    const byTitle = new Map<string, Ours[]>();
    for (const o of ours) {
      const m = (o.source_url ?? '').match(/courson\.xyz\/coupon\/([^/?#]+)/i);
      if (m) byId.set(decodeURIComponent(m[1]).toLowerCase(), o);
      const k = normTitle(o.title);
      byTitle.set(k, [...(byTitle.get(k) ?? []), o]);
    }
    // courses matched on an earlier night keep matching by the same id, even after their title changes
    const known = await call('course_stats?select=slug,courson_id&courson_id=not.is.null&limit=5000', { headers: headers() });
    const slugOf = new Map(ours.map((o) => [o.slug, o]));
    if (known.ok && Array.isArray(known.body)) {
      for (const k of known.body as { slug: string; courson_id: string }[]) {
        const o = slugOf.get(k.slug);
        if (o && k.courson_id && !byId.has(k.courson_id.toLowerCase())) byId.set(k.courson_id.toLowerCase(), o);
      }
    }
    const ourTokens = ours.map((o) => ({ o, t: tokens(o.title) }));

    const now = new Date().toISOString();
    const out = new Map<string, Record<string, unknown>>();
    const candidates: Record<string, unknown>[] = [];
    for (const c of coupons) {
      const title = typeof c.title === 'string' ? c.title : '';
      const id = typeof c.id_name === 'string' ? c.id_name : '';
      if (!title && !id) continue;
      let hit: Ours | undefined;
      let how: 'byId' | 'byTitle' | 'byClose' | null = null;
      let nearest = 0; // how close the best look-alike in our list is
      const idHit = id ? byId.get(id.toLowerCase()) : undefined;
      if (idHit) {
        hit = idHit;
        how = 'byId';
      } else {
        const same = byTitle.get(normTitle(title));
        if (same && same.length === 1) {
          hit = same[0];
          how = 'byTitle';
        } else if (!same) {
          // very close wording, and clearly better than the runner-up
          const t = tokens(title);
          const scored = ourTokens.map((x) => ({ o: x.o, s: jaccard(t, x.t) })).sort((a, b) => b.s - a.s);
          nearest = scored[0]?.s ?? 0;
          if (scored[0] && scored[0].s >= 0.9 && (!scored[1] || scored[0].s - scored[1].s >= 0.1)) {
            hit = scored[0].o;
            how = 'byClose';
          }
        }
      }
      if (!hit || !how) {
        report.unmatched++;
        // A genuinely new course: nothing in our list looks like it. Keep it aside, hidden, to be rewritten by us before it ever goes live.
        const code = typeof c.coupon_code === 'string' ? c.coupon_code.trim() : '';
        const off = int(c.coupon_discount_percent);
        const left = int(c.coupon_uses_remaining);
        if (id && title && code && (off === null || off >= 100) && (left === null || left >= 10) && nearest < 0.8 && !byTitle.has(normTitle(title))) {
          const slug = udemySlugIn(c);
          candidates.push({
            courson_id: id,
            title: title.slice(0, 300),
            coupon_code: code.slice(0, 60),
            discount_percent: off,
            uses_remaining: left,
            rating: (() => { const r = num(c.rating); return r !== null && r > 0 && r <= 5 ? Math.round(r * 100) / 100 : null; })(),
            review_count: int(c.num_reviews),
            learner_count: int(c.num_subscribers),
            hours: typeof c.content_info_short === 'string' ? c.content_info_short.slice(0, 40) : null,
            topic: typeof c.primary_category === 'string' ? c.primary_category.slice(0, 80) : null,
            subtopic: typeof c.primary_subcategory === 'string' ? c.primary_subcategory.slice(0, 80) : null,
            has_certificate: typeof c.has_certificate === 'boolean' ? c.has_certificate : null,
            image_url: typeof c.image_hq === 'string' ? c.image_hq.slice(0, 600) : typeof c.image === 'string' ? c.image.slice(0, 600) : null,
            raw_headline: typeof c.headline === 'string' ? c.headline.slice(0, 600) : null,
            raw_description: typeof c.description === 'string' ? c.description.slice(0, 4000) : null,
            udemy_url: slug ? udemyLink(slug, code) : null,
            last_seen_at: new Date().toISOString(),
          });
        }
        continue;
      }
      report.matched[how]++;
      const rating = num(c.rating);
      out.set(hit.slug, {
        slug: hit.slug,
        courson_id: id || null,
        rating: rating !== null && rating > 0 && rating <= 5 ? Math.round(rating * 100) / 100 : null,
        review_count: int(c.num_reviews),
        learner_count: int(c.num_subscribers),
        uses_remaining: int(c.coupon_uses_remaining),
        last_seen_at: now,
        updated_at: now,
      });
    }

    const list = [...out.values()];
    for (let i = 0; i < list.length; i += 200) {
      const r = await call('course_stats?on_conflict=slug', {
        method: 'POST',
        headers: headers({ prefer: 'resolution=merge-duplicates,return=minimal' }),
        body: JSON.stringify(list.slice(i, i + 200)),
      });
      if (!r.ok) return { ...report, error: 'Could not save the numbers.' };
      report.saved += Math.min(200, list.length - i);
    }
    report.ok = true;
    await saveCandidates(candidates, report, Math.max(3000, budgetMs - (Date.now() - startedAt)));
    return report;
  } catch (err) {
    return { ...report, error: err instanceof Error ? err.message : 'failed' };
  }
}

/** Stores new coupons in the hidden holding table, keeping what we already worked out, then finds Udemy addresses for a few. */
async function saveCandidates(list: Record<string, unknown>[], report: CoursonReport, budgetMs: number): Promise<void> {
  try {
    if (list.length) {
      const ids = list.map((c) => c.courson_id as string);
      const have = await call(`course_candidates?select=courson_id&courson_id=in.(${ids.map((i) => `"${i.replace(/"/g, '')}"`).join(',')})`, { headers: headers() });
      const existing = new Set(have.ok && Array.isArray(have.body) ? (have.body as { courson_id: string }[]).map((r) => r.courson_id) : []);
      const fresh = list.filter((c) => !existing.has(c.courson_id as string));
      const again = list.filter((c) => existing.has(c.courson_id as string));
      if (fresh.length) {
        const r = await call('course_candidates?on_conflict=courson_id', { method: 'POST', headers: headers({ prefer: 'resolution=ignore-duplicates,return=minimal' }), body: JSON.stringify(fresh) });
        if (r.ok) report.candidates.added = fresh.length;
      }
      for (const c of again) {
        // only the live numbers change; the address and status we keep
        const patch = { uses_remaining: c.uses_remaining, rating: c.rating, review_count: c.review_count, learner_count: c.learner_count, coupon_code: c.coupon_code, last_seen_at: c.last_seen_at };
        const r = await call(`course_candidates?courson_id=eq.${encodeURIComponent(c.courson_id as string)}`, { method: 'PATCH', headers: headers({ prefer: 'return=minimal' }), body: JSON.stringify(patch) });
        if (r.ok) report.candidates.refreshed++;
      }
    }
    // a few per night: find which Udemy course it is, by its exact title
    const started = Date.now();
    const need = await call('course_candidates?select=courson_id,title,coupon_code,image_url&udemy_url=is.null&status=eq.new&order=first_seen_at.desc&limit=25', { headers: headers() });
    if (need.ok && Array.isArray(need.body)) {
      for (const n of need.body as { courson_id: string; title: string; coupon_code: string | null; image_url: string | null }[]) {
        if (Date.now() - started > budgetMs) break;
        const cid = udemyCourseId(n.image_url);
        const slug = (cid ? await udemySlugFromCourseId(cid) : null) ?? (await udemySlugFromStudyBullet(n.title));
        if (slug) {
          const r = await call(`course_candidates?courson_id=eq.${encodeURIComponent(n.courson_id)}`, { method: 'PATCH', headers: headers({ prefer: 'return=minimal' }), body: JSON.stringify({ udemy_url: udemyLink(slug, n.coupon_code) }) });
          if (r.ok) report.candidates.urlsResolved++;
        }
        await new Promise((r) => setTimeout(r, 300));
      }
    }
    const waiting = await call('course_candidates?select=courson_id&status=eq.new&udemy_url=not.is.null&limit=1000', { headers: headers() });
    report.candidates.waiting = waiting.ok && Array.isArray(waiting.body) ? waiting.body.length : 0;
  } catch {
    /* holding-table trouble never affects the ratings or the site */
  }
}
