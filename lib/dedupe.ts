// Decides whether two listings are the same opportunity, using facts that survive rewording:
// the official apply link, the organisation, the programme name and the deadline. It never compares descriptions.
// No imports on purpose, so it can run anywhere (server, scripts, tests).

export type Facts = { title: string; org?: string | null; url?: string | null; deadline?: string | null; category?: string | null };
export type Match = 'same' | 'maybe' | 'different';

const TRACKING = /^(utm_|fbclid|gclid|mc_|ref$|source$|igshid|trk)/i;
// Pages that are the same on every programme of a host; matching on them proves nothing.
const GENERIC_PATH = /^\/?(index\.(html?|php)|home|en|apply|scholarships?|fellowships?|grants?|internships?|careers?|jobs?|opportunities)?\/?$/i;

/** host + path without www, scheme, tracking tags, fragments or trailing slash. Empty when the link says nothing specific. */
export function normUrl(raw?: string | null): string {
  if (!raw) return '';
  try {
    const u = new URL(raw.trim());
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const path = u.pathname.replace(/\/+$/, '').toLowerCase();
    if (GENERIC_PATH.test(path) && !u.search) return '';
    const keep = [...u.searchParams.entries()].filter(([k]) => !TRACKING.test(k)).sort(([a], [b]) => a.localeCompare(b));
    const q = keep.length ? '?' + keep.map(([k, v]) => `${k}=${v}`).join('&') : '';
    return `${host}${path}${q}`;
  } catch {
    return '';
  }
}

const FILLER = new Set(['the', 'of', 'for', 'and', 'in', 'to', 'a', 'an', 'at', 'on', 'with', 'by', 'from', 'program', 'programme', 'applications', 'application', 'call', 'open', 'now', 'apply', 'fully', 'funded', 'international', 'students', 'student', 'scholarship', 'scholarships', 'fellowship', 'fellowships', 'grant', 'grants', 'internship', 'internships', 'award', 'awards']);

const norm = (t: string): string =>
  t.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();

/** The programme's identity: significant words only, years and cycle numbers removed. */
export function coreWords(t: string): Set<string> {
  return new Set(norm(t).split(' ').filter((w) => w.length > 1 && !FILLER.has(w) && !/^(19|20)\d\d$/.test(w) && !/^\d{1,2}(st|nd|rd|th)$/.test(w)));
}

export function overlap(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let both = 0;
  for (const w of a) if (b.has(w)) both++;
  return both / (a.size + b.size - both); // Jaccard
}

const orgKey = (o?: string | null): string => (o ? [...coreWords(o)].sort().join(' ') : '');

export function compare(a: Facts, b: Facts): Match {
  if (a.category && b.category && a.category !== b.category) return 'different';
  const ua = normUrl(a.url);
  const ub = normUrl(b.url);
  if (ua && ua === ub) return 'same';

  const ca = coreWords(a.title);
  const cb = coreWords(b.title);
  const sim = overlap(ca, cb);
  const sameDeadline = Boolean(a.deadline && b.deadline && a.deadline === b.deadline);
  const sameOrg = Boolean(orgKey(a.org) && orgKey(a.org) === orgKey(b.org));
  const sameHost = Boolean(ua && ub && ua.split('/')[0] === ub.split('/')[0]);

  if (sim >= 0.95) return a.deadline && b.deadline && !sameDeadline && sameYearGap(a.deadline, b.deadline) ? 'maybe' : 'same';
  if (sim >= 0.75 && (sameDeadline || sameOrg || sameHost)) return 'same';
  if (sim >= 0.6 && (sameDeadline || sameHost)) return 'maybe';
  if (sim >= 0.8) return 'maybe';
  return 'different';
}

// Same programme but a different cycle (deadline a year or more apart) is a new listing, not a duplicate.
function sameYearGap(x: string, y: string): boolean {
  return Math.abs(Date.parse(x) - Date.parse(y)) > 200 * 86400000;
}
