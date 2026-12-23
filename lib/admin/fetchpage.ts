// Downloads one public web page for the "Add from a link" tool. Server only.
// Same safety rules as the link checker: https only, public addresses only, redirects re-checked, size and time limits.
import { assertPublic } from './linkcheck';

const MAX_BYTES = 1_500_000;
const UA = 'Mozilla/5.0 (compatible; OVBot/1.0; +https://www.oppvault.app; hello@oppvault.app)';

export type Page = { ok: true; html: string; finalUrl: string } | { ok: false; error: string };

export async function fetchPage(raw: string): Promise<Page> {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return { ok: false, error: 'That is not a web address. Paste the full link, starting with https://' };
  }
  try {
    for (let hop = 0; hop <= 4; hop++) {
      await assertPublic(url);
      const res = await fetch(url, {
        redirect: 'manual',
        cache: 'no-store',
        signal: AbortSignal.timeout(12000),
        headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5', 'accept-language': 'en' },
      });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        void res.body?.cancel().catch(() => undefined);
        url = new URL(res.headers.get('location') as string, url);
        continue;
      }
      if (res.status === 404 || res.status === 410) return { ok: false, error: 'That page was not found (404). Check the link.' };
      if (res.status === 401 || res.status === 403 || res.status === 429) return { ok: false, error: 'That website refuses automatic reading. Add the listing by hand.' };
      if (!res.ok) return { ok: false, error: `The website answered with an error (${res.status}).` };
      const type = res.headers.get('content-type') ?? '';
      if (!/html|xml/i.test(type)) return { ok: false, error: 'That link is not a web page (it may be a PDF or a file). Add the listing by hand.' };
      const reader = res.body?.getReader();
      if (!reader) return { ok: false, error: 'The page was empty.' };
      const chunks: Uint8Array[] = [];
      let size = 0;
      while (size < MAX_BYTES) {
        const { done, value } = await reader.read();
        if (done || !value) break;
        chunks.push(value);
        size += value.byteLength;
      }
      void reader.cancel().catch(() => undefined);
      const html = new TextDecoder('utf-8', { fatal: false }).decode(Buffer.concat(chunks));
      return { ok: true, html, finalUrl: url.toString() };
    }
    return { ok: false, error: 'The link redirects too many times.' };
  } catch (error) {
    const e = error as { name?: string; message?: string };
    if (e.name === 'TimeoutError' || e.name === 'AbortError') return { ok: false, error: 'The website took too long to answer. Try again.' };
    if (e.message === 'Not an https link') return { ok: false, error: 'Only https:// links can be read.' };
    if (e.message === 'Not a public address' || e.message === 'Unusual port' || e.message === 'Link contains a login') return { ok: false, error: 'That address cannot be read.' };
    return { ok: false, error: 'Could not open that page. Check the link or add the listing by hand.' };
  }
}
