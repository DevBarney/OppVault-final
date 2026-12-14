import type { Metadata } from 'next';
import PageHeader from '../../components/PageHeader';
import { ExternalIcon, SearchIcon } from '../../components/Icons';
import { SHELVES, TEXTBOOK_CREDIT, textbookUrl } from '../../lib/library';
import { searchFreeBooks } from '../../lib/librarySearch';
import { withSocial } from '../../lib/seo';
import './library.css';

export const metadata: Metadata = withSocial({
  title: 'Library',
  description: 'Free textbooks and books to read online or download, picked for students and applicants. Nothing to pay and nothing to sign up for.',
  alternates: { canonical: '/library' },
});

export default async function LibraryPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q: rawQ } = await searchParams;
  const q = (rawQ ?? '').slice(0, 80).trim();
  const found = q.length >= 2 ? await searchFreeBooks(q) : null;

  return (
    <>
      <PageHeader eyebrow="Library" title="Free books to learn from and apply with">
        <p>Textbooks and books you can read online or download, at no cost. We link to the official free copy, so you always get the real thing.</p>
      </PageHeader>

      <section className="container lib">
        <form className="lib__search" action="/library" method="get" role="search">
          <label className="lib__label" htmlFor="lib-q">
            Search free books
          </label>
          <div className="lib__row">
            <input id="lib-q" className="lib__input" type="search" name="q" defaultValue={q} placeholder="A title, a subject or an author" maxLength={80} autoComplete="off" />
            <button className="btn btn--primary" type="submit">
              <SearchIcon className="lib__icon" /> Search
            </button>
          </div>
        </form>

        {q.length >= 2 ? (
          <div className="lib__results" aria-live="polite">
            <h2 className="lib__h2">Results for &ldquo;{q}&rdquo;</h2>
            {found === null ? (
              <p className="lib__note">Search is not available right now. Please try again in a few minutes, or browse the shelves below.</p>
            ) : found.length === 0 ? (
              <p className="lib__note">No free copies found. Try a shorter search, or a subject such as &ldquo;nursing&rdquo; or &ldquo;economics&rdquo;.</p>
            ) : (
              <ul className="lib__grid">
                {found.map((b) => (
                  <li key={b.key} className="lib__card lib__card--find">
                    {b.cover ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img className="lib__cover" src={b.cover} alt="" width={90} height={135} loading="lazy" />
                    ) : (
                      <span className="lib__cover lib__cover--none" aria-hidden="true" />
                    )}
                    <div className="lib__body">
                      <h3 className="lib__title">{b.title}</h3>
                      <p className="lib__line">{[b.authors, b.year].filter(Boolean).join(', ')}</p>
                      <a className="lib__open" href={b.url} target="_blank" rel="noopener noreferrer">
                        Read it free <ExternalIcon className="lib__icon" />
                      </a>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <p className="lib__fine">Books open on the publisher&rsquo;s page. Some need a free account there to borrow. Check the licence before you share or copy.</p>
          </div>
        ) : null}

        {SHELVES.map((s) => (
          <section key={s.id} className="lib__shelf" aria-labelledby={`shelf-${s.id}`}>
            <h2 className="lib__h2" id={`shelf-${s.id}`}>
              {s.title}
            </h2>
            <p className="lib__intro">{s.intro}</p>
            <ul className="lib__grid">
              {s.books.map((b) => (
                <li key={b.slug} className="lib__card">
                  <div className="lib__body">
                    <h3 className="lib__title">{b.title}</h3>
                    <p className="lib__line">{b.line}</p>
                    <a className="lib__open" href={textbookUrl(b.slug)} target="_blank" rel="noopener noreferrer">
                      Read or download free <ExternalIcon className="lib__icon" />
                    </a>
                    <p className="lib__credit">{TEXTBOOK_CREDIT}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}

        <p className="lib__fine">OppVault does not host these files. Each link goes to the official free copy. Spotted a broken link or want a book added? Write to hello@oppvault.app.</p>
      </section>
    </>
  );
}
