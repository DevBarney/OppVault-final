// Numbers and lists for the admin overview. Server only.
import { call, dbConfigured, headers } from './db';

export type Overview = {
  published: number;
  open: number;
  closing7: number;
  expired_live: number;
  drafts: number;
  pending_submissions: number;
  pending_reviews: number;
  links: { ok: number; broken: number; unsure: number; waiting: number; last_checked: string | null };
  by_category: { category: string; n: number }[];
};
export type QueueItem = { id: string; category: string; slug: string; title: string; provider: string; deadline: string };
export type Queue = { closing: QueueItem[]; expired: QueueItem[] };
export type DupItem = { id: string; category: string; slug: string; title: string; provider: string; deadline: string | null; created_at: string };
export type DupGroup = { reason: string; key: string; items: DupItem[] };
export type Duplicates = { total: number; groups: DupGroup[] };

async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T | null> {
  if (!dbConfigured()) return null;
  const r = await call(`rpc/${name}`, { method: 'POST', headers: headers(), body: JSON.stringify(args) });
  return r.ok && r.body && typeof r.body === 'object' ? (r.body as T) : null;
}

export const getOverview = () => rpc<Overview>('admin_overview');
export const getQueue = () => rpc<Queue>('admin_queue');
export const getDuplicates = () => rpc<Duplicates>('admin_duplicates', { p_limit: 40 });

export type Archived = { total: number; items: (QueueItem & { auto_hidden_at: string })[] };
export const getArchived = () => rpc<Archived>('admin_recent_archived', { p_limit: 30 });
export const ARCHIVE_AFTER_DAYS = 14;

/** Hides every live listing that closed more than ARCHIVE_AFTER_DAYS ago. Returns how many. */
export async function archiveClosed(): Promise<number | null> {
  if (!dbConfigured()) return null;
  const r = await call('rpc/admin_auto_archive', { method: 'POST', headers: headers(), body: JSON.stringify({ p_days: ARCHIVE_AFTER_DAYS }) });
  return r.ok && typeof r.body === 'number' ? r.body : null;
}

/** How many live listings the tidy-up would hide right now. */
export async function countStale(): Promise<number> {
  if (!dbConfigured()) return 0;
  const cutoff = new Date(Date.now() - (ARCHIVE_AFTER_DAYS + 1) * 86_400_000).toISOString().slice(0, 10);
  const r = await call(`opportunities?select=id&published=eq.true&deadline=lt.${cutoff}&limit=1000`, { headers: headers() });
  return r.ok && Array.isArray(r.body) ? r.body.length : 0;
}
