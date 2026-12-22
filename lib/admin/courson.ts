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

async function fetchAll(budgetMs: number): Promise<{ coupons: Coupon[]; total: number | null }> {
  const started = Date.now();
  const coupons: Coupon[] = [];
  let total: number | null = null;
  for (let offset = 0; offset < 3000; offset += PAGE) {
    if (Date.now() - started > budgetMs) break;
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'user-agent': 'OppVaultBot/1.0', accept: 'application/json' },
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
  const report: CoursonReport = { ok: false, fetched: 0, total: null, matched: { byId: 0, byTitle: 0, byClose: 0 }, unmatched: 0, saved: 0 };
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
    const ourTokens = ours.map((o) => ({ o, t: tokens(o.title) }));

    const now = new Date().toISOString();
    const out = new Map<string, Record<string, unknown>>();
    for (const c of coupons) {
      const title = typeof c.title === 'string' ? c.title : '';
      const id = typeof c.id_name === 'string' ? c.id_name : '';
      if (!title && !id) continue;
      let hit: Ours | undefined;
      let how: 'byId' | 'byTitle' | 'byClose' | null = null;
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
          if (scored[0] && scored[0].s >= 0.9 && (!scored[1] || scored[0].s - scored[1].s >= 0.1)) {
            hit = scored[0].o;
            how = 'byClose';
          }
        }
      }
      if (!hit || !how) {
        report.unmatched++;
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
    return report;
  } catch (err) {
    return { ...report, error: err instanceof Error ? err.message : 'failed' };
  }
}
