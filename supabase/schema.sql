-- OppVault platform schema. Run once in the Supabase SQL editor (or via the Supabase connector).
-- Visitors can only READ published rows with the public anon key. Writing is done by you in the
-- Supabase dashboard (Table Editor) or with the service role key, never from the website.

create extension if not exists pgcrypto;

create table if not exists public.opportunities (
  id            uuid primary key default gen_random_uuid(),
  slug          text not null,
  category      text not null check (category in ('scholarships','fellowships','internships','grants','courses','events','student-offers')),
  title         text not null,
  provider      text not null,
  summary       text not null,
  description   text not null default '',
  eligibility   jsonb not null default '[]'::jsonb,   -- ["Must be ...", "..."]
  benefits      jsonb not null default '[]'::jsonb,
  how_to_apply  text not null default '',
  location      text not null default 'Global',
  level         text not null default 'All levels',
  funding       text not null default '',
  deadline      date,                                  -- null = rolling / no fixed date
  source_url    text,                                  -- the official announcement
  featured      boolean not null default false,
  published     boolean not null default false,        -- set true to show it on the site
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (category, slug)
);

create table if not exists public.posts (
  id            uuid primary key default gen_random_uuid(),
  slug          text not null unique,
  title         text not null,
  excerpt       text not null,
  body          text not null,                         -- "## Heading", "- bullet", blank-line paragraphs
  author        text not null default 'OppVault team',
  tags          jsonb not null default '[]'::jsonb,
  read_minutes  int  not null default 4,
  published     boolean not null default false,
  published_at  date not null default current_date,
  created_at    timestamptz not null default now()
);

create index if not exists opportunities_category_deadline_idx on public.opportunities (category, deadline);
create index if not exists opportunities_published_idx on public.opportunities (published);
create index if not exists posts_published_idx on public.posts (published, published_at desc);

-- keep updated_at fresh
create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end $$;

drop trigger if exists opportunities_touch on public.opportunities;
create trigger opportunities_touch before update on public.opportunities
  for each row execute function public.touch_updated_at();

-- Row level security: the public can read published rows only.
alter table public.opportunities enable row level security;
alter table public.posts enable row level security;

drop policy if exists "Public can read published opportunities" on public.opportunities;
create policy "Public can read published opportunities" on public.opportunities
  for select to anon, authenticated using (published = true);

drop policy if exists "Public can read published posts" on public.posts;
create policy "Public can read published posts" on public.posts
  for select to anon, authenticated using (published = true);

-- ---------------------------------------------------------------------------------------------
-- Admin CSV import support (applied after the tables above)
-- external_id is the "opportunity ID" column of the CSV files; importing the same ID again updates
-- the row instead of creating a duplicate. image_url and coupon_code are shown on the site.
-- ---------------------------------------------------------------------------------------------
alter table public.opportunities
  add column if not exists external_id text,
  add column if not exists image_url text,
  add column if not exists coupon_code text;
update public.opportunities set external_id = slug where external_id is null;
alter table public.opportunities alter column external_id set not null;
alter table public.opportunities drop constraint if exists opportunities_category_external_id_key;
alter table public.opportunities add constraint opportunities_category_external_id_key unique (category, external_id);
alter table public.posts add column if not exists image_url text;

-- Student offers: a topic (for the filter) and an offer type that keeps Credit as its own value.
alter table public.opportunities add column if not exists topic text, add column if not exists offer_type text;
alter table public.opportunities drop constraint if exists opportunities_offer_type_check;
alter table public.opportunities add constraint opportunities_offer_type_check
  check (offer_type is null or offer_type in ('free','free_trial','discount','credit'));
create index if not exists opportunities_category_topic_idx on public.opportunities (category, topic) where topic is not null;

create or replace function public.default_external_id() returns trigger
language plpgsql set search_path = '' as $$
begin if new.external_id is null or new.external_id = '' then new.external_id := new.slug; end if; return new; end $$;
drop trigger if exists opportunities_default_external_id on public.opportunities;
create trigger opportunities_default_external_id before insert on public.opportunities
  for each row execute function public.default_external_id();

