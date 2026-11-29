import { optOut, validUnsubscribe } from '../../../../lib/admin/reminders';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const page = (title: string, body: string, status = 200) =>
  new Response(
    `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title></head><body style="margin:0;background:#f5f9ff;font-family:Arial,Helvetica,sans-serif;color:#1e2350;"><div style="max-width:480px;margin:12vh auto;padding:32px;background:#fff;border-radius:14px;text-align:center;"><h1 style="font-size:22px;color:#04106b;margin:0 0 12px;">${title}</h1><p style="line-height:1.6;margin:0 0 20px;">${body}</p><a href="https://oppvault.app" style="display:inline-block;padding:11px 22px;background:#0332b3;color:#fff;border-radius:999px;text-decoration:none;font-weight:bold;">Back to OppVault</a></div></body></html>`,
    { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } },
  );

/** Turns deadline reminders off for one person. The link is signed, so it only works for the right account. */
export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const u = url.searchParams.get('u') ?? '';
  const t = url.searchParams.get('t') ?? '';
  if (!validUnsubscribe(u, t)) return page('This link is not valid', 'The link may have been copied incompletely. Write to hello@oppvault.app and we will switch reminders off for you.', 400);
  const ok = await optOut(u);
  return ok
    ? page('Reminders are off', 'You will not get deadline reminder emails any more. Your saved listings are still in your account.')
    : page('Something went wrong', 'We could not save that just now. Please try the link again in a minute.', 500);
}

// Mail apps that use one-click unsubscribe send a POST.
export const POST = GET;
