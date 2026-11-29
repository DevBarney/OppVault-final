// Researches an opportunity on the web with Claude (web search), starting from a page the owner pasted.
// Needs ANTHROPIC_API_KEY on the server. Without it the tool falls back to reading the page only.
// The answer is only a suggestion: the owner reviews every field before anything is saved.

import { CATEGORIES } from '../categories';
import type { Extracted } from './extract';

const MODEL = 'claude-sonnet-5-5';
const API = 'https://api.anthropic.com/v1/messages';

export const researchAvailable = (): boolean => Boolean(process.env.ANTHROPIC_API_KEY?.trim());

export type Researched = { values: Partial<Extracted>; sources: { title: string; url: string }[]; notes: string };

const FIELDS = ['category', 'title', 'official_link', 'provider', 'summary', 'description', 'location', 'level', 'funding', 'deadline', 'eligibility', 'benefits', 'how_to_apply', 'image_url'] as const;

function prompt(pageUrl: string, page: Partial<Extracted>, today: string): string {
  return [
    `Today is ${today}. A site owner found an opportunity for students and young professionals at this page: ${pageUrl}`,
    'What the page itself says (may be incomplete or from an aggregator site):',
    JSON.stringify(page).slice(0, 6000),
    '',
    'Research this opportunity on the web. Find the PROVIDER\'S OFFICIAL page and use it to confirm: the exact title, who runs it, the deadline, who can apply, what it offers (funding, benefits), where it applies to, and how to apply.',
    'Rules:',
    '- Use only facts you found in sources. If you cannot find or confirm a field, return an empty string for it. Never guess or invent.',
    '- deadline must be YYYY-MM-DD, or empty if rolling or unknown. If the call has already closed, still give the deadline you found and say so in notes.',
    `- category must be one of: ${CATEGORIES.map((c) => c.slug).join(', ')}.`,
    '- official_link must be the provider\'s own application or information page (https). If you only found the pasted page, return that.',
    '- eligibility, benefits and how_to_apply: short items separated by " | ".',
    '- summary: one plain sentence, under 300 characters. description: 2 to 4 short paragraphs of plain text.',
    '- notes: one or two sentences telling the owner what to double check (for example conflicting dates).',
    '- Plain text only, no markdown, no em dashes.',
    '',
    `Finish with one JSON object in a \`\`\`json block with exactly these keys: ${FIELDS.join(', ')}, notes.`,
  ].join('\n');
}

type Block = { type: string; text?: string; citations?: { url?: string; title?: string }[]; content?: unknown };
type ApiReply = { content?: Block[]; stop_reason?: string; error?: { message?: string } };

async function call(messages: unknown[]): Promise<ApiReply> {
  const res = await fetch(API, {
    method: 'POST',
    signal: AbortSignal.timeout(50000),
    headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY as string, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 3000,
      messages,
      tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 5 }],
    }),
  });
  const data = (await res.json().catch(() => ({}))) as ApiReply;
  if (!res.ok) throw new Error(data.error?.message ?? `The research service answered ${res.status}`);
  return data;
}

const s = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').replace(/\u2014/g, '-').trim().slice(0, max) : '');
const https = (v: unknown): string => {
  const t = s(v, 600);
  return /^https:\/\/\S+$/i.test(t) ? t : '';
};

export async function research(pageUrl: string, page: Partial<Extracted>): Promise<Researched> {
  const today = new Date().toISOString().slice(0, 10);
  const messages: unknown[] = [{ role: 'user', content: prompt(pageUrl, page, today) }];
  let reply = await call(messages);
  for (let i = 0; i < 3 && reply.stop_reason === 'pause_turn'; i++) {
    messages.push({ role: 'assistant', content: reply.content });
    reply = await call(messages);
  }
  const blocks = reply.content ?? [];
  const text = blocks.filter((b) => b.type === 'text').map((b) => b.text ?? '').join('\n');
  const seen = new Set<string>();
  const sources: { title: string; url: string }[] = [];
  for (const b of blocks) for (const c of b.citations ?? []) if (c.url && /^https:\/\//.test(c.url) && !seen.has(c.url)) {
    seen.add(c.url);
    sources.push({ title: s(c.title, 120) || c.url, url: c.url });
  }
  const m = /```json\s*([\s\S]*?)```/i.exec(text) ?? /(\{[\s\S]*\})\s*$/.exec(text);
  let j: Record<string, unknown> = {};
  try {
    j = JSON.parse(m?.[1] ?? '{}') as Record<string, unknown>;
  } catch {
    throw new Error('The research came back in a form I could not read. Try again.');
  }
  const cat = CATEGORIES.find((c) => c.slug === s(j.category, 40))?.slug;
  const deadline = /^\d{4}-\d{2}-\d{2}$/.test(s(j.deadline, 12)) ? s(j.deadline, 12) : '';
  const values: Partial<Extracted> = {
    ...(cat ? { category: cat } : {}),
    title: s(j.title, 200),
    link: https(j.official_link),
    provider: s(j.provider, 120),
    summary: s(j.summary, 400),
    description: s(j.description, 3000),
    location: s(j.location, 120),
    level: s(j.level, 80),
    funding: s(j.funding, 120),
    deadline,
    eligibility: s(j.eligibility, 1200),
    benefits: s(j.benefits, 1200),
    how_to_apply: s(j.how_to_apply, 1200),
    image_url: https(j.image_url),
  };
  return { values, sources: sources.slice(0, 8), notes: s(j.notes, 500) };
}