-- ---------------------------------------------------------------------------------------------
-- Opportunities submitted by visitors (reviewed on /admin). Private: RLS on, no policies, so only
-- the server with the service role key can read or write it.
-- ---------------------------------------------------------------------------------------------
create table if not exists public.submissions (
  id uuid primary key default gen_random_uuid(),
  category text not null check (category in ('scholarships','fellowships','internships','grants','courses','events','student-offers')),
  title text not null,
  provider text not null default '',
  link text not null,
  summary text not null default '',
  deadline date,
  location text not null default '',
  level text not null default '',
  funding text not null default '',
  submitter_name text not null default '',
  submitter_email text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  review_note text not null default '',
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
create index if not exists submissions_status_idx on public.submissions (status, created_at desc);
alter table public.submissions enable row level security;

-- Record of newsletter batches sent from /admin (one row per campaign and batch, so a batch cannot go out twice).
create table if not exists public.mail_sends (
  id uuid primary key default gen_random_uuid(),
  campaign text not null,
  subject text not null,
  batch int not null,
  recipients int not null default 0,
  broadcast_id text,
  created_at timestamptz not null default now(),
  unique (campaign, batch)
);
alter table public.mail_sends enable row level security;

-- ---------------------------------------------------------------------------------------------
-- Blog editor and team accounts (/admin/blog). status: draft -> review -> published. The public site
-- still only reads rows where published = true.
-- ---------------------------------------------------------------------------------------------
alter table public.posts
  add column if not exists status text not null default 'draft',
  add column if not exists author_id text,
  add column if not exists review_note text not null default '',
  add column if not exists updated_at timestamptz not null default now();
alter table public.posts drop constraint if exists posts_status_check;
alter table public.posts add constraint posts_status_check check (status in ('draft','review','published'));
update public.posts set status = 'published' where published = true and status = 'draft';
drop trigger if exists posts_touch on public.posts;
create trigger posts_touch before update on public.posts for each row execute function public.touch_updated_at();

create table if not exists public.admin_users (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null,
  role text not null default 'writer' check (role in ('writer')),
  password_hash text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  last_login timestamptz
);
create unique index if not exists admin_users_email_idx on public.admin_users (lower(email));
alter table public.admin_users enable row level security;

-- Writer profile pictures (stored in the public "avatars" Storage bucket; posts keep a copy of the link).
alter table public.admin_users add column if not exists avatar_url text;
alter table public.posts add column if not exists author_avatar text;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 204800, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 204800, allowed_mime_types = array['image/jpeg','image/png','image/webp'];

-- ---------------------------------------------------------------------------
-- Visitor accounts: saved opportunities (migrations saved_items, saved_items_tighten_grants)
-- Visitors sign in through Supabase Auth. Each can only see and change their own rows.
-- ---------------------------------------------------------------------------
create table if not exists public.saved_items (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  category text not null,
  slug text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, category, slug),
  constraint saved_items_category_ok check (category in ('scholarships','fellowships','internships','grants','courses','events','student-offers')),
  constraint saved_items_slug_len check (char_length(slug) between 1 and 200)
);
create index if not exists saved_items_user_created on public.saved_items (user_id, created_at desc);
alter table public.saved_items enable row level security;
drop policy if exists "saved_select_own" on public.saved_items;
drop policy if exists "saved_insert_own" on public.saved_items;
drop policy if exists "saved_delete_own" on public.saved_items;
create policy "saved_select_own" on public.saved_items for select to authenticated using (user_id = (select auth.uid()));
create policy "saved_insert_own" on public.saved_items for insert to authenticated with check (user_id = (select auth.uid()));
create policy "saved_delete_own" on public.saved_items for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.saved_items from authenticated, anon, public;
grant select, insert, delete on public.saved_items to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Visitor reviews (public form at /reviews). Every review waits for approval in /admin. The public
-- can only read approved rows, and only these columns; writes go through the server (service role).
-- ---------------------------------------------------------------------------------------------
create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 80),
  body text not null check (char_length(body) between 20 and 800),
  avatar_url text,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
create index if not exists reviews_status_idx on public.reviews (status, created_at desc);
alter table public.reviews enable row level security;
drop policy if exists reviews_public_read on public.reviews;
create policy reviews_public_read on public.reviews for select to anon, authenticated using (status = 'approved');
revoke all on public.reviews from anon, authenticated;
grant select (id, name, body, avatar_url, created_at) on public.reviews to anon, authenticated;

-- Reviews: star rating (1-5) and what the person used OppVault for.
alter table public.reviews
  add column if not exists rating smallint check (rating between 1 and 5),
  add column if not exists used_for text not null default '' check (char_length(used_for) <= 60);
grant select (rating, used_for) on public.reviews to anon, authenticated;

-- ---------------------------------------------------------------------------
-- "I applied": a visitor marks an opportunity as applied. Rows are private to the visitor; only a
-- count per listing is public, through applied_count() below.
-- ---------------------------------------------------------------------------
create table if not exists public.applied_items (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  category text not null,
  slug text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, category, slug),
  constraint applied_items_category_ok check (category in ('scholarships','fellowships','internships','grants','courses','events','student-offers')),
  constraint applied_items_slug_len check (char_length(slug) between 1 and 200)
);
create index if not exists applied_items_listing on public.applied_items (category, slug);
alter table public.applied_items enable row level security;
drop policy if exists "applied_select_own" on public.applied_items;
drop policy if exists "applied_insert_own" on public.applied_items;
drop policy if exists "applied_delete_own" on public.applied_items;
create policy "applied_select_own" on public.applied_items for select to authenticated using (user_id = (select auth.uid()));
create policy "applied_insert_own" on public.applied_items for insert to authenticated with check (user_id = (select auth.uid()));
create policy "applied_delete_own" on public.applied_items for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.applied_items from authenticated, anon, public;
grant select, insert, delete on public.applied_items to authenticated;

