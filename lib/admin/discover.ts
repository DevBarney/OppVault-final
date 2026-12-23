// Finds the provider's own page for an opportunity without any paid service, and reads it.
// Step 1: follow the outbound "official site / apply" links on the pasted page.
// Step 2 (only if step 1 finds nothing): a plain web search for the title.
// Everything found is a suggestion; the owner checks the form before saving.

import { extractListing, type Extracted } from './extract';
import { fetchPage } from './fetchpage';

type Candidate = { url: string; score: number };
export type Discovery = { values: Partial<Extracted>; sources: { title: string; url: string }[]; notes: string; used: boolean };

const SKIP_HOSTS = /(^|\.)(facebook|fb|twitter|x|linkedin|instagram|whatsapp|wa|t|telegram|youtube|youtu|tiktok|pinterest|reddit|google|bing|yahoo|duckduckgo|wikipedia|wordpress|wp|gravatar|gstatic|googleapis|cloudflare|bit|goo|tinyurl|medium|quora|amazon|apple|play\.google|paypal|mailchimp|eventbrite|addthis|sharethis|disqus)\.(com|me|be|co|net|org|gl|ly|link)$/i;
const AGGREGATORS = /(opportunitydesk|scholarshipregion|afterschoolafrica|scholars4dev|fellowshipregion|opportunitiesforafricans|youthop|scholarshipposition|scholarshipsads|opportunitiescorners|scholarshipportal|scholarship-positions|studyportals|mastersportal|bachelorsportal|findaphd|jobberman|myjobmag|ngscholars|fellowshipsandgrants|opportunitiesforyouth|globalscholarships|internshipsinafrica|scholarshipdb|schoolandtravel|educationusa|topuniversities|collegedunia|scholarshiproar|pakistanscholarships)\./i;
const GOOD_TEXT = /(official (web)?(site|page|portal|link)|apply (now|here|online|today|via|at|on)|application (portal|link|form|page)|start (your )?application|visit (the )?(official|website|site)|learn more|more (information|details|info)|click here|website|read more)/i;
const GOOD_PATH = /(apply|application|scholarship|fellowship|internship|grant|programme|program|opportunit|careers?|call|portal)/i;
const BAD_FILE = /\.(jpg|jpeg|png|gif|webp|svg|css|js|ico|xml|rss|zip|doc|docx|xls|xlsx|ppt|pptx|mp4|mp3)(\?|$)/i;

function registrable(host: string): string {
  const p = host.replace(/^www\./, '').split('.');
  return p.slice(-2).join('.');
}

const words = (s: string): string[] => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w.length > 3 && !/^(scholarship|fellowship|program|programme|apply|applications?|open|class|call|fully|funded|2026|2027|2028|nigerian|undergraduates?|students?|international)$/.test(w));

export function candidatesFromPage(html: string, pageUrl: string, title: string, provider: string): Candidate[] {
  let base: URL;
  try {
    base = new URL(pageUrl);
  } catch {
    return [];
  }
  const own = registrable(base.hostname);
  const hint = new Set([...words(title), ...words(provider)]);
  const seen = new Map<string, Candidate>();
  const re = /<a\b[^>]*?href\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  let n = 0;
  while ((m = re.exec(html)) && n++ < 1500) {
    let u: URL;
    try {
      u = new URL((m[1] ?? m[2] ?? '').trim(), base);
    } catch {
      continue;
    }
    if (u.protocol !== 'https:' || BAD_FILE.test(u.pathname)) continue;
    if (registrable(u.hostname) === own || SKIP_HOSTS.test(u.hostname) || AGGREGATORS.test(u.hostname + '.')) continue;
    const text = m[3].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
    let score = 0;
    if (GOOD_TEXT.test(text)) score += 3;
    if (GOOD_PATH.test(u.pathname + u.search)) score += 1;
    const hostWords = u.hostname.toLowerCase().replace(/[^a-z0-9]+/g, ' ');
    for (const w of hint) if (hostWords.includes(w)) score += 3;
    if (u.pathname.length > 1) score += 1;
    if (score < 3) continue;
    u.hash = '';
    const key = u.toString();
    const prev = seen.get(key);
    if (!prev || prev.score < score) seen.set(key, { url: key, score });
  }
  return [...seen.values()].sort((a, b) => b.score - a.score).slice(0, 3);
}

