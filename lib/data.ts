// Data access for the platform.
//
// With NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY set, everything is read from
// Supabase through its REST API (no extra package needed). Without them, sample content from
// lib/seed.ts is used so the site still works in development.
//
// Reads use the public anon key and are protected by row level security (see supabase/schema.sql):
// only rows with published = true can be read.

import type { Opportunity, Post, Review } from './types';
import { tidyText } from './cleanText';
import type { CategorySlug } from './categories';
import { SEED_OPPORTUNITIES, SEED_POSTS } from './seed/index';
import { daysUntil } from './dates';
import { NO_ACTIVITY, qualityScore, rankScore, searchTier, type Engagement } from './ranking';

const URL_BASE = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/+$/, '');
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
const REVALIDATE_SECONDS = 300;

export const usingSupabase = Boolean(URL_BASE && ANON_KEY);

async function rest<T>(table: string, query: Record<string, string>): Promise<T[]> {
  if (!URL_BASE || !ANON_KEY) return [];
  const qs = new URLSearchParams(query).toString();
  try {
    const res = await fetch(`${URL_BASE}/rest/v1/${table}?${qs}`, {
      headers: {
        apikey: ANON_KEY,
        // legacy anon keys are JWTs and can be sent as a bearer token; sb_publishable_ keys are not
        ...(ANON_KEY.startsWith('eyJ') ? { authorization: `Bearer ${ANON_KEY}` } : {}),
        accept: 'application/json',
      },
      next: { revalidate: REVALIDATE_SECONDS },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      console.error(`[data] supabase ${table} failed: ${res.status}`);
      return [];
    }
    return (await res.json()) as T[];
  } catch (err) {
    console.error(`[data] supabase ${table} error:`, err instanceof Error ? err.message : err);
    return [];
  }
}

/** Like rest(), but also returns the total number of matching rows (Supabase sends it in Content-Range). */
async function restPage<T>(table: string, query: Record<string, string>): Promise<{ rows: T[]; total: number }> {
  if (!URL_BASE || !ANON_KEY) return { rows: [], total: 0 };
  const qs = new URLSearchParams(query).toString();
  try {
    const res = await fetch(`${URL_BASE}/rest/v1/${table}?${qs}`, {
      headers: {
        apikey: ANON_KEY,
        ...(ANON_KEY.startsWith('eyJ') ? { authorization: `Bearer ${ANON_KEY}` } : {}),
        accept: 'application/json',
        prefer: 'count=exact',
      },
      next: { revalidate: REVALIDATE_SECONDS },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      console.error(`[data] supabase ${table} failed: ${res.status}`);
      return { rows: [], total: 0 };
    }
    const rows = (await res.json()) as T[];
    const range = res.headers.get('content-range') ?? '';
    const total = Number.parseInt(range.split('/')[1] ?? '', 10);
    return { rows, total: Number.isFinite(total) ? total : rows.length };
  } catch (err) {
    console.error(`[data] supabase ${table} error:`, err instanceof Error ? err.message : err);
    return { rows: [], total: 0 };
  }
}

/** Remove characters that have a meaning inside a PostgREST filter, so search text stays plain text. */
function cleanSearch(raw: string | undefined): string {
  return (raw ?? '').replace(/[^\p{L}\p{N} .'-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
}

export type Filters = {
  category?: CategorySlug;
  q?: string;
  funding?: string;
  level?: string;
  location?: string;
  topic?: string;
  /** 'popular' ranks by what other visitors do (applied, saved, clicks) plus how close the deadline is; see lib/ranking.ts */
  sort?: 'closing' | 'popular' | 'top';
  /** hide listings whose deadline has passed (default true) */
  hideClosed?: boolean;
  featuredOnly?: boolean;
  /** internal: skip ranking and return the rows as the database gives them */
  raw?: boolean;
  limit?: number;
  offset?: number;
};

export type Page<T> = { items: T[]; total: number };

function sortByDeadline(a: Opportunity, b: Opportunity): number {
  // soonest deadline first, rolling listings last
  const da = a.deadline ?? '9999-12-31';
  const db = b.deadline ?? '9999-12-31';
  return da === db ? b.created_at.localeCompare(a.created_at) : da.localeCompare(db);
}

function matches(o: Opportunity, f: Filters): boolean {
  if (f.category && o.category !== f.category) return false;
  if (f.funding && o.funding !== f.funding) return false;
  if (f.level && o.level !== f.level) return false;
  if (f.location && o.location !== f.location) return false;
  if (f.topic && o.topic !== f.topic) return false;
  if (f.featuredOnly && !o.featured) return false;
  if (f.hideClosed !== false) {
    const d = daysUntil(o.deadline);
    if (d !== null && d < 0) return false;
  }
  const q = cleanSearch(f.q).toLowerCase();
  if (q) {
    const hay = `${o.title} ${o.provider} ${o.summary} ${o.description} ${o.location} ${o.level} ${o.funding} ${o.topic ?? ''} ${o.how_to_apply} ${o.eligibility.join(' ')} ${o.benefits.join(' ')}`.toLowerCase();
    if (!q.split(' ').every((word) => hay.includes(word))) return false;
  }
  return true;
}

// What a card needs. The long text (description, eligibility, benefits, how to apply) is only loaded on a detail page.
const LIST_COLUMNS =
  'id,slug,category,title,provider,summary,location,level,funding,deadline,source_url,image_url,coupon_code,topic,offer_type,featured,created_at,updated_at';

const todayIso = () => new Date().toISOString().slice(0, 10);

export type Activity = Engagement & { applied: number };

/** Applied and saved counts per listing ("category/slug"). Empty when unknown or the database is not set up. */
export async function getActivity(category?: CategorySlug): Promise<Map<string, Activity>> {
  const map = new Map<string, Activity>();
  if (!URL_BASE || !ANON_KEY) return map;
  const qs = new URLSearchParams(category ? { p_category: category } : {}).toString();
  try {
    const res = await fetch(`${URL_BASE}/rest/v1/rpc/listing_activity?${qs}`, {
      headers: { apikey: ANON_KEY, ...(ANON_KEY.startsWith('eyJ') ? { authorization: `Bearer ${ANON_KEY}` } : {}), accept: 'application/json' },
      next: { revalidate: REVALIDATE_SECONDS },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return map;
    const rows = (await res.json()) as { category: string; slug: string; applied: number; saved: number; clicks?: number }[];
    for (const r of rows) map.set(`${r.category}/${r.slug}`, { applied: Number(r.applied) || 0, saved: Number(r.saved) || 0, clicks: Number(r.clicks) || 0 });
  } catch {
    /* no activity data: lists simply stay in closing-date order */
  }
  return map;
}

/** True once at least one listing in the category has enough "I applied" marks to be worth ranking by. */
export async function hasEnoughActivity(category: CategorySlug): Promise<boolean> {
  const map = await getActivity(category);
  for (const a of map.values()) if (a.applied >= APPLIED_MIN_PUBLIC) return true;
  return false;
}

export type CourseStat = { rating: number | null; review_count: number | null; learner_count: number | null; uses_remaining: number | null; last_seen_at: string | null };

/** Rating, review and learner numbers per course slug. Empty when unknown or the database is not set up. */
export async function getCourseStats(): Promise<Map<string, CourseStat>> {
  const map = new Map<string, CourseStat>();
  if (!URL_BASE || !ANON_KEY) return map;
  try {
    const res = await fetch(`${URL_BASE}/rest/v1/rpc/course_stats_public`, {
      method: 'POST',
      headers: { apikey: ANON_KEY, 'content-type': 'application/json', ...(ANON_KEY.startsWith('eyJ') ? { authorization: `Bearer ${ANON_KEY}` } : {}), accept: 'application/json' },
      body: '{}',
      next: { revalidate: REVALIDATE_SECONDS },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return map;
    const rows = (await res.json()) as ({ slug: string } & CourseStat)[];
    for (const r of rows) map.set(r.slug, { rating: r.rating === null ? null : Number(r.rating), review_count: r.review_count, learner_count: r.learner_count, uses_remaining: r.uses_remaining, last_seen_at: r.last_seen_at });
  } catch {
    /* no numbers: courses simply follow the normal order */
  }
  return map;
}

const STALE_AFTER_MS = 4 * 24 * 3600 * 1000;

/** Adds the numbers to a course. A course that was on the coupon list before but has not been seen for a few nights is flagged. */
export function withStats<T extends Opportunity>(o: T, stats: Map<string, CourseStat>): T {
  if (o.category !== 'courses') return o;
  const st = stats.get(o.slug);
  if (!st) return o;
  const seen = st.last_seen_at ? Date.parse(st.last_seen_at) : NaN;
  return { ...o, rating: st.rating, review_count: st.review_count, learner_count: st.learner_count, coupon_stale: Number.isFinite(seen) && Date.now() - seen > STALE_AFTER_MS };
}

/** Highest score first (engagement plus deadline urgency); equal scores follow closing-date order. */
function byPopularity(map: Map<string, Activity>) {
  const score = (o: Opportunity) => rankScore(map.get(`${o.category}/${o.slug}`) ?? NO_ACTIVITY, daysUntil(o.deadline));
  return (a: Opportunity, b: Opportunity): number => score(b) - score(a) || sortByDeadline(a, b);
}

export async function getOpportunities(filters: Filters = {}): Promise<Page<Opportunity>> {
  const limit = filters.limit ?? 12;
  const offset = filters.offset ?? 0;

  const searchWords = cleanSearch(filters.q).toLowerCase().split(' ').filter(Boolean).slice(0, 5);
  if (!filters.raw && (filters.sort === 'popular' || filters.sort === 'top' || searchWords.length > 0)) {
    // Ranking needs every matching row, so load them (capped) and sort here, then cut the page.
    const { sort: _sort, limit: _l, offset: _o, ...rest } = filters;
    void _sort; void _l; void _o;
    const [{ items: all, total }, activity, stats] = await Promise.all([
      getOpportunities({ ...rest, raw: true, limit: 1000, offset: 0 }),
      getActivity(filters.category),
      filters.category === 'courses' ? getCourseStats() : Promise.resolve(new Map<string, CourseStat>()),
    ]);
    const popular = byPopularity(activity);
    // "Top rated": courses with numbers first (best score first), the rest after them in the usual order.
    const quality = (o: Opportunity): number => {
      const st = stats.get(o.slug);
      return st ? qualityScore(st.rating, st.review_count, st.learner_count) : -1;
    };
    const topRated = (a: Opportunity, b: Opportunity): number => quality(b) - quality(a) || popular(a, b);
    const order = filters.sort === 'top' ? topRated : popular;
    // With a search: title matches come first. Inside each group, the chosen order applies (closing date, or popular).
    const within = filters.sort === 'closing' ? sortByDeadline : order;
    const byTitle = (a: Opportunity, b: Opportunity): number => searchTier(b, searchWords) - searchTier(a, searchWords) || within(a, b);
    const ranked = [...all].sort(searchWords.length > 0 ? byTitle : order).map((o) => withStats({ ...o, applied_count: activity.get(`${o.category}/${o.slug}`)?.applied ?? 0 }, stats));
    return { items: ranked.slice(offset, offset + limit), total };
  }

  if (!usingSupabase) {
    const all = SEED_OPPORTUNITIES.filter((o) => matches(o, filters)).sort(sortByDeadline);
    return { items: all.slice(offset, offset + limit), total: all.length };
  }

  // Filtering, text search and paging all happen in the database, so a page only ever downloads the rows it shows.
  const query: Record<string, string> = {
    select: LIST_COLUMNS,
    published: 'eq.true',
    order: 'deadline.asc.nullslast,created_at.desc',
    limit: String(Math.min(Math.max(limit, 1), 1000)),
    offset: String(Math.max(offset, 0)),
  };
  if (filters.category) query.category = `eq.${filters.category}`;
  if (filters.funding) query.funding = `eq.${filters.funding}`;
  if (filters.level) query.level = `eq.${filters.level}`;
  if (filters.location) query.location = `eq.${filters.location}`;
  if (filters.topic) query.topic = `eq.${filters.topic}`;
  if (filters.featuredOnly) query.featured = 'eq.true';

  const and: string[] = [];
  if (filters.hideClosed !== false) and.push(`or(deadline.is.null,deadline.gte.${todayIso()})`);
  const words = cleanSearch(filters.q).split(' ').filter(Boolean).slice(0, 5);
  for (const w of words) {
    // search_text joins the title, provider, summary, full description, eligibility, benefits and how to apply.
    and.push(`search_text.ilike.*${w}*`);
  }
  if (and.length) query.and = `(${and.join(',')})`;

  const { rows, total } = await restPage<Opportunity>('opportunities', query);
  return { items: rows.map(normaliseOpportunity), total };
}

function normaliseOpportunity(o: Opportunity): Opportunity {
  return {
    ...o,
    summary: tidyText(o.summary),
    eligibility: Array.isArray(o.eligibility) ? o.eligibility : [],
    benefits: Array.isArray(o.benefits) ? o.benefits : [],
    description: tidyText(o.description ?? ''),
    how_to_apply: tidyText(o.how_to_apply ?? ''),
    image_url: o.image_url ?? null,
    coupon_code: o.coupon_code ?? null,
    topic: o.topic ?? null,
    offer_type: o.offer_type ?? null,
    is_sample: false,
  };
}

export async function getOpportunity(category: CategorySlug, slug: string): Promise<Opportunity | null> {
  if (!usingSupabase) {
    return SEED_OPPORTUNITIES.find((o) => o.category === category && o.slug === slug) ?? null;
  }
  const rows = await rest<Opportunity>('opportunities', {
    select: `${LIST_COLUMNS},description,eligibility,benefits,how_to_apply`,
    published: 'eq.true',
    category: `eq.${category}`,
    slug: `eq.${slug.replace(/[^a-z0-9-]/gi, '')}`,
    limit: '1',
  });
  if (!rows[0]) return null;
  const item = normaliseOpportunity(rows[0]);
  return category === 'courses' ? withStats(item, await getCourseStats()) : item;
}

/** Distinct values used to build the filter drop-downs for a category. */
export async function getFacets(category: CategorySlug): Promise<{ levels: string[]; locations: string[]; topics: string[]; fundings: string[]; topicCounts: Record<string, number> }> {
  const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const countBy = (xs: string[]) => xs.filter(Boolean).reduce<Record<string, number>>((m, x) => ({ ...m, [x]: (m[x] ?? 0) + 1 }), {});
  if (!usingSupabase) {
    const items = SEED_OPPORTUNITIES.filter((o) => o.category === category);
    return { levels: uniq(items.map((i) => i.level)), locations: uniq(items.map((i) => i.location)), topics: uniq(items.map((i) => i.topic ?? '')), fundings: uniq(items.map((i) => i.funding)), topicCounts: countBy(items.map((i) => i.topic ?? '')) };
  }
  const rows = await rest<{ level: string; location: string; topic: string | null; funding: string | null }>('opportunities', {
    select: 'level,location,topic,funding',
    published: 'eq.true',
    category: `eq.${category}`,
    limit: '1000',
  });
  return { levels: uniq(rows.map((r) => r.level)), locations: uniq(rows.map((r) => r.location)), topics: uniq(rows.map((r) => r.topic ?? '')), fundings: uniq(rows.map((r) => r.funding ?? '')), topicCounts: countBy(rows.map((r) => r.topic ?? '')) };
}

/** How many open listings each category has. One tiny count query per category instead of downloading rows. */
export async function getCounts(): Promise<Record<CategorySlug, number>> {
  const counts = { scholarships: 0, fellowships: 0, internships: 0, grants: 0, courses: 0, events: 0, 'student-offers': 0 } as Record<
    CategorySlug,
    number
  >;
  if (!usingSupabase) {
    for (const o of SEED_OPPORTUNITIES) {
      const d = daysUntil(o.deadline);
      if (d === null || d >= 0) counts[o.category] += 1;
    }
    return counts;
  }
  const today = todayIso();
  await Promise.all(
    (Object.keys(counts) as CategorySlug[]).map(async (category) => {
      const { total } = await restPage<{ id: string }>('opportunities', {
        select: 'id',
        published: 'eq.true',
        category: `eq.${category}`,
        and: `(or(deadline.is.null,deadline.gte.${today}))`,
        limit: '1',
      });
      counts[category] = total;
    }),
  );
  return counts;
}

export async function getPosts(limit = 50): Promise<Post[]> {
  if (!usingSupabase) {
    return [...SEED_POSTS].sort((a, b) => b.published_at.localeCompare(a.published_at)).slice(0, limit);
  }
  const rows = await rest<Post>('posts', {
    select: '*',
    published: 'eq.true',
    order: 'published_at.desc',
    limit: String(limit),
  });
  return rows.map((p) => ({ ...p, tags: Array.isArray(p.tags) ? p.tags : [] }));
}

export async function getPost(slug: string): Promise<Post | null> {
  if (!usingSupabase) return SEED_POSTS.find((p) => p.slug === slug) ?? null;
  const rows = await rest<Post>('posts', {
    select: '*',
    published: 'eq.true',
    slug: `eq.${slug.replace(/[^a-z0-9-]/gi, '')}`,
    limit: '1',
  });
  return rows[0] ? { ...rows[0], tags: Array.isArray(rows[0].tags) ? rows[0].tags : [] } : null;
}

/** Approved visitor reviews, newest first. Empty when none exist or the database is not configured. */
export async function getReviews(limit = 12): Promise<Review[]> {
  const rows = await rest<Review>('reviews', {
    select: 'id,name,body,rating,used_for,avatar_url,created_at',
    order: 'created_at.desc',
    limit: String(Math.min(Math.max(limit, 1), 100)),
  });
  return rows.map((r) => ({ ...r, avatar_url: typeof r.avatar_url === 'string' && /^https:\/\//.test(r.avatar_url) ? r.avatar_url : null }));
}

/** Show "N people have applied" only from this many, so a tiny number never looks sad or identifies anyone. */
export const APPLIED_MIN_PUBLIC = 5;

/** How many visitors marked a listing as "I applied". 0 when unknown or the database is not set up. */
export async function getAppliedCount(category: CategorySlug, slug: string): Promise<number> {
  if (!URL_BASE || !ANON_KEY) return 0;
  const qs = new URLSearchParams({ p_category: category, p_slug: slug }).toString();
  try {
    const res = await fetch(`${URL_BASE}/rest/v1/rpc/applied_count?${qs}`, {
      headers: { apikey: ANON_KEY, ...(ANON_KEY.startsWith('eyJ') ? { authorization: `Bearer ${ANON_KEY}` } : {}), accept: 'application/json' },
      next: { revalidate: REVALIDATE_SECONDS },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return 0;
    const n = Number(await res.json());
    return Number.isInteger(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}