create or replace function public.applied_count(p_category text, p_slug text)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::integer from public.applied_items where category = p_category and slug = p_slug;
$$;
revoke all on function public.applied_count(text, text) from public;
grant execute on function public.applied_count(text, text) to anon, authenticated;
-- Public, aggregate-only activity per listing: how many visitors marked it applied or saved it.
-- Used to offer a "Most applied" sort. No user ids are returned.
create or replace function public.listing_activity(p_category text default null)
returns table(category text, slug text, applied integer, saved integer)
language sql
stable
security definer
set search_path = public
as $$
  select k.category, k.slug,
         coalesce(a.n, 0)::integer as applied,
         coalesce(s.n, 0)::integer as saved
  from (
    select ai.category, ai.slug from public.applied_items ai
    union
    select si.category, si.slug from public.saved_items si
  ) k
  left join (select ai.category, ai.slug, count(*) as n from public.applied_items ai group by ai.category, ai.slug) a
    on a.category = k.category and a.slug = k.slug
  left join (select si.category, si.slug, count(*) as n from public.saved_items si group by si.category, si.slug) s
    on s.category = k.category and s.slug = k.slug
  where p_category is null or k.category = p_category;
$$;
revoke all on function public.listing_activity(text) from public;
grant execute on function public.listing_activity(text) to anon, authenticated;

-- Search text: one lower-cased column joining every searchable field, so site search reaches the full
-- description, eligibility, benefits and how to apply, not only the title. Trigram index keeps it fast.
create extension if not exists pg_trgm with schema extensions;
alter table public.opportunities
  add column if not exists search_text text generated always as (
    lower(
      coalesce(title, '') || ' ' || coalesce(provider, '') || ' ' || coalesce(summary, '') || ' ' ||
      coalesce(description, '') || ' ' || coalesce(location, '') || ' ' || coalesce(level, '') || ' ' ||
      coalesce(funding, '') || ' ' || coalesce(topic, '') || ' ' || coalesce(how_to_apply, '') || ' ' ||
      coalesce(eligibility::text, '') || ' ' || coalesce(benefits::text, '')
    )
  ) stored;
create index if not exists opportunities_search_text_trgm_idx
  on public.opportunities using gin (search_text extensions.gin_trgm_ops);

-- Application tracker: each "I applied" row also records where the application stands, when it was sent and a private note.
alter table public.applied_items
  add column if not exists status text not null default 'applied',
  add column if not exists applied_on date,
  add column if not exists note text not null default '',
  add column if not exists updated_at timestamptz not null default now();
update public.applied_items set applied_on = created_at::date where applied_on is null;
alter table public.applied_items alter column applied_on set default current_date;
alter table public.applied_items alter column applied_on set not null;
alter table public.applied_items drop constraint if exists applied_items_status_ok;
alter table public.applied_items add constraint applied_items_status_ok
  check (status in ('applied','shortlisted','interview','offer','not_selected','withdrawn'));
alter table public.applied_items drop constraint if exists applied_items_note_len;
alter table public.applied_items add constraint applied_items_note_len check (char_length(note) <= 600);
drop policy if exists "applied_update_own" on public.applied_items;
create policy "applied_update_own" on public.applied_items for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant update (status, applied_on, note, updated_at) on public.applied_items to authenticated;

-- Security hardening (migration security_hardening_rate_limits_and_grants)
-- Shared rate limiter: counts attempts per key across all server instances. Server (service role) only.
create table if not exists public.rate_limits (
  key text primary key,
  window_start timestamptz not null default now(),
  n integer not null default 1
);
alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from public, anon, authenticated;