async function searchCandidates(query: string, pageUrl: string): Promise<Candidate[]> {
  try {
    const res = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
      signal: AbortSignal.timeout(8000),
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; OVBot/1.0; +https://www.oppvault.app; hello@oppvault.app)', accept: 'text/html' },
    });
    if (!res.ok) return [];
    const html = (await res.text()).slice(0, 400_000);
    const own = registrable(new URL(pageUrl).hostname);
    const out: Candidate[] = [];
    const re = /class="result__a"[^>]*href="([^"]+)"/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(html)) && out.length < 4) {
      let target = m[1].replace(/&amp;/g, '&');
      const wrapped = /[?&]uddg=([^&]+)/.exec(target);
      if (wrapped) target = decodeURIComponent(wrapped[1]);
      try {
        const u = new URL(target, 'https://duckduckgo.com');
        if (u.protocol !== 'https:' || registrable(u.hostname) === own || SKIP_HOSTS.test(u.hostname) || AGGREGATORS.test(u.hostname + '.') || BAD_FILE.test(u.pathname)) continue;
        out.push({ url: u.toString(), score: 5 - out.length });
      } catch {
        /* skip */
      }
    }
    return out.slice(0, 3);
  } catch {
    return [];
  }
}

const OVERRIDE: (keyof Extracted)[] = ['deadline', 'eligibility', 'benefits', 'how_to_apply', 'funding', 'level', 'location', 'provider', 'image_url'];

export async function discover(pageUrl: string, html: string, base: Extracted): Promise<Discovery> {
  let cands = candidatesFromPage(html, pageUrl, base.title, base.provider);
  if (cands.length < 2) {
    const more = await searchCandidates(`${base.title} official ${base.provider && base.provider !== new URL(pageUrl).hostname.replace(/^www\./, '') ? base.provider : ''} apply`.trim(), pageUrl);
    const have = new Set(cands.map((c) => c.url));
    cands = [...cands, ...more.filter((c) => !have.has(c.url))].slice(0, 3);
  }
  if (cands.length === 0) return { values: {}, sources: [], notes: '', used: false };

  const read = await Promise.all(
    cands.map(async (c) => {
      const p = await fetchPage(c.url);
      if (!p.ok) return null;
      const r = extractListing(p.html, p.finalUrl);
      return { url: p.finalUrl, r, score: r.found.length };
    }),
  );
  const good = read.filter((x): x is NonNullable<typeof x> => Boolean(x) && (x as { score: number }).score >= 4 && !(x as { r: { thin: boolean } }).r.thin).sort((a, b) => b.score - a.score);
  if (good.length === 0) return { values: {}, sources: [], notes: '', used: false };

  const best = good[0];
  const values: Partial<Extracted> = { link: best.url };
  for (const k of OVERRIDE) {
    const v = best.r.values[k];
    if (v) values[k] = v;
  }
  // The official page usually has the longer, cleaner description; keep the pasted one if it is already long.
  if (best.r.values.description && best.r.values.description.length > base.description.length) values.description = best.r.values.description;
  if (!base.summary && best.r.values.summary) values.summary = best.r.values.summary;

  const notes: string[] = [];
  if (base.deadline && best.r.values.deadline && base.deadline !== best.r.values.deadline) {
    notes.push(`The pasted page says the deadline is ${base.deadline} but the official page says ${best.r.values.deadline}. The official date is filled in.`);
  }
  return {
    values,
    sources: good.slice(0, 3).map((g) => ({ title: g.r.values.title || g.url, url: g.url })),
    notes: notes.join(' '),
    used: true,
  };
}
