// Deadline reminders: an email to a signed-in visitor when a listing they saved closes within three days.
// Server only. One email per person per run (all their closing listings together), never twice about the
// same listing and deadline, never to people who turned reminders off or marked the listing as applied.
// Until REMINDERS_SEND is "on", a run only sends a "[Test]" sample to the admin inbox and records nothing.

import { createHmac, timingSafeEqual } from 'node:crypto';
import { SITE_URL, TAGLINE } from '../config';
import { daysUntil, formatDate } from '../dates';
import { call, dbConfigured, headers } from './db';
import { esc, EMAIL_LOGO_URL } from './emailTemplate';
import { mailConfigured, notifyAddress, sendOne, sendTest } from './mail';

const NAVY = '#04106b';
const ROYAL = '#0332b3';
const INK = '#1e2350';
const MUTED = '#4f577f';
const GOLD = '#fbb800';
const MAX_PEOPLE_PER_RUN = 80; // stays inside Resend's free daily limit of 100 emails

export type DueItem = { category: string; slug: string; title: string; provider: string; deadline: string };
export type DuePerson = { user_id: string; email: string; items: DueItem[] };
export type ReminderStats = { people: number; listings: number; opted_out: number; sent_total: number };

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T | null> {
  if (!dbConfigured()) return null;
  const r = await call(`rpc/${name}`, { method: 'POST', headers: headers(), body: JSON.stringify(args) });
  return r.ok ? (r.body as T) : null;
}

export const reminderStats = () => rpc<ReminderStats>('reminder_count', { p_days: 3 });

// ---- opt-out links: signed so nobody can switch off someone else's reminders ----
function signature(userId: string): string {
  const secret = process.env.CRON_SECRET?.trim() ?? '';
  return createHmac('sha256', `reminders:${secret}`).update(userId).digest('hex').slice(0, 32);
}

export function unsubscribeUrl(userId: string): string {
  return `${SITE_URL}/api/reminders/unsubscribe?u=${encodeURIComponent(userId)}&t=${signature(userId)}`;
}