create or replace function public.rl_hit(p_key text, p_window integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare v integer;
begin
  insert into public.rate_limits as r (key, window_start, n)
  values (left(p_key, 200), now(), 1)
  on conflict (key) do update set
    n = case when r.window_start < now() - make_interval(secs => p_window) then 1 else r.n + 1 end,
    window_start = case when r.window_start < now() - make_interval(secs => p_window) then now() else r.window_start end
  returning n into v;
  if random() < 0.01 then
    delete from public.rate_limits where window_start < now() - interval '1 day';
  end if;
  return v;
end;
$$;
revoke all on function public.rl_hit(text, integer) from public, anon, authenticated;
grant execute on function public.rl_hit(text, integer) to service_role;

-- Private tables: no direct access for the public API roles (RLS stays on as a second layer).
revoke all on public.admin_users, public.submissions, public.mail_sends from anon, authenticated;
-- Public content is read-only for the public API roles.
revoke insert, update, delete, truncate, references, trigger on public.opportunities, public.posts from anon, authenticated;

-- Ranking (migration listing_clicks_and_activity_ranking)
-- Anonymous click counts: how many times the "official site" button was used, per listing per day.
create table if not exists public.listing_clicks (
  category text not null check (category in ('scholarships','fellowships','internships','grants','courses','events','student-offers')),
  slug text not null,
  day date not null default current_date,
  n integer not null default 0,
  primary key (category, slug, day)
);
alter table public.listing_clicks enable row level security;
revoke all on public.listing_clicks from public, anon, authenticated;

create or replace function public.click_hit(p_category text, p_slug text)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.listing_clicks as c (category, slug, day, n)
  values (p_category, left(p_slug, 200), current_date, 1)
  on conflict (category, slug, day) do update set n = c.n + 1;
$$;
revoke all on function public.click_hit(text, text) from public, anon, authenticated;
grant execute on function public.click_hit(text, text) to service_role;

-- Public, aggregate-only activity per listing. clicks = official-site clicks in the last 30 days.
drop function if exists public.listing_activity(text);
create function public.listing_activity(p_category text default null)
returns table(category text, slug text, applied integer, saved integer, clicks integer)
language sql
stable
security definer
set search_path = public
as $$
  with a as (select ai.category, ai.slug, count(*)::integer as n from public.applied_items ai group by 1, 2),
       s as (select si.category, si.slug, count(*)::integer as n from public.saved_items si group by 1, 2),
       c as (select lc.category, lc.slug, sum(lc.n)::integer as n from public.listing_clicks lc where lc.day >= current_date - 30 group by 1, 2),
       k as (select a.category, a.slug from a union select s.category, s.slug from s union select c.category, c.slug from c)
  select k.category, k.slug, coalesce(a.n, 0), coalesce(s.n, 0), coalesce(c.n, 0)
  from k
  left join a on a.category = k.category and a.slug = k.slug
  left join s on s.category = k.category and s.slug = k.slug
  left join c on c.category = k.category and c.slug = k.slug
  where p_category is null or k.category = p_category;
$$;
revoke all on function public.listing_activity(text) from public;
grant execute on function public.listing_activity(text) to anon, authenticated;

-- Pending applications (migration pending_applications_status)
-- "pending": the visitor went to the official site from OppVault but has not said they applied yet.
alter table public.applied_items drop constraint if exists applied_items_status_ok;
alter table public.applied_items add constraint applied_items_status_ok
  check (status in ('pending','applied','shortlisted','interview','offer','not_selected','withdrawn'));
-- applied_count() and listing_activity() ignore pending rows (see the migration for the current bodies).

-- Community join link (migration join_clicks)
-- Anonymous count of opens of oppvault.app/join, per source (save, applied, closing, email, newsletter, flyer, video, site) per day.
create table if not exists public.join_clicks (
  src text not null check (src ~ '^[a-z]{2,20}$'),
  day date not null default current_date,
  n integer not null default 0,
  primary key (src, day)
);
alter table public.join_clicks enable row level security;
revoke all on public.join_clicks from public, anon, authenticated;

create or replace function public.join_hit(p_src text)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.join_clicks as j (src, day, n)
  values (left(p_src, 20), current_date, 1)
  on conflict (src, day) do update set n = j.n + 1;
$$;
revoke all on function public.join_hit(text) from public, anon, authenticated;
grant execute on function public.join_hit(text) to service_role;

-- Impact report for /admin/impact (migration impact_stats)
-- Aggregate counts only: nothing here identifies a person. Callable by the server (service role) only.
create or replace function public.impact_stats(p_days integer default 30)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  d integer := greatest(1, least(coalesce(p_days, 30), 730));
  since date := current_date - greatest(1, least(coalesce(p_days, 30), 730));
  prev date := current_date - 2 * greatest(1, least(coalesce(p_days, 30), 730));
  weeks date[];
  res jsonb;
begin
  select array_agg(w::date order by w) into weeks
  from generate_series(date_trunc('week', current_date) - interval '11 weeks', date_trunc('week', current_date), interval '1 week') w;

  select jsonb_build_object(
    'days', d,
    'generated_at', now(),
    'accounts', jsonb_build_object(
      'total', (select count(*) from auth.users),
      'period', (select count(*) from auth.users where created_at::date >= since),
      'previous', (select count(*) from auth.users where created_at::date >= prev and created_at::date < since)),
    'saves', jsonb_build_object(
      'total', (select count(*) from saved_items),
      'period', (select count(*) from saved_items where created_at::date >= since),
      'previous', (select count(*) from saved_items where created_at::date >= prev and created_at::date < since),
      'people', (select count(distinct user_id) from saved_items)),
    'applied', jsonb_build_object(
      'total', (select count(*) from applied_items),
      'period', (select count(*) from applied_items where created_at::date >= since),
      'previous', (select count(*) from applied_items where created_at::date >= prev and created_at::date < since),
      'people', (select count(distinct user_id) from applied_items)),
    'clicks', jsonb_build_object(
      'total', (select coalesce(sum(n), 0) from listing_clicks),
      'period', (select coalesce(sum(n), 0) from listing_clicks where day >= since),
      'previous', (select coalesce(sum(n), 0) from listing_clicks where day >= prev and day < since),
      'first_day', (select min(day) from listing_clicks)),
    'joins', jsonb_build_object(
      'total', (select coalesce(sum(n), 0) from join_clicks),
      'period', (select coalesce(sum(n), 0) from join_clicks where day >= since),
      'by_source', coalesce((select jsonb_agg(jsonb_build_object('src', src, 'n', n) order by n desc) from (select src, sum(n)::int n from join_clicks where day >= since group by src) j), '[]'::jsonb)),
    'listings', jsonb_build_object(
      'published', (select count(*) from opportunities where published),
      'by_category', coalesce((select jsonb_agg(jsonb_build_object('category', category, 'n', n) order by n desc) from (select category, count(*)::int n from opportunities where published group by category) c), '[]'::jsonb)),
    'visitor_suggestions', jsonb_build_object(
      'total', (select count(*) from submissions),
      'approved', (select count(*) from submissions where status = 'approved')),
    'reviews', jsonb_build_object('approved', (select count(*) from reviews where status = 'approved')),
    'clicks_by_category', coalesce((select jsonb_agg(jsonb_build_object('category', category, 'n', n) order by n desc) from (select category, sum(n)::int n from listing_clicks where day >= since group by category) c), '[]'::jsonb),
    'applied_by_category', coalesce((select jsonb_agg(jsonb_build_object('category', category, 'n', n) order by n desc) from (select category, count(*)::int n from applied_items where created_at::date >= since group by category) c), '[]'::jsonb),
    'top_clicked', coalesce((select jsonb_agg(t order by (t->>'n')::int desc) from (
        select jsonb_build_object('category', c.category, 'slug', c.slug, 'title', coalesce(o.title, c.slug), 'n', c.n) t
        from (select category, slug, sum(n)::int n from listing_clicks where day >= since group by category, slug order by 3 desc limit 10) c
        left join opportunities o on o.category = c.category and o.slug = c.slug) x), '[]'::jsonb),
    'top_applied', coalesce((select jsonb_agg(t order by (t->>'n')::int desc) from (
        select jsonb_build_object('category', c.category, 'slug', c.slug, 'title', coalesce(o.title, c.slug), 'n', c.n) t
        from (select category, slug, count(*)::int n from applied_items where created_at::date >= since group by category, slug order by 3 desc limit 10) c
        left join opportunities o on o.category = c.category and o.slug = c.slug) x), '[]'::jsonb),
    'weekly', (select jsonb_agg(jsonb_build_object(
        'week', w,
        'accounts', (select count(*) from auth.users where created_at::date >= w and created_at::date < w + 7),
        'saves', (select count(*) from saved_items where created_at::date >= w and created_at::date < w + 7),
        'applied', (select count(*) from applied_items where created_at::date >= w and created_at::date < w + 7),
        'clicks', (select coalesce(sum(n), 0) from listing_clicks where day >= w and day < w + 7),
        'joins', (select coalesce(sum(n), 0) from join_clicks where day >= w and day < w + 7)) order by w)
      from unnest(weeks) w)
  ) into res;
  return res;
end;
$$;
revoke all on function public.impact_stats(integer) from public, anon, authenticated;
grant execute on function public.impact_stats(integer) to service_role;

-- Anonymous people who clicked an official site button (migration click_visitors_and_impact_extra)
-- One row per person per day, keyed by a hash that changes every day, so nobody can be followed from one day to the next.
create table if not exists public.click_visitors (
  day date not null default current_date,
  h text not null check (char_length(h) between 16 and 64),
  primary key (day, h)
);
alter table public.click_visitors enable row level security;
revoke all on public.click_visitors from public, anon, authenticated;

create or replace function public.click_visitor(p_h text)
returns void
language sql
security definer
set search_path = public
as $$
  with gone as (delete from public.click_visitors where day < current_date - 400)
  insert into public.click_visitors (day, h) values (current_date, left(p_h, 64)) on conflict do nothing;
$$;
revoke all on function public.click_visitor(text) from public, anon, authenticated;
grant execute on function public.click_visitor(text) to service_role;

-- impact_extra(p_days): people reached and the month-by-month table for /admin/impact. See the migration for the body.

-- ---------------------------------------------------------------------------
-- Admin board: overview numbers, link health and the duplicate finder.
-- Everything here is for the service role (the admin pages) only.
-- ---------------------------------------------------------------------------
create table if not exists public.link_checks (
  opportunity_id uuid primary key references public.opportunities(id) on delete cascade,
  url            text not null,
  status         int,
  verdict        text not null check (verdict in ('ok','broken','unsure')),
  detail         text not null default '',
  checked_at     timestamptz not null default now()
);
create index if not exists link_checks_verdict_idx on public.link_checks (verdict, checked_at desc);
alter table public.link_checks enable row level security;
revoke all on public.link_checks from public, anon, authenticated;

-- Listings whose link was never checked (or changed, or was checked longest ago) come first.
create or replace function public.link_check_queue(p_limit int default 100)
returns table (id uuid, source_url text)
language sql stable security definer set search_path = '' as $$
  select o.id, o.source_url
  from public.opportunities o
  left join public.link_checks c on c.opportunity_id = o.id
  where o.published and o.source_url like 'https://%'
  order by coalesce(case when c.url = o.source_url then c.checked_at end, '-infinity'::timestamptz) asc, o.created_at asc
  limit greatest(1, least(p_limit, 500));
$$;

create or replace function public.admin_overview() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'published',   (select count(*) from public.opportunities where published),
    'open',        (select count(*) from public.opportunities where published and (deadline is null or deadline >= current_date)),
    'closing7',    (select count(*) from public.opportunities where published and deadline between current_date and current_date + 7),
    'expired_live',(select count(*) from public.opportunities where published and deadline < current_date),
    'drafts',      (select count(*) from public.opportunities where not published),
    'pending_submissions', (select count(*) from public.submissions where status = 'pending'),
    'pending_reviews',     (select count(*) from public.reviews where status = 'pending'),
    'links', jsonb_build_object(
      'ok',      (select count(*) from public.link_checks c join public.opportunities o on o.id = c.opportunity_id and o.published and o.source_url = c.url where c.verdict = 'ok'),
      'broken',  (select count(*) from public.link_checks c join public.opportunities o on o.id = c.opportunity_id and o.published and o.source_url = c.url where c.verdict = 'broken'),
      'unsure',  (select count(*) from public.link_checks c join public.opportunities o on o.id = c.opportunity_id and o.published and o.source_url = c.url where c.verdict = 'unsure'),
      'waiting', (select count(*) from public.opportunities o left join public.link_checks c on c.opportunity_id = o.id and c.url = o.source_url where o.published and o.source_url like 'https://%' and c.opportunity_id is null),
      'last_checked', (select max(checked_at) from public.link_checks)
    ),
    'by_category', (select coalesce(jsonb_agg(jsonb_build_object('category', category, 'n', n) order by n desc), '[]'::jsonb)
                    from (select category, count(*) n from public.opportunities where published group by category) t)
  );
