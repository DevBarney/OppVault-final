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
  researched?: boolean;
  researchAvailable?: boolean;
  researchError?: string;
  sources?: { title: string; url: string }[];
  notes?: string;
  pageError?: string;
  pastedUrl?: string;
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
            {busy ? 'Researching, up to a minute' : 'Find the details'}
          </button>
        </div>
        <p className="adm__muted">
          OppVault reads the page, then searches the web for the provider&apos;s official details and fills in the form. Check every field before saving. The listing is saved as a hidden draft unless you tick publish.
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
            {reply.researched ? 'Researched on the web. ' : 'Read from the page only. '}
            Found: {reply.found?.join(', ') || 'nothing useful'}.{' '}
            {reply.missing && reply.missing.length > 0 ? `Not found, fill in by hand if needed: ${reply.missing.join(', ')}.` : ''}
            {reply.thin && !reply.researched ? ' The page has very little text (it may load its content with scripts), so check carefully.' : ''}
          </p>
          {reply.notes ? <p className="adm__notice adm__notice--warn">Double check: {reply.notes}</p> : null}
          {reply.researchAvailable === false ? (
            <p className="adm__notice adm__notice--warn">
              Web research is switched off. To let OppVault search for details beyond the page, add <code>ANTHROPIC_API_KEY</code> in Vercel (Settings, Environment Variables) and redeploy.
            </p>
          ) : null}
          {reply.researchError ? <p className="adm__notice adm__notice--warn">The web search did not finish ({reply.researchError}). Showing what the page itself says.</p> : null}
          {reply.pageError ? <p className="adm__notice adm__notice--warn">The pasted page could not be read ({reply.pageError}). The details come from the web search.</p> : null}
          {reply.sources && reply.sources.length > 0 ? (
            <details className="adm__sub">
              <summary className="adm__label">Sources used ({reply.sources.length})</summary>
              <ul className="adm__list">
                {reply.sources.map((x) => (
                  <li key={x.url}>
                    <a className="adm__link" href={x.url} target="_blank" rel="noopener noreferrer">
                      {x.title}
                    </a>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          <ListingForm key={round} initial={{ ...reply.values, published: false }} canSave={canSave} />
        </>
      ) : (
        <ListingForm key="blank" canSave={canSave} />
      )}
    </div>
  );
}
