// Reads the details of an opportunity out of a web page. Pure text work, no network and no imports,
// so it can be tested on its own. It only fills what the page actually says; anything it cannot find is left empty.

export type Extracted = {
  category: string;
  title: string;
  link: string;
  provider: string;
  summary: string;
  description: string;
  location: string;
  level: string;
  funding: string;
  deadline: string;
  eligibility: string;
  benefits: string;
  how_to_apply: string;
  image_url: string;
};

export type ExtractResult = { values: Extracted; found: string[]; missing: string[]; thin: boolean };

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

function decode(s: string): string {
  return s
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;|&rsquo;|&lsquo;/g, "'")
    .replace(/&ndash;|&mdash;|&#8211;|&#8212;/g, '-')
    .replace(/&#(\d+);/g, (_, n: string) => {
      const c = Number(n);
      return c > 31 && c < 65536 ? String.fromCharCode(c) : ' ';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => {
      const c = parseInt(n, 16);
      return c > 31 && c < 65536 ? String.fromCharCode(c) : ' ';
    });
}

const tidy = (s: string) => decode(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').replace(/[ \t ]+/g, ' ').trim();

function metaContent(html: string, key: string): string {
  const tags = html.match(/<meta\b[^>]*>/gi) ?? [];
  for (const tag of tags) {
    const name = /(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase();
    if (name === key) {
      const c = /content\s*=\s*"([^"]*)"|content\s*=\s*'([^']*)'/i.exec(tag);
      const v = c?.[1] ?? c?.[2] ?? '';
      if (v.trim()) return tidy(v);
    }
  }
  return '';
}

type Json = Record<string, unknown>;

function jsonLd(html: string): Json[] {
  const out: Json[] = [];
  const re = /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    try {
      const walk = (node: unknown) => {
        if (Array.isArray(node)) node.forEach(walk);
        else if (node && typeof node === 'object') {
          out.push(node as Json);
          const g = (node as Json)['@graph'];
          if (g) walk(g);
        }
      };
      walk(JSON.parse(m[1].trim()));
    } catch {
      /* ignore broken blocks */
    }
  }
  return out;
}

const str = (v: unknown): string => (typeof v === 'string' ? tidy(v) : '');
function nameOf(v: unknown): string {
  if (Array.isArray(v)) return nameOf(v[0]);
  if (v && typeof v === 'object') return str((v as Json).name);
  return str(v);
}

function placeOf(v: unknown): string {
  if (Array.isArray(v)) return placeOf(v[0]);
  if (!v || typeof v !== 'object') return str(v);
  const o = v as Json;
  const addr = o.address as Json | string | undefined;
  const bits =
    typeof addr === 'object' && addr
      ? [str(addr.addressLocality), str(addr.addressRegion), str(addr.addressCountry)]
      : [typeof addr === 'string' ? tidy(addr) : ''];
  return [str(o.name), ...bits].filter(Boolean).join(', ');
}

function absolute(src: string, base: string): string {
  try {
    const u = new URL(src, base);
    return u.protocol === 'https:' ? u.toString() : '';
  } catch {
    return '';
  }
}

