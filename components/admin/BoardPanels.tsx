import Link from 'next/link';
import { CATEGORIES } from '../../lib/categories';
import { daysUntil, formatDate } from '../../lib/dates';
import type { Duplicates, Overview, Queue, QueueItem } from '../../lib/admin/board';
import type { BrokenLink } from '../../lib/admin/linkcheck';
import ArchivePanel from './ArchivePanel';
import LinkCheckButton from './LinkCheckButton';
import ListingRows, { type Row } from './ListingRows';

export type TabId = 'overview' | 'listings' | 'queue' | 'links' | 'email' | 'blog';

const TAB_DEFS: { id: TabId; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'listings', label: 'Listings' },
  { id: 'queue', label: 'Review queue' },
  { id: 'links', label: 'Link health' },
  { id: 'email', label: 'Email' },
  { id: 'blog', label: 'Blog and team' },
];

export type ListingsView = 'manage' | 'add' | 'upload' | 'cleanup';
const VIEW_DEFS: { id: ListingsView; label: string }[] = [
  { id: 'manage', label: 'Manage what is live' },
  { id: 'add', label: 'Add one' },
  { id: 'upload', label: 'Upload a CSV' },
  { id: 'cleanup', label: 'Clean up' },
];
export function isView(v: unknown): v is ListingsView {
  return typeof v === 'string' && VIEW_DEFS.some((t) => t.id === v);
}

export function ListingsSubnav({ active, badges }: { active: ListingsView; badges: Partial<Record<ListingsView, number>> }) {
  return (
    <nav className="adm__subnav" aria-label="Listings sections">
      {VIEW_DEFS.map((v) => (
        <Link key={v.id} href={`/admin?tab=listings&view=${v.id}`} className={`adm__subtab${active === v.id ? ' is-on' : ''}`} aria-current={active === v.id ? 'page' : undefined}>
          {v.label}
          {badges[v.id] ? <span className="adm__badge adm__badge--soft">{badges[v.id]}</span> : null}
        </Link>
      ))}
    </nav>
  );
}

export function isTab(v: unknown): v is TabId {
  return typeof v === 'string' && TAB_DEFS.some((t) => t.id === v);
}

const nf = new Intl.NumberFormat('en-GB');
const catLabel = (slug: string) => CATEGORIES.find((c) => c.slug === slug)?.label ?? slug;

export function AdminTabs({ active, badges }: { active: TabId; badges: Partial<Record<TabId, number>> }) {
  return (
    <nav className="adm__tabs" aria-label="Admin sections">
      {TAB_DEFS.map((t) => (
        <Link key={t.id} href={t.id === 'overview' ? '/admin' : `/admin?tab=${t.id}`} className={`adm__tab${active === t.id ? ' is-on' : ''}`} aria-current={active === t.id ? 'page' : undefined}>
          {t.label}
          {badges[t.id] ? <span className="adm__badge">{badges[t.id]}</span> : null}
        </Link>
      ))}
      <Link href="/admin/impact" className="adm__tab">
        Impact
      </Link>
    </nav>
  );
}

function Tile({ label, value, note, href, tone }: { label: string; value: number | string; note?: string; href?: string; tone?: 'warn' | 'bad' | 'good' }) {
  const inner = (
    <>
      <span className="adm__tile-name">{label}</span>
      <span className="adm__tile-num">{typeof value === 'number' ? nf.format(value) : value}</span>
      {note ? <span className="adm__tile-note">{note}</span> : null}
    </>
  );
  const cls = `adm__tile${tone ? ` adm__tile--${tone}` : ''}`;
  return href ? (
    <Link className={cls} href={href}>
      {inner}
    </Link>
  ) : (
    <div className={cls}>{inner}</div>
  );
}

const toRow = (q: QueueItem): Row => ({ id: q.id, title: q.title, meta: `${catLabel(q.category)} | ${q.provider} | closed ${formatDate(q.deadline)}`, href: `/${q.category}/${q.slug}` });

type Todo = { n: number; text: string; action: string; href: string; tone: 'bad' | 'warn' };

