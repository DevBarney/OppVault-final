import { formatDate, formatLongDate } from './dates';

const DATE_WORDS: Record<string, string> = {
  events: 'Date:',
  courses: 'Enrol by',
  'student-offers': 'Offer ends',
};

const LIMITED_LINES = [
  'Free offers like this can end without warning. Open it now, and if the price shows Free, enrol before it is gone.',
  'Free for a limited time. Tap the link and check the price says Free, then enrol straight away.',
  'Free Udemy offers do not last. Check the price now and grab it while it is still free.',
];

/** A small number from the address, so each course keeps the same wording every time it is shared. */
function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

/** WhatsApp turns *text* into bold, so a stray asterisk in a title would break the layout. */
const plain = (s: string) => s.replace(/\*/g, '').replace(/\s+/g, ' ').trim();

/**
 * The text a visitor shares to WhatsApp:
 *
 * *Title:*
 *
 * One-line summary
 *
 * Apply by November 30, 2026 (30 Nov 2026).
 *
 * *Details on OppVault:*
 * https://www.oppvault.app/...
 *
 * *Join our WhatsApp group:*
 * https://www.oppvault.app/join?src=share
 *
 * The date line is left out for rolling listings and for dates that have passed.
 */
export function whatsappMessage(o: { category: string; title: string; summary: string; deadline: string | null; upcoming: boolean; url: string; funding?: string | null; coupon?: string | null }): string {
  const title = plain(o.title).replace(/[:\s]+$/, '');
  // Some imported listings have a whole description in the summary; keep the share to a short, clean teaser.
  const full = plain(o.summary);
  const summary = full.length <= 220 ? full : `${full.slice(0, 220).replace(/\s+\S*$/, '').replace(/[,;:.\s]+$/, '')}...`;
  // A free course is the whole point of the share, so it leads the message and cannot be missed.
  const cost = (o.funding ?? '').trim().toLowerCase();
  const code = plain(o.coupon ?? '');
  // A coupon course is free only while its code works, and codes can stop working without notice, so the message says so.
  const coupon = o.category === 'courses' && code !== '';
  const free = o.category === 'courses' && cost === 'free';
  const audit = o.category === 'courses' && cost === 'free to audit';
  // A course listed as free but with no code: free offers on Udemy end without warning, so the message pushes people to act
  // now and asks them to check the price on the course page, which keeps it honest if the offer has ended.
  const limited = o.category === 'courses' && !coupon && !free && !audit && cost.startsWith('free');
  const head = coupon ? '🔥 *FREE WITH COUPON*' : limited ? "⏳ *GRAB IT WHILE IT'S FREE*" : free ? '🆓 *FREE COURSE*' : audit ? '🆓 *FREE TO AUDIT*' : '';
  const parts = [head ? `${head}\n*${title}:*` : `*${title}:*`];
  if (summary && summary.toLowerCase() !== title.toLowerCase()) parts.push(summary);
  if (o.deadline && o.upcoming) {
    const word = coupon ? 'Coupon ends' : (DATE_WORDS[o.category] ?? 'Apply by');
    const long = formatLongDate(o.deadline);
    if (long) parts.push(`${word} ${long} (${formatDate(o.deadline)}).`);
  }
  if (coupon) parts.push(`*Coupon code:* ${code}\nCoupons can expire without warning, so grab it now before it stops working.`);
  else if (limited) parts.push(LIMITED_LINES[hash(o.url) % LIMITED_LINES.length]);
  else if (free) parts.push('No payment needed to enrol.');
  parts.push(`*Details on OppVault:*\n${o.url}`);
  // Every shared message carries the group link, so people who receive it can join. The open is counted as "share".
  try {
    parts.push(`*Join our WhatsApp group:*\n${new URL(o.url).origin}/join?src=share`);
  } catch {
    /* an odd address: send the message without the group line */
  }
  return parts.join('\n\n');
}