function plainText(html: string): string {
  let h = html.replace(/<(script|style|noscript|svg|nav|footer|header|form|iframe|template)\b[\s\S]*?<\/\1>/gi, ' ');
  h = h.replace(/<!--[\s\S]*?-->/g, ' ');
  h = h.replace(/<\/?(p|div|section|article|li|ul|ol|h[1-6]|br|tr|table|blockquote|main|aside)\b[^>]*>/gi, '\n');
  h = h.replace(/<[^>]+>/g, ' ');
  return decode(h)
    .split('\n')
    .map((l) => l.replace(/[ \t ]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

function iso(y: number, mi: number, d: number): string {
  if (mi < 0 || mi > 11 || d < 1 || d > 31 || y < 2000 || y > 2100) return '';
  const t = new Date(Date.UTC(y, mi, d));
  if (t.getUTCMonth() !== mi) return '';
  return t.toISOString().slice(0, 10);
}

/** First date found in a piece of text, as 2026-11-30. */
export function findDate(text: string): string {
  const monthRe = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
  let m = new RegExp(`(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:of\\s+)?${monthRe}\\.?,?\\s+(\\d{4})`, 'i').exec(text);
  if (m) return iso(Number(m[3]), MONTHS.findIndex((x) => x.startsWith(m![2].slice(0, 3).toLowerCase())), Number(m[1]));
  m = new RegExp(`${monthRe}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})`, 'i').exec(text);
  if (m) return iso(Number(m[3]), MONTHS.findIndex((x) => x.startsWith(m![1].slice(0, 3).toLowerCase())), Number(m[2]));
  m = /(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (m) return iso(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(text);
  if (m) return Number(m[1]) > 12 ? iso(Number(m[3]), Number(m[2]) - 1, Number(m[1])) : iso(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  return '';
}

const DEADLINE_WORDS = /(deadline|apply by|apply before|applications? (?:close|closes|closing|due|end)|closing date|closes? on|last date|submit(?:ted)? by|due date|register by|registration (?:closes|deadline))/i;

function findDeadline(text: string): string {
  const lines = text.split('\n');
  for (const line of lines) {
    const w = DEADLINE_WORDS.exec(line);
    if (!w) continue;
    const d = findDate(line.slice(w.index, w.index + 160));
    if (d) return d;
  }
  // The date can sit on the next line after a "Deadline" label.
  for (let i = 0; i < lines.length - 1; i++) {
    if (lines[i].length < 40 && DEADLINE_WORDS.test(lines[i])) {
      const d = findDate(lines[i + 1]);
      if (d) return d;
    }
  }
  return '';
}

function section(lines: string[], heading: RegExp, stop: RegExp, max = 8): string {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/[:\s]+$/, '');
    if (line.length > 60 || !heading.test(line)) continue;
    const items: string[] = [];
    for (let j = i + 1; j < lines.length && items.length < max; j++) {
      const l = lines[j].replace(/^[-*•●✓✔\s]+/, '').trim();
      if (!l) continue;
      if (l.length <= 60 && !/[.,;]$/.test(l) && stop.test(l.replace(/[:\s]+$/, ''))) break;
      if (l.length > 220 || l.length < 4) continue;
      items.push(l);
    }
    if (items.length) return items.join(' | ').slice(0, 1200);
  }
  return '';
}

const ELIG = /^(eligibility|eligibility criteria|who (?:can|may) apply|who is eligible|requirements|selection criteria|criteria|am i eligible|qualifications)$/i;
const BENE = /^(benefits|what you(?:'|’)?ll get|what you get|what we offer|what is offered|award|the award|what the (?:scholarship|fellowship|programme|program|grant) (?:covers|includes|offers)|coverage|value of (?:the )?award)$/i;
const HOW = /^(how to apply|application process|how do i apply|application procedure|how to register|to apply)$/i;
const ANY_HEAD = /^(eligibility|eligibility criteria|who (?:can|may) apply|who is eligible|requirements|selection criteria|criteria|benefits|what you(?:'|’)?ll get|what you get|what we offer|what is offered|award|how to apply|application process|how do i apply|application procedure|deadline|dates|about|overview|description|faq|frequently asked questions|contact|share|related|more|apply now|documents required|required documents|selection process|timeline)$/i;

function guessCategory(hay: string): string {
  const score = (re: RegExp) => (hay.match(re) ?? []).length;
  const s: Record<string, number> = {
    scholarships: score(/scholarship|bursary|tuition waiver/gi) * 2,
    fellowships: score(/fellowship|fellows?\b|mentorship programme|leadership programme/gi) * 2,
    internships: score(/internship|intern\b|industrial training|attachment|trainee|apprentice/gi) * 2,
    grants: score(/\bgrants?\b|seed funding|funding call|call for proposals/gi) * 2,
    courses: score(/\bcourses?\b|bootcamp|certificate|training programme|masterclass|learn /gi),
    events: score(/conference|summit|webinar|workshop|hackathon|competition|forum|symposium|\bevent\b/gi),
    'student-offers': score(/student discount|student plan|student offer|education pricing|free for students/gi) * 3,
  };
  let best = 'scholarships';
  let top = 0;
  for (const [k, v] of Object.entries(s)) if (v > top) {
    best = k;
    top = v;
  }
  return best;
}

function guessLevel(hay: string): string {
  const out: string[] = [];
  if (/undergraduate|bachelor|first degree|\bb\.?sc\b/i.test(hay)) out.push('Undergraduate');
  if (/postgraduate|master'?s|\bm\.?sc\b|\bmba\b/i.test(hay)) out.push('Postgraduate');
  if (/\bph\.?d\b|doctoral|doctorate/i.test(hay)) out.push('PhD');
  if (/high school|secondary school/i.test(hay)) out.push('Secondary school');
  return out.join(', ');
}

function guessFunding(hay: string, category: string): string {
  if (/fully[- ]funded|full scholarship|all expenses paid/i.test(hay)) return 'Fully funded';
  if (/partial(?:ly)?[- ]funded|partial scholarship/i.test(hay)) return 'Partially funded';
  if (/tuition (?:only|waiver)/i.test(hay)) return 'Tuition only';
  if ((category === 'courses' || category === 'events') && /\bfree\b|no cost|free of charge/i.test(hay)) return 'Free';
  return '';
}

export function extractListing(html: string, pageUrl: string): ExtractResult {
  const ld = jsonLd(html);
  const pick = (re: RegExp) => ld.find((n) => re.test([n['@type']].flat().join(' ')));
  const main = pick(/Event|Course|JobPosting|MonetaryGrant|Scholarship|EducationalOccupationalProgram|FundingScheme|Offer/i);

  const siteName = metaContent(html, 'og:site_name');
  let title = metaContent(html, 'og:title') || str(main?.name) || tidy(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '') || tidy(/<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1]?.replace(/<[^>]+>/g, ' ') ?? '');
  if (siteName) title = title.replace(new RegExp(`\\s*[|\\-–:]\\s*${siteName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i'), '');
  title = title.slice(0, 200);

  const text = plainText(html);
  const lines = text.split('\n');
  const host = (() => {
    try {
      return new URL(pageUrl).hostname.replace(/^www\./, '');
    } catch {
      return '';
    }
  })();

  const summary = (metaContent(html, 'og:description') || metaContent(html, 'description') || str(main?.description)).slice(0, 400);
  const paragraphs = lines.filter((l) => l.length > 90).slice(0, 6);
  const description = paragraphs.join('\n\n').slice(0, 3000);

  const hay = `${title} ${summary} ${host} ${pageUrl} ${text.slice(0, 6000)}`;
  const category = guessCategory(`${title} ${summary} ${pageUrl}`.concat(' ', text.slice(0, 2500)));

  const ldDeadline = str(main?.validThrough) || str(main?.applicationDeadline) || str(main?.endDate);
  const deadline = findDeadline(text) || (ldDeadline ? findDate(ldDeadline) : '');

  const provider = nameOf(main?.organizer) || nameOf(main?.hiringOrganization) || nameOf(main?.provider) || nameOf(main?.funder) || siteName || host;
  const location = placeOf(main?.location) || (/(?:^|\n)(?:location|venue|where)\s*:\s*(.{3,80})/i.exec(text)?.[1] ?? '').trim();

  const imageRaw = metaContent(html, 'og:image') || metaContent(html, 'twitter:image') || (typeof main?.image === 'string' ? main.image : '');

  const values: Extracted = {
    category,
    title,
    link: pageUrl,
    provider: provider.slice(0, 120),
    summary,
    description,
    location: location.slice(0, 120),
    level: guessLevel(hay),
    funding: guessFunding(hay, category),
    deadline,
    eligibility: section(lines, ELIG, ANY_HEAD),
    benefits: section(lines, BENE, ANY_HEAD),
    how_to_apply: section(lines, HOW, ANY_HEAD),
    image_url: imageRaw ? absolute(imageRaw, pageUrl) : '',
  };

  const labels: [keyof Extracted, string][] = [
    ['title', 'Title'], ['provider', 'Provider'], ['summary', 'Summary'], ['description', 'Description'], ['deadline', 'Deadline'],
    ['location', 'Location'], ['level', 'Level'], ['funding', 'Funding'], ['eligibility', 'Eligibility'], ['benefits', 'Benefits'],
    ['how_to_apply', 'How to apply'], ['image_url', 'Image'],
  ];
  const found = labels.filter(([k]) => values[k]).map(([, l]) => l);
  const missing = labels.filter(([k]) => !values[k]).map(([, l]) => l);
  return { values, found, missing, thin: text.length < 400 };
}