$$;

-- Two lists for the Overview: closing within a week, and still live after the deadline passed.
create or replace function public.admin_queue() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'closing', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (
        select id, category, slug, title, provider, deadline from public.opportunities
        where published and deadline between current_date and current_date + 7
        order by deadline asc, title asc limit 40) x),
    'expired', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (
        select id, category, slug, title, provider, deadline from public.opportunities
        where published and deadline < current_date
        order by deadline desc, title asc limit 60) x)
  );
$$;

-- Groups of live listings that look like the same thing: same official link, or same title in one category.
create or replace function public.admin_duplicates(p_limit int default 40) returns jsonb
language sql stable security definer set search_path = '' as $$
  with by_link as (
    select 'Same official link' as reason, source_url as key, array_agg(id order by created_at) ids
    from public.opportunities where published and source_url is not null
    group by source_url having count(*) > 1
  ), by_title as (
    select 'Same title' as reason, category || ': ' || trim(regexp_replace(lower(title), '[^a-z0-9]+', ' ', 'g')) as key, array_agg(id order by created_at) ids
    from public.opportunities where published
    group by category, trim(regexp_replace(lower(title), '[^a-z0-9]+', ' ', 'g')) having count(*) > 1
  ), grp as (
    select * from by_link union all select * from by_title
  ), lim as (
    select * from grp order by array_length(ids, 1) desc, key limit greatest(1, least(p_limit, 100))
  )
  select jsonb_build_object(
    'total', (select count(*) from grp),
    'groups', (select coalesce(jsonb_agg(jsonb_build_object(
        'reason', l.reason, 'key', l.key,
        'items', (select jsonb_agg(jsonb_build_object('id', o.id, 'category', o.category, 'slug', o.slug, 'title', o.title, 'provider', o.provider, 'deadline', o.deadline, 'created_at', o.created_at) order by o.created_at)
                  from public.opportunities o where o.id = any(l.ids))
      )), '[]'::jsonb) from lim l)
  );
