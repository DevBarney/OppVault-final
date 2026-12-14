// Searches free-to-read books. Server only. Results are kept for a day, and every request says who we are,
// which is what the service asks for in return for a higher request limit.

export type FreeBook = { key: string; title: string; authors: string; year: number | null; cover: string | null; url: string };

const UA = 'OppVault (hello@oppvault.app)';

export async function searchFreeBooks(query: string): Promise<FreeBook[] | null> {
  const q = query.replace(/[^\p{L}\p{N}\s'-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (q.length < 2) return [];
  const params = new URLSearchParams({
    q: `${q} has_fulltext:true`,
    fields: 'key,title,author_name,cover_i,first_publish_year',
    limit: '24',
  });
  try {
    const res = await fetch(`https://openlibrary.org/search.json?${params}`, {
      headers: { 'User-Agent': UA, accept: 'application/json' },
      next: { revalidate: 86400 },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { docs?: { key?: string; title?: string; author_name?: string[]; cover_i?: number; first_publish_year?: number }[] };
    return (data.docs ?? [])
      .filter((d) => d.key && d.title && /^\/works\/OL\d+W$/.test(d.key))
      .map((d) => ({
        key: d.key as string,
        title: d.title as string,
        authors: (d.author_name ?? []).slice(0, 2).join(', '),
        year: d.first_publish_year ?? null,
        cover: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg` : null,
        url: `https://openlibrary.org${d.key}`,
      }));
  } catch {
    return null;
  }
}