export function validUnsubscribe(userId: string, token: string): boolean {
  if (!process.env.CRON_SECRET?.trim() || !/^[0-9a-f-]{36}$/i.test(userId)) return false;
  const a = Buffer.from(signature(userId));
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function optOut(userId: string): Promise<boolean> {
  if (!dbConfigured()) return false;
  const r = await call('rpc/reminder_opt_out', { method: 'POST', headers: headers(), body: JSON.stringify({ p_user: userId }) });
  return r.ok;
}

// ---- the email ----
function when(deadline: string): { short: string; long: string } {
  const d = daysUntil(deadline);
  const short = d === 1 ? 'Closes tomorrow' : `Closes in ${d ?? '?'} days`;
  return { short, long: formatDate(deadline) };
}

export function buildReminder(items: DueItem[], optOutUrl: string): { subject: string; previewText: string; html: string; text: string } {
  const sorted = [...items].sort((a, b) => a.deadline.localeCompare(b.deadline));
  const first = sorted[0];
  const n = sorted.length;
  const subject = n === 1 ? `${when(first.deadline).short}: ${first.title}` : `${n} of your saved listings close within 3 days`;
  const previewText = n === 1 ? `Apply before ${when(first.deadline).long}. Check the official page for the full details.` : `${first.title} closes first, on ${when(first.deadline).long}.`;

  const cards = sorted
    .map((it) => {
      const w = when(it.deadline);
      const link = `${SITE_URL}/${encodeURIComponent(it.category)}/${encodeURIComponent(it.slug)}?src=reminder`;
      return `<tr><td style="padding-bottom:14px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f5f9ff" style="background-color:#f5f9ff;border-radius:12px;"><tr><td style="padding-top:18px;padding-bottom:18px;padding-left:20px;padding-right:20px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${GOLD}" style="background-color:${GOLD};border-radius:999px;padding-top:4px;padding-bottom:4px;padding-left:12px;padding-right:12px;font-family:Arial,Helvetica,sans-serif;font-size:12px;font-weight:bold;color:${NAVY};">${esc(w.short)}</td></tr></table>
<p style="font-family:Arial,Helvetica,sans-serif;font-size:18px;line-height:26px;font-weight:bold;color:${NAVY};margin-top:12px;margin-bottom:2px;">${esc(it.title)}</p>
<p style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:22px;color:${MUTED};margin-top:0;margin-bottom:14px;">${it.provider ? `${esc(it.provider)}, ` : ''}deadline ${esc(w.long)}</p>
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${ROYAL}" style="background-color:${ROYAL};border-radius:999px;"><a href="${esc(link)}" style="display:inline-block;padding-top:11px;padding-bottom:11px;padding-left:22px;padding-right:22px;font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:bold;color:#ffffff;text-decoration:none;">Open the listing</a></td></tr></table>
</td></tr></table></td></tr>`;
    })
    .join('\n');

  const heading = n === 1 ? 'One of your saved listings is closing soon' : `${n} of your saved listings are closing soon`;
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><meta http-equiv="X-UA-Compatible" content="IE=edge"><title>OppVault</title></head>
<body style="margin:0;padding:0;background-color:#f5f9ff;"><div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#ffffff;">${esc(previewText)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f5f9ff" style="background-color:#f5f9ff;"><tr><td align="center" style="padding-top:24px;padding-bottom:24px;padding-left:12px;padding-right:12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background-color:#ffffff;border-radius:14px;">
<tr><td align="left" bgcolor="#ffffff" style="background-color:#ffffff;border-top-left-radius:14px;border-top-right-radius:14px;padding-top:22px;padding-bottom:18px;padding-left:28px;padding-right:28px;"><a href="${esc(SITE_URL)}" style="text-decoration:none;"><img src="${EMAIL_LOGO_URL}" width="168" height="49" alt="OppVault" style="display:block;border:0;width:168px;height:auto;font-family:Arial,Helvetica,sans-serif;font-size:22px;font-weight:bold;color:${ROYAL};"></a></td></tr>
<tr><td bgcolor="${NAVY}" style="background-color:${NAVY};padding-top:26px;padding-bottom:26px;padding-left:28px;padding-right:28px;">
<p style="font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:20px;color:#9fdcfb;margin-top:0;margin-bottom:6px;">Deadline reminder</p>
<p style="font-family:Arial,Helvetica,sans-serif;font-size:24px;line-height:32px;font-weight:bold;color:#ffffff;margin-top:0;margin-bottom:0;">${esc(heading)}</p></td></tr>
<tr><td style="padding-top:24px;padding-bottom:8px;padding-left:28px;padding-right:28px;">
<p style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:26px;color:${INK};margin-top:0;margin-bottom:18px;">You saved ${n === 1 ? 'this one' : 'these'} on OppVault, and the deadline is close. Open the listing, then use the official link to apply before it shuts.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${cards}</table>
<p style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:22px;color:${INK};margin-top:6px;margin-bottom:18px;">Already applied? Open the listing and tap <b>I applied</b>, and we will stop reminding you about it.</p></td></tr>
<tr><td style="padding-top:8px;padding-bottom:28px;padding-left:28px;padding-right:28px;border-top:1px solid #dce6f7;">
<p style="font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:19px;color:${MUTED};margin-top:16px;margin-bottom:0;">${esc(TAGLINE)} You get this because you saved a listing at <a href="${esc(SITE_URL)}" style="color:${MUTED};">oppvault.app</a>. Always check the official source before you apply. Questions? Write to hello@oppvault.app.<br><a href="${esc(optOutUrl)}" style="color:${MUTED};text-decoration:underline;">Turn off deadline reminders</a></p>
</td></tr></table></td></tr></table></body></html>`;

  const text = [
    heading,
    '',
    ...sorted.map((it) => `${it.title}${it.provider ? ` (${it.provider})` : ''}\n${when(it.deadline).short}, deadline ${when(it.deadline).long}\n${SITE_URL}/${it.category}/${it.slug}?src=reminder\n`),
    'Already applied? Tap "I applied" on the listing and we will stop reminding you.',
    '',
    '--',
    `${TAGLINE} Questions? Write to hello@oppvault.app.`,
    `Turn off deadline reminders: ${optOutUrl}`,
  ].join('\n');
  return { subject, previewText, html, text };
}

export type ReminderRun = { mode: 'off' | 'preview' | 'live'; people: number; listings: number; sent: number; failed: number; note?: string };

/** Called by the nightly job. Safe to call twice: claimed rows are never sent again. */
export async function runReminders(): Promise<ReminderRun> {
  const cfg = mailConfigured();
  if (!dbConfigured() || !cfg.ok) return { mode: 'off', people: 0, listings: 0, sent: 0, failed: 0, note: 'Email or the database is not connected.' };
  const due = await rpc<DuePerson[]>('reminder_due', { p_days: 3, p_limit: MAX_PEOPLE_PER_RUN });
  if (!due || due.length === 0) return { mode: process.env.REMINDERS_SEND?.trim().toLowerCase() === 'on' ? 'live' : 'preview', people: 0, listings: 0, sent: 0, failed: 0 };
  const listings = due.reduce((n, p) => n + p.items.length, 0);

  if (process.env.REMINDERS_SEND?.trim().toLowerCase() !== 'on') {
    const sample = buildReminder(due[0].items, unsubscribeUrl(due[0].user_id));
    await sendTest(notifyAddress(), `${sample.subject} (sample of ${due.length} reminders waiting)`, sample.html, sample.text);
    return { mode: 'preview', people: due.length, listings, sent: 0, failed: 0 };
  }

  let sent = 0;
  let failed = 0;
  for (const person of due) {
    const claimed = await rpc<number>('reminder_claim', { p_user: person.user_id, p_items: person.items });
    if (!claimed) continue; // someone else already sent these
    const mail = buildReminder(person.items, unsubscribeUrl(person.user_id));
    try {
      await sendOne({ to: person.email, subject: mail.subject, html: mail.html, text: mail.text, unsubscribeUrl: unsubscribeUrl(person.user_id) });
      sent += 1;
    } catch (err) {
      failed += 1;
      console.error(`[reminders] send failed: ${err instanceof Error ? err.message : 'unknown'}`);
      await rpc('reminder_release', { p_user: person.user_id, p_items: person.items }); // try again tomorrow
    }
    await new Promise((r) => setTimeout(r, 600)); // Resend allows about 2 emails a second
  }
  return { mode: 'live', people: due.length, listings, sent, failed };
}
