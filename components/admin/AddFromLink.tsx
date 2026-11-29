'use client';

import { useState, type FormEvent } from 'react';
import ListingForm, { type ListingValues } from './ListingForm';

type Reply = {
  ok: boolean;
  error?: string;
  values?: Partial<ListingValues>;
  found?: string[];
  missing?: string[];
  thin?: boolean;
};

/** Paste a link, let the server read the page, then check and save the filled-in form. */
export default function AddFromLink({ canSave }: { canSave: boolean }) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reply, setReply] = useState<Reply | null>(null);
  const [round, setRound] = useState(0);

  async function read(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/admin/from-link', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      const data = (await res.json()) as Reply;
      if (data.ok) {
        setReply(data);
        setRound((n) => n + 1);
      } else {
        setReply(null);
        setError(data.error ?? 'The page could not be read.');
      }
    } catch {
      setError('Could not reach the server.');
    }
    setBusy(false);
  }

  return (
    <div className="adm__stack">
      <form className="adm__sub" onSubmit={read}>
        <label className="adm__label" htmlFor="afl-url">
          Found one online? Paste its link
        </label>
        <div className="adm__actions">
          <input id="afl-url" className="adm__input" type="url" inputMode="url" placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} required />
          <button type="submit" className="adm__ghost adm__ghost--on" disabled={busy || !url.trim()}>
            {busy ? 'Reading the page' : 'Fill in the details'}
          </button>
        </div>
        <p className="adm__muted">
          OppVault opens the page and fills in what it finds. Check every field before saving. The listing is saved as a hidden draft unless you tick publish.
          If the page is a news or aggregator site, replace the link with the provider&apos;s official page.
        </p>
        {error ? (
          <p className="adm__notice adm__notice--error" role="alert">
            {error}
          </p>
        ) : null}
      </form>

      {reply?.values ? (
        <>
          <p className="adm__notice adm__notice--ok" role="status">
            Found: {reply.found?.join(', ') || 'nothing useful'}.{' '}
            {reply.missing && reply.missing.length > 0 ? `Not found, fill in by hand if needed: ${reply.missing.join(', ')}.` : ''}
            {reply.thin ? ' The page has very little text (it may load its content with scripts), so check carefully.' : ''}
          </p>
          <ListingForm key={round} initial={{ ...reply.values, published: false }} canSave={canSave} />
        </>
      ) : (
        <ListingForm key="blank" canSave={canSave} />
      )}
    </div>
  );
}
