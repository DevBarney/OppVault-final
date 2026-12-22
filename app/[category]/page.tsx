import { pageSize, pageSizeParam } from '../../lib/paging';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Filters from '../../components/Filters';
import OpportunityCard from '../../components/OpportunityCard';
import CategoryHero from '../../components/CategoryHero';
import Pagination from '../../components/Pagination';
import Reveal from '../../components/Reveal';
import { CATEGORIES, getCategory } from '../../lib/categories';
import { getFacets, getOpportunities, usingSupabase } from '../../lib/data';
import { listIndexing, withSocial } from '../../lib/seo';

export const dynamicParams = false;

export function generateStaticParams() {
  return CATEGORIES.map((c) => ({ category: c.slug }));
}

type Props = {
  params: Promise<{ category: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const one = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v) || undefined;

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const cat = getCategory((await params).category);
  if (!cat) return {};
  return withSocial({ title: cat.label, description: cat.intro, ...listIndexing(`/${cat.slug}`, await searchParams) });
}

export default async function CategoryPage({ params, searchParams }: Props) {
  const cat = getCategory((await params).category);
  if (!cat) notFound();
  const sp = await searchParams;
  const values = { q: one(sp.q)?.slice(0, 60), funding: one(sp.funding), level: one(sp.level), location: one(sp.location) };
  // Popular (what others click, save and apply to, plus how soon it closes) is the default; 'closing' is plain deadline order.
  // Courses have no deadlines, so their default is "Top rated" (rating and learners); the other choice is what visitors do on OppVault.
  const isCourses = cat.slug === 'courses';
  const sort = isCourses ? (one(sp.sort) === 'popular' ? ('popular' as const) : ('top' as const)) : one(sp.sort) === 'closing' ? ('closing' as const) : ('popular' as const);
  const shownSort = sort === 'closing' || (isCourses && sort === 'popular') ? sort : undefined;
  const perPage = pageSize(one(sp.per));
  const per = pageSizeParam(perPage);
  const page = Math.max(1, Math.min(200, Number.parseInt(one(sp.page) ?? '1', 10) || 1));

  const [{ items, total }, facets] = await Promise.all([
    getOpportunities({ category: cat.slug, ...values, sort, limit: perPage, offset: (page - 1) * perPage }),
    getFacets(cat.slug),
  ]);
  const pages = Math.max(1, Math.ceil(total / perPage));
  const filtered = Boolean(values.q || values.funding || values.level || values.location);

  return (
    <>
      <CategoryHero cat={cat} noun={cat.singular} count={filtered ? undefined : total} />

      <section className="section section--list" id="listings">
        <div className="container">
          <Filters category={cat} levels={facets.levels} locations={facets.locations} fundings={facets.fundings} showSort values={{ ...values, sort: shownSort, per }} />

          {sort === 'closing' ? (
            <p className="join-note">
              Applying to these? Others are too.
              <a href="/join?src=closing" target="_blank" rel="noopener noreferrer">Join the group<span className="visually-hidden"> (opens in a new tab)</span></a>
            </p>
          ) : null}

          <p className="results-count" aria-live="polite">
            {total === 0 ? 'No listings found' : `${total} ${total === 1 ? 'listing' : 'listings'}`}
            {filtered ? ' match your search' : ''}
          </p>

          {items.length > 0 ? (
            <>
            <h2 className="visually-hidden">{cat.label} results</h2>
            <ul className="grid">
              {items.map((item, i) => (
                <Reveal as="li" key={item.id} delay={Math.min(i, 5) * 60}>
                  <OpportunityCard item={item} priority={i < 3} />
                </Reveal>
              ))}
            </ul>
            </>
          ) : (
            <div className="empty">
              <h2 className="empty__title">{filtered ? 'Nothing matches that search' : `No ${cat.label.toLowerCase()} listed yet`}</h2>
              <p>
                {filtered
                  ? 'Try fewer filters or a different word.'
                  : usingSupabase
                    ? 'We are adding listings now. Join the list below and we will email you when new ones go live.'
                    : 'Listings will appear here once they are added.'}
              </p>
            </div>
          )}

          <Pagination
            basePath={`/${cat.slug}`}
            params={{ q: values.q, funding: values.funding, level: values.level, location: values.location, sort: shownSort, per }}
            page={page}
            pages={pages}
          />
        </div>
      </section>
    </>
  );
}
