import { revalidatePath } from 'next/cache';
import { sameOrigin, sessionFromRequest } from '../../../../lib/admin/auth';
import { dbConfigured } from '../../../../lib/admin/db';
import { json } from '../../../../lib/admin/http';
import { archiveClosed } from '../../../../lib/admin/board';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** "Tidy up now": hides listings that closed more than 14 days ago. Owner only. */
export async function POST(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return json({ ok: false, error: 'Request not allowed.' }, 403);
  const session = sessionFromRequest(request);
  if (!session || session.role !== 'owner') return json({ ok: false, error: 'Please sign in again.' }, 401);
  if (!dbConfigured()) return json({ ok: false, error: 'The database connection is not set up yet.' }, 503);
  const hidden = await archiveClosed();
  if (hidden === null) return json({ ok: false, error: 'The tidy-up did not run.' }, 500);
  revalidatePath('/', 'layout');
  return json({ ok: true, hidden });
}