$$;

revoke all on function public.link_check_queue(int), public.admin_overview(), public.admin_queue(), public.admin_duplicates(int) from public, anon, authenticated;
grant execute on function public.link_check_queue(int), public.admin_overview(), public.admin_queue(), public.admin_duplicates(int) to service_role;

-- ---------------------------------------------------------------------------
-- Auto clean-up: hide listings that closed a while ago (never deletes; they can be shown again).
-- ---------------------------------------------------------------------------
alter table public.opportunities add column if not exists auto_hidden_at timestamptz;

create or replace function public.admin_auto_archive(p_days int default 14) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update public.opportunities
     set published = false, auto_hidden_at = now()
   where published and deadline is not null and deadline < current_date - greatest(p_days, 1);
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.admin_recent_archived(p_limit int default 30) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'total', (select count(*) from public.opportunities where not published and auto_hidden_at is not null),
    'items', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (
        select id, category, slug, title, provider, deadline, auto_hidden_at from public.opportunities
        where not published and auto_hidden_at is not null
        order by auto_hidden_at desc, title asc limit greatest(1, least(p_limit, 100))) x)
  );
$$;

revoke all on function public.admin_auto_archive(int), public.admin_recent_archived(int) from public, anon, authenticated;
grant execute on function public.admin_auto_archive(int), public.admin_recent_archived(int) to service_role;