function Attention({ o }: { o: Overview }) {
  const todo: Todo[] = [];
  if (o.pending_submissions > 0) todo.push({ n: o.pending_submissions, text: o.pending_submissions === 1 ? 'visitor suggestion waiting for review' : 'visitor suggestions waiting for review', action: 'Review', href: '/admin?tab=queue#suggestions', tone: 'warn' });
  if (o.pending_reviews > 0) todo.push({ n: o.pending_reviews, text: o.pending_reviews === 1 ? 'review waiting for approval' : 'reviews waiting for approval', action: 'Review', href: '/admin?tab=queue#reviews', tone: 'warn' });
  if (o.links.broken > 0) todo.push({ n: o.links.broken, text: o.links.broken === 1 ? 'listing with a broken link' : 'listings with broken links', action: 'Fix', href: '/admin?tab=links', tone: 'bad' });
  if (o.expired_live > 0) todo.push({ n: o.expired_live, text: 'still live after the deadline', action: 'Clean up', href: '/admin?tab=listings&view=cleanup', tone: 'bad' });
  if (o.closing7 > 0) todo.push({ n: o.closing7, text: 'closing in the next 7 days', action: 'See', href: '#closing', tone: 'warn' });
  if (o.links.waiting > 0) todo.push({ n: o.links.waiting, text: 'links not checked yet', action: 'Check', href: '/admin?tab=links', tone: 'warn' });
  return (
    <div className="adm__panel adm__attn">
      <h2 className="adm__h2">Needs your attention</h2>
      {todo.length === 0 ? (
        <p className="adm__notice adm__notice--ok">All clear. Nothing is waiting for you.</p>
      ) : (
        <ul className="adm__todo">
          {todo.map((t) => (
            <li key={t.text}>
              <span className={`adm__todo-n adm__todo-n--${t.tone}`}>{nf.format(t.n)}</span>
              <span className="adm__todo-text">{t.text}</span>
              <Link className="adm__ghost adm__linkbtn" href={t.href}>
                {t.action}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ExpiredPanel({ o, queue, limit }: { o: Overview; queue: Queue | null; limit?: number }) {
  const all = queue?.expired ?? [];
  const expired = limit ? all.slice(0, limit) : all;
  return (
    <div className="adm__panel" id="expired">
      <h2 className="adm__h2">Still live after the deadline</h2>
      <p className="adm__muted">
        The website already marks these as closed, but they still take space in the lists and the search. Hide them, or fix the date if the deadline was extended (Manage what is live).
      </p>
      <ListingRows rows={expired.map(toRow)} empty="No listing is live past its deadline." bulkLabel={limit ? undefined : 'Hide all shown'} />
      {limit && o.expired_live > expired.length ? (
        <p>
          <Link className="adm__link" href="/admin?tab=listings&view=cleanup">
            See all {nf.format(o.expired_live)} and hide them in one go
          </Link>
        </p>
      ) : null}
      {!limit && o.expired_live > expired.length ? <p className="adm__muted">Showing the {expired.length} most recent, of {nf.format(o.expired_live)}. Hide these, then reload for the next ones.</p> : null}
    </div>
  );
}

export function OverviewTab({ o, queue }: { o: Overview; queue: Queue | null }) {
  const closing = (queue?.closing ?? []).slice(0, 8);
  const max = Math.max(1, ...o.by_category.map((c) => c.n));
  return (
    <>
      <Attention o={o} />

      <div className="adm__tiles">
        <Tile label="Live on the website" value={o.published} note="Visible to visitors" />
        <Tile label="Open to apply" value={o.open} note="Deadline not passed" />
        <Tile label="Hidden drafts" value={o.drafts} note="Not on the website" href="/admin?tab=listings&view=manage" />
        <Tile label="Links that open" value={o.links.ok} note={`${nf.format(o.links.unsure)} need a look`} href="/admin?tab=links" tone={o.links.ok > 0 ? 'good' : undefined} />
      </div>

      <div className="adm__cols2">
        <div className="adm__panel" id="closing">
          <h2 className="adm__h2">Closing in the next 7 days</h2>
          <p className="adm__muted">Share these on WhatsApp or feature them before they close.</p>
          {closing.length === 0 ? (
            <p className="adm__notice adm__notice--ok">Nothing closes in the next week.</p>
          ) : (
            <ul className="adm__rows adm__rows--plain">
              {closing.map((q) => {
                const d = daysUntil(q.deadline);
                return (
                  <li key={q.id}>
                    <div className="adm__rowmain">
                      <a className="adm__rowtitle adm__link" href={`/${q.category}/${q.slug}`} target="_blank" rel="noreferrer">
                        {q.title}
                      </a>
                      <span className="adm__rowmeta">{`${catLabel(q.category)} | ${q.provider}`}</span>
                    </div>
                    <span className={`adm__due${d !== null && d <= 2 ? ' adm__due--hot' : ''}`}>{d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : `${d} days`}</span>
                  </li>
                );
              })}
            </ul>
          )}
          {o.closing7 > closing.length ? <p className="adm__muted">Showing the {closing.length} closing soonest, of {nf.format(o.closing7)}.</p> : null}
        </div>

        <div className="adm__panel">
          <h2 className="adm__h2">What is live, by category</h2>
          <ul className="adm__bars">
            {o.by_category.map((c) => (
              <li key={c.category}>
                <span className="adm__bars-name">{catLabel(c.category)}</span>
                <span className="adm__bars-track" aria-hidden="true">
                  <span className="adm__bars-fill" style={{ width: `${Math.max(2, Math.round((c.n / max) * 100))}%` }} />
                </span>
                <span className="adm__bars-n">{nf.format(c.n)}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <ExpiredPanel o={o} queue={queue} limit={6} />
    </>
  );
}

export function LinksTab({ o, broken, unsure }: { o: Overview; broken: BrokenLink[]; unsure: BrokenLink[] }) {
  const toLinkRow = (b: BrokenLink): Row => ({
    id: b.opportunity_id,
    title: b.opportunities.title,
    meta: `${catLabel(b.opportunities.category)} | ${b.opportunities.provider}`,
    href: `/${b.opportunities.category}/${b.opportunities.slug}`,
    note: `${b.detail} (checked ${formatDate(b.checked_at.slice(0, 10))})`,
    external: b.url,
  });
  const total = o.links.ok + o.links.broken + o.links.unsure;
  return (
    <>
      <div className="adm__tiles">
        <Tile label="Links that open" value={o.links.ok} tone="good" />
        <Tile label="Broken" value={o.links.broken} tone={o.links.broken > 0 ? 'bad' : undefined} note="Page gone or site missing" />
        <Tile label="Need a look" value={o.links.unsure} note="Site refuses robots, or slow" />
        <Tile label="Not checked yet" value={o.links.waiting} note={total === 0 ? 'Nothing checked so far' : undefined} />
      </div>

      <div className="adm__panel">
        <h2 className="adm__h2">Check the official links</h2>
        <p className="adm__muted">
          Every night the oldest-checked links are opened to see whether the page still exists. Nothing on the website changes by itself: broken listings stay live until you hide them here.{' '}
          {o.links.last_checked ? `Last check: ${formatDate(o.links.last_checked.slice(0, 10))}.` : 'No check has run yet.'}
        </p>
        <LinkCheckButton waiting={o.links.waiting} />
      </div>

      <div className="adm__panel">
        <h2 className="adm__h2">Broken links</h2>
        <p className="adm__muted">Open the link to confirm, then hide the listing or fix the link (Listings tab). Courses are the most likely to expire.</p>
        <ListingRows rows={broken.map(toLinkRow)} empty={total === 0 ? 'No check has run yet. Press Check links now.' : 'No broken links found.'} />
      </div>

      <details className="adm__panel adm__fold">
        <summary className="adm__h2">Needs a look ({unsure.length})</summary>
        <p className="adm__muted">Many sites block automatic checks even when the page is fine. Open a few to see; hide only what is really gone.</p>
        <ListingRows rows={unsure.map(toLinkRow)} empty="Nothing here." />
      </details>
    </>
  );
}

export function TidyPanel({ stale, archived }: { stale: number; archived: { total: number; items: (QueueItem & { auto_hidden_at: string })[] } | null }) {
  const rows: Row[] = (archived?.items ?? []).map((q) => ({
    id: q.id,
    title: q.title,
    meta: `${catLabel(q.category)} | ${q.provider} | closed ${formatDate(q.deadline)} | hidden ${formatDate(q.auto_hidden_at.slice(0, 10))}`,
    href: `/${q.category}/${q.slug}`,
  }));
  return (
    <div className="adm__panel" id="tidy">
      <h2 className="adm__h2">Automatic tidy-up</h2>
      <p className="adm__muted">
        Listings that closed more than 14 days ago are hidden automatically every night, so the site always feels fresh. Nothing is deleted: every hidden listing can be shown again below.
      </p>
      <ArchivePanel stale={stale} />
      {rows.length > 0 ? (
        <>
          <h3 className="adm__subtitle">Recently hidden by the tidy-up ({nf.format(archived?.total ?? 0)})</h3>
          <ListingRows rows={rows} empty="Nothing hidden yet." mode="show" />
        </>
      ) : null}
    </div>
  );
}

export function DuplicatesPanel({ dup }: { dup: Duplicates | null }) {
  return (
    <div className="adm__panel" id="duplicates">
      <h2 className="adm__h2">Possible duplicates</h2>
      <p className="adm__muted">Live listings that share the same official link or the same title in one category. Keep the best one and hide the rest. The oldest is listed first.</p>
      {!dup || dup.groups.length === 0 ? (
        <p className="adm__notice adm__notice--ok">No duplicates found.</p>
      ) : (
        <>
          <p className="adm__muted">{nf.format(dup.total)} groups found{dup.total > dup.groups.length ? `, showing the first ${dup.groups.length}` : ''}.</p>
          <div className="adm__stack">
            {dup.groups.map((g) => (
              <div key={`${g.reason}:${g.key}`} className="adm__sub">
                <p className="adm__subtitle">{g.reason}</p>
                <p className="adm__muted adm__break">{g.key}</p>
                <ListingRows
                  rows={g.items.map((i) => ({
                    id: i.id,
                    title: i.title,
                    meta: `${catLabel(i.category)} | ${i.provider} | ${i.deadline ? `closes ${formatDate(i.deadline)}` : 'rolling'}`,
                    href: `/${i.category}/${i.slug}`,
                  }))}
                  empty="All hidden."
                  keepFirst
                />
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
