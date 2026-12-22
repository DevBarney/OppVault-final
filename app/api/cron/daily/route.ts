import { timingSafeEqual } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { archiveClosed } from '../../../../lib/admin/board';
import { dbConfigured } from '../../../../lib/admin/db';
import { runCollect } from '../../../../lib/admin/collect';
import { runCoursonSync } from '../../../../lib/admin/courson';
import { runBatch } from '../../../../lib/admin/linkcheck';
import { runReminders } from '../../../../lib/admin/reminders';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const reply = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

function authorised(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const given = Buffer.from(request.headers.get('authorization') ?? '');
  const want = Buffer.from(`Bearer ${secret}`);
  return given.length === want.length && timingSafeEqual(given, want);
}

/** Every night: hide listings that closed over two weeks ago, send deadline reminders, then refresh course ratings, then check the oldest-checked links. */
export async function GET(request: Request): Promise<Response> {
  if (!process.env.CRON_SECRET?.trim()) return reply({ ok: false, error: 'CRON_SECRET is not set.' }, 503);
  if (!authorised(request)) return reply({ ok: false, error: 'Not allowed.' }, 401);
  if (!dbConfigured()) return reply({ ok: false, error: 'The database is not connected.' }, 503);
  const hidden = await archiveClosed();
  const reminders = await runReminders().catch((err) => ({ mode: 'off', error: err instanceof Error ? err.message : 'failed' }));
  const courson = await runCoursonSync(20000).catch((err) => ({ ok: false, error: err instanceof Error ? err.message : 'failed' }));
  const collect = await runCollect(12000).catch((err) => ({ ok: false, error: err instanceof Error ? err.message : 'failed' }));
  const links = await runBatch(400, 9000);
  revalidatePath('/', 'layout');
  return reply({ ok: true, hidden, reminders, courson, collect, links });
}