-- ---------------------------------------------------------------------------
-- Deadline reminders: one email per saved listing that closes within 3 days (migration deadline_reminders)
-- reminder_log makes sure nobody is emailed twice about the same listing and deadline.
-- reminder_optout holds people who turned reminders off. Both are private (no policies); only the
-- service role, through the functions below, reads or writes them.
-- ---------------------------------------------------------------------------
create table if not exists public.reminder_log (
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null,
  slug text not null,
  deadline date not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, category, slug, deadline)
);
alter table public.reminder_log enable row level security;
create table if not exists public.reminder_optout (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.reminder_optout enable row level security;

create or replace function public.reminder_due(p_days int default 3, p_limit int default 80)
returns jsonb language sql security definer set search_path = public, auth as $$
  with due as (
    select s.user_id, s.category, s.slug, o.title, o.provider, o.deadline
    from public.saved_items s
    join public.opportunities o on o.category = s.category and o.slug = s.slug
    where o.published
      and o.deadline between current_date + 1 and current_date + greatest(p_days, 1)
      and not exists (select 1 from public.reminder_optout x where x.user_id = s.user_id)
      and not exists (select 1 from public.reminder_log l where l.user_id = s.user_id and l.category = s.category and l.slug = s.slug and l.deadline = o.deadline)
      and not exists (select 1 from public.applied_items a where a.user_id = s.user_id and a.category = s.category and a.slug = s.slug)
  ), people as (
    select d.user_id, u.email::text as email,
      jsonb_agg(jsonb_build_object('category', d.category, 'slug', d.slug, 'title', d.title, 'provider', d.provider, 'deadline', d.deadline) order by d.deadline, d.title) as items
    from due d join auth.users u on u.id = d.user_id
    where u.email is not null and u.email <> ''
    group by d.user_id, u.email
    order by min(d.deadline)
    limit greatest(p_limit, 1)
  )
  select coalesce(jsonb_agg(jsonb_build_object('user_id', user_id, 'email', email, 'items', items)), '[]'::jsonb) from people;
$$;

create or replace function public.reminder_count(p_days int default 3)
returns jsonb language sql security definer set search_path = public, auth as $$
  select jsonb_build_object(
    'people', count(distinct s.user_id),
    'listings', count(*),
    'opted_out', (select count(*) from public.reminder_optout),
    'sent_total', (select count(*) from public.reminder_log))
  from public.saved_items s
  join public.opportunities o on o.category = s.category and o.slug = s.slug
  where o.published
    and o.deadline between current_date + 1 and current_date + greatest(p_days, 1)
    and not exists (select 1 from public.reminder_optout x where x.user_id = s.user_id)
    and not exists (select 1 from public.reminder_log l where l.user_id = s.user_id and l.category = s.category and l.slug = s.slug and l.deadline = o.deadline)
    and not exists (select 1 from public.applied_items a where a.user_id = s.user_id and a.category = s.category and a.slug = s.slug);
$$;

-- Claim before sending: returns how many rows were newly recorded (0 means someone else already did it).
create or replace function public.reminder_claim(p_user uuid, p_items jsonb)
returns int language sql security definer set search_path = public as $$
  with ins as (
    insert into public.reminder_log (user_id, category, slug, deadline)
    select p_user, i->>'category', i->>'slug', (i->>'deadline')::date from jsonb_array_elements(p_items) i
    on conflict do nothing returning 1)
  select count(*)::int from ins;
$$;

create or replace function public.reminder_release(p_user uuid, p_items jsonb)
returns void language sql security definer set search_path = public as $$
  delete from public.reminder_log l using jsonb_array_elements(p_items) i
  where l.user_id = p_user and l.category = i->>'category' and l.slug = i->>'slug' and l.deadline = (i->>'deadline')::date;
$$;

create or replace function public.reminder_opt_out(p_user uuid)
returns void language sql security definer set search_path = public as $$
  insert into public.reminder_optout (user_id) values (p_user) on conflict do nothing;
$$;

revoke all on function public.reminder_due(int, int), public.reminder_count(int), public.reminder_claim(uuid, jsonb), public.reminder_release(uuid, jsonb), public.reminder_opt_out(uuid) from public, anon, authenticated;
grant execute on function public.reminder_due(int, int), public.reminder_count(int), public.reminder_claim(uuid, jsonb), public.reminder_release(uuid, jsonb), public.reminder_opt_out(uuid) to service_role;


-- Course numbers (rating, reviews, learners, coupon uses left). Numbers only, never source wording.
create table if not exists public.course_stats (
  slug text primary key,
  courson_id text,
  rating numeric(3,2),
  review_count integer,
  learner_count integer,
  uses_remaining integer,
  last_seen_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.course_stats enable row level security;

create or replace function public.course_stats_public()
returns table(slug text, rating numeric, review_count integer, learner_count integer, uses_remaining integer, last_seen_at timestamptz)
language sql stable security definer set search_path to 'public'
as $$
  select cs.slug, cs.rating, cs.review_count, cs.learner_count, cs.uses_remaining, cs.last_seen_at
  from public.course_stats cs
  where cs.rating is not null or cs.last_seen_at is not null;
$$;
revoke all on function public.course_stats_public() from public;
grant execute on function public.course_stats_public() to anon, authenticated, service_role;


-- Hidden holding area for newly seen live coupons. Raw source wording is only material to rewrite from; never shown on the site.
create table if not exists public.course_candidates (
  courson_id text primary key,
  title text not null,
  coupon_code text,
  discount_percent integer,
  uses_remaining integer,
  rating numeric(3,2),
  review_count integer,
  learner_count integer,
  hours text,
  topic text,
  subtopic text,
  has_certificate boolean,
  image_url text,
  raw_headline text,
  raw_description text,
  udemy_url text,
  status text not null default 'new' check (status in ('new','published','skipped')),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
alter table public.course_candidates enable row level security;
create index if not exists course_candidates_status_idx on public.course_candidates (status, last_seen_at desc);

-- Hidden holding area for new opportunities found at public listing sites. Raw wording is only material to rewrite from; never shown on the site.
create table if not exists public.opp_candidates (
  id uuid primary key default gen_random_uuid(),
  source text not null,
  source_id text not null,
  category text not null,
  title text not null,
  org text,
  location text,
  deadline date,
  deadline_note text,
  apply_url text,
  raw_text text,
  posted_at timestamptz,
  source_active boolean,
  verify_status text not null default 'pending' check (verify_status in ('pending','live','needs_check','dead','expired')),
  verify_note text,
  verified_at timestamptz,
  status text not null default 'new' check (status in ('new','published','skipped')),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (source, source_id)
);
alter table public.opp_candidates enable row level security;
create index if not exists opp_candidates_status_idx on public.opp_candidates (status, verify_status, deadline);
alter table public.opp_candidates add column if not exists dup_of text;
-- What a published description was written from: the organisation's own page, or (when that page could not be read) the listing's article.
alter table public.opp_candidates add column if not exists basis text check (basis in ('official','listing'));
-- Text read from the organisation's own apply page by the page reader (OVBot renderer), used when writing our own description.
alter table public.opp_candidates
  add column if not exists official_text text,
  add column if not exists official_status text check (official_status in ('ok','thin','blocked','failed')),
  add column if not exists official_method text check (official_method in ('page','ocr')),
  add column if not exists official_read_at timestamptz;
-- Checked Udemy details and our own wording for new coupon candidates (held until approved).
alter table public.course_candidates
  add column if not exists udemy_title text,
  add column if not exists coupon_expires date,
  add column if not exists uses_left int,
  add column if not exists checked_at timestamptz,
  add column if not exists rw_summary text,
  add column if not exists rw_description text;
