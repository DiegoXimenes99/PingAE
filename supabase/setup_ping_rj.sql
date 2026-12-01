-- Etapa 001: estruturas iniciais do banco e regras de acesso.
create extension if not exists pgcrypto;
create type public.app_role as enum ('user', 'admin');
create type public.ping_status as enum ('pending', 'verified', 'disputed');
create type public.ping_category as enum ('traffic', 'services', 'safety', 'community', 'dangerous_place', 'area');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Pessoa da comunidade' check (char_length(display_name) between 1 and 80),
  reference_municipality text,
  reference_neighborhood text,
  reference_area text,
  role public.app_role not null default 'user',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.pings (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete restrict,
  category public.ping_category not null,
  title text not null check (char_length(title) between 4 and 120),
  description text not null check (char_length(description) between 8 and 2000),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  status public.ping_status not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.ping_votes (
  ping_id uuid not null references public.pings(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  value smallint not null check (value in (-1, 1)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (ping_id, user_id)
);
create table public.ping_comments (
  id uuid primary key default gen_random_uuid(),
  ping_id uuid not null references public.pings(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete restrict,
  body text not null check (char_length(body) between 1 and 1500),
  created_at timestamptz not null default now()
);
create table public.reputation_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  ping_id uuid references public.pings(id) on delete set null,
  reason text not null check (char_length(reason) between 1 and 300),
  delta numeric(7, 3) not null,
  created_at timestamptz not null default now()
);
create index pings_created_at_idx on public.pings (created_at desc);
create index pings_category_status_idx on public.pings (category, status, created_at desc);
create index ping_comments_ping_created_idx on public.ping_comments (ping_id, created_at);
create index reputation_events_user_created_idx on public.reputation_events (user_id, created_at desc);

-- Toda conta nova começa como usuário; os dados do cadastro não definem permissões.
create or replace function public.create_profile_for_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''), 'Pessoa da comunidade'), 80));
  return new;
end;
$$;
revoke all on function public.create_profile_for_new_user() from public, anon, authenticated;
create trigger on_auth_user_created after insert on auth.users
for each row execute function public.create_profile_for_new_user();

create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
create trigger profiles_touch_updated_at before update on public.profiles
for each row execute function public.touch_updated_at();
create trigger pings_touch_updated_at before update on public.pings
for each row execute function public.touch_updated_at();

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'admin'::public.app_role);
$$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

alter table public.profiles enable row level security;
alter table public.pings enable row level security;
alter table public.ping_votes enable row level security;
alter table public.ping_comments enable row level security;
alter table public.reputation_events enable row level security;
revoke all on public.profiles, public.pings, public.ping_votes, public.ping_comments, public.reputation_events from anon, authenticated;
grant select (id, display_name, reference_municipality, reference_neighborhood, reference_area, created_at, updated_at) on public.profiles to authenticated;
grant insert (id, display_name, reference_municipality, reference_neighborhood, reference_area) on public.profiles to authenticated;
grant update (display_name, reference_municipality, reference_neighborhood, reference_area) on public.profiles to authenticated;
grant select (id, category, title, description, latitude, longitude, status, created_at, updated_at) on public.pings to anon, authenticated;
grant insert (author_id, category, title, description, latitude, longitude) on public.pings to authenticated;
grant update (category, title, description, latitude, longitude, status) on public.pings to authenticated;
grant delete on public.pings to authenticated;
grant select (id, ping_id, body, created_at) on public.ping_comments to anon, authenticated;
grant insert (ping_id, author_id, body) on public.ping_comments to authenticated;
grant delete on public.ping_comments to authenticated;
grant select (id, ping_id, reason, delta, created_at) on public.reputation_events to authenticated;

create policy "profile is visible to its owner" on public.profiles for select to authenticated
using (id = (select auth.uid()));
create policy "user creates only own profile" on public.profiles for insert to authenticated
with check (id = (select auth.uid()) and role = 'user'::public.app_role);
create policy "user updates own profile fields" on public.profiles for update to authenticated
using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy "pings can be read" on public.pings for select to anon, authenticated using (true);
create policy "authenticated user creates own ping" on public.pings for insert to authenticated
with check (author_id = (select auth.uid()) and status = 'pending'::public.ping_status);
create policy "author edits pending ping or admin moderates" on public.pings for update to authenticated
using ((author_id = (select auth.uid()) and status = 'pending'::public.ping_status) or (select public.is_admin()))
with check ((author_id = (select auth.uid()) and status = 'pending'::public.ping_status) or (select public.is_admin()));
create policy "author deletes own pending ping or admin moderates" on public.pings for delete to authenticated
using ((author_id = (select auth.uid()) and status = 'pending'::public.ping_status) or (select public.is_admin()));

-- A função valida cada voto e impede votos duplicados da mesma conta.
create or replace function public.cast_ping_vote(p_ping_id uuid, p_value smallint)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user_id uuid := (select auth.uid());
  v_author_id uuid;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_value not in (-1, 0, 1) then raise exception 'Vote value must be -1, 0, or 1'; end if;
  select author_id into v_author_id from public.pings where id = p_ping_id;
  if v_author_id is null then raise exception 'Ping not found'; end if;
  if v_author_id = v_user_id then raise exception 'Authors cannot vote on their own pings'; end if;
  if p_value = 0 then
    delete from public.ping_votes where ping_id = p_ping_id and user_id = v_user_id;
  else
    insert into public.ping_votes (ping_id, user_id, value) values (p_ping_id, v_user_id, p_value)
    on conflict (ping_id, user_id) do update set value = excluded.value, updated_at = now();
  end if;
end;
$$;
revoke all on function public.cast_ping_vote(uuid, smallint) from public, anon;
grant execute on function public.cast_ping_vote(uuid, smallint) to authenticated;

create policy "comments can be read" on public.ping_comments for select to anon, authenticated using (true);
create policy "authenticated user creates own comment" on public.ping_comments for insert to authenticated
with check (author_id = (select auth.uid()));
create policy "author deletes own comment or admin moderates" on public.ping_comments for delete to authenticated
using (author_id = (select auth.uid()) or (select public.is_admin()));
create policy "reputation history is private to its owner" on public.reputation_events for select to authenticated
using (user_id = (select auth.uid()));

-- A API consulta apenas os totais; a identidade de quem votou permanece privada.
create view public.ping_vote_counts as
select p.id as ping_id,
  count(v.user_id) filter (where v.value = 1)::integer as confirmations,
  count(v.user_id) filter (where v.value = -1)::integer as challenges
from public.pings p left join public.ping_votes v on v.ping_id = p.id
group by p.id;
grant select on public.ping_vote_counts to anon, authenticated;

-- O cliente não pode alterar o histórico de reputação.
-- A permissão de administrador é concedida pelo operador no banco, nunca pelo navegador.


-- Etapa 002: perfil e funções auxiliares de votos.
-- Funções auxiliares para contas autenticadas e nome exibido no perfil.

alter table public.ping_comments
  add column author_display_name text not null default 'Pessoa da comunidade';
grant select (id, ping_id, author_display_name, body, created_at) on public.ping_comments to anon, authenticated;

create or replace function public.set_ping_comment_author()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  select display_name into new.author_display_name
  from public.profiles where id = (select auth.uid());
  if new.author_display_name is null then new.author_display_name := 'Pessoa da comunidade'; end if;
  return new;
end;
$$;
revoke all on function public.set_ping_comment_author() from public, anon, authenticated;
create trigger ping_comment_set_author before insert on public.ping_comments
for each row execute function public.set_ping_comment_author();

create or replace function public.my_app_role()
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select role::text from public.profiles where id = (select auth.uid())), 'user');
$$;
revoke all on function public.my_app_role() from public, anon;
grant execute on function public.my_app_role() to authenticated;

create or replace function public.my_ping_votes()
returns table (ping_id uuid, value smallint)
language sql stable security definer set search_path = '' as $$
  select v.ping_id, v.value from public.ping_votes v where v.user_id = (select auth.uid());
$$;
revoke all on function public.my_ping_votes() from public, anon;
grant execute on function public.my_ping_votes() to authenticated;


-- Etapa 003: limpeza de tabelas de demonstração antigas e criação de perfis ausentes.
-- Remove tabelas antigas de demonstração e completa perfis de contas criadas
-- antes da instalação automática do perfil.

drop function if exists public.generate_demo_activity(double precision, double precision);
drop function if exists public.cast_demo_ping_vote(uuid, smallint);
drop function if exists public.add_demo_ping_comment(uuid, text);

drop table if exists public.demo_user_votes cascade;
drop table if exists public.demo_votes cascade;
drop table if exists public.demo_comments cascade;
drop table if exists public.demo_pings cascade;

insert into public.profiles (id, display_name)
select u.id,
       left(coalesce(nullif(trim(u.raw_user_meta_data ->> 'display_name'), ''), 'Pessoa da comunidade'), 80)
from auth.users u
left join public.profiles p on p.id = u.id
where p.id is null
on conflict (id) do nothing;


-- Etapa 004: totais de votos sem exposição dos registros individuais.
-- A API consulta os totais agregados sem acessar os votos individuais.
-- A consulta respeita as permissões da conta que a executa.

create table if not exists public.ping_vote_totals (
  ping_id uuid primary key references public.pings(id) on delete cascade,
  confirmations integer not null default 0 check (confirmations >= 0),
  challenges integer not null default 0 check (challenges >= 0)
);

alter table public.ping_vote_totals enable row level security;
revoke all on public.ping_vote_totals from anon, authenticated;
grant select on public.ping_vote_totals to anon, authenticated;

drop policy if exists "public can read aggregate vote totals" on public.ping_vote_totals;
create policy "public can read aggregate vote totals" on public.ping_vote_totals
for select to anon, authenticated using (true);

insert into public.ping_vote_totals (ping_id, confirmations, challenges)
select p.id,
       count(v.user_id) filter (where v.value = 1)::integer,
       count(v.user_id) filter (where v.value = -1)::integer
from public.pings p
left join public.ping_votes v on v.ping_id = p.id
group by p.id
on conflict (ping_id) do update
set confirmations = excluded.confirmations,
    challenges = excluded.challenges;

create or replace function public.sync_ping_vote_totals()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.ping_vote_totals (ping_id, confirmations, challenges)
    values (new.ping_id, (case when new.value = 1 then 1 else 0 end), (case when new.value = -1 then 1 else 0 end))
    on conflict (ping_id) do update
    set confirmations = public.ping_vote_totals.confirmations + excluded.confirmations,
        challenges = public.ping_vote_totals.challenges + excluded.challenges;
    return new;
  elsif tg_op = 'DELETE' then
    update public.ping_vote_totals
    set confirmations = greatest(0, confirmations - (case when old.value = 1 then 1 else 0 end)),
        challenges = greatest(0, challenges - (case when old.value = -1 then 1 else 0 end))
    where ping_id = old.ping_id;
    return old;
  elsif tg_op = 'UPDATE' then
    if old.ping_id = new.ping_id then
      update public.ping_vote_totals
      set confirmations = greatest(0, confirmations - (case when old.value = 1 then 1 else 0 end) + (case when new.value = 1 then 1 else 0 end)),
          challenges = greatest(0, challenges - (case when old.value = -1 then 1 else 0 end) + (case when new.value = -1 then 1 else 0 end))
      where ping_id = new.ping_id;
    else
      update public.ping_vote_totals
      set confirmations = greatest(0, confirmations - (case when old.value = 1 then 1 else 0 end)),
          challenges = greatest(0, challenges - (case when old.value = -1 then 1 else 0 end))
      where ping_id = old.ping_id;
      insert into public.ping_vote_totals (ping_id, confirmations, challenges)
      values (new.ping_id, (case when new.value = 1 then 1 else 0 end), (case when new.value = -1 then 1 else 0 end))
      on conflict (ping_id) do update
      set confirmations = public.ping_vote_totals.confirmations + excluded.confirmations,
          challenges = public.ping_vote_totals.challenges + excluded.challenges;
    end if;
    return new;
  end if;
  return null;
end;
$$;
revoke all on function public.sync_ping_vote_totals() from public, anon, authenticated;

drop trigger if exists ping_votes_sync_totals on public.ping_votes;
create trigger ping_votes_sync_totals
after insert or update or delete on public.ping_votes
for each row execute function public.sync_ping_vote_totals();

drop view if exists public.ping_vote_counts;
create view public.ping_vote_counts with (security_invoker = true) as
select p.id as ping_id,
       coalesce(t.confirmations, 0)::integer as confirmations,
       coalesce(t.challenges, 0)::integer as challenges
from public.pings p
left join public.ping_vote_totals t on t.ping_id = p.id;
grant select on public.ping_vote_counts to anon, authenticated;



-- Etapa 005: permite que o autor vote uma vez no próprio ping.



create or replace function public.cast_ping_vote(p_ping_id uuid, p_value smallint)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user_id uuid := (select auth.uid());
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_value not in (-1, 0, 1) then raise exception 'Vote value must be -1, 0, or 1'; end if;
  if not exists (select 1 from public.pings where id = p_ping_id) then raise exception 'Ping not found'; end if;

  if p_value = 0 then
    delete from public.ping_votes where ping_id = p_ping_id and user_id = v_user_id;
  else
    insert into public.ping_votes (ping_id, user_id, value)
    values (p_ping_id, v_user_id, p_value)
    on conflict (ping_id, user_id) do update
    set value = excluded.value, updated_at = now();
  end if;
end;
$$;
revoke all on function public.cast_ping_vote(uuid, smallint) from public, anon;
grant execute on function public.cast_ping_vote(uuid, smallint) to authenticated;


-- Etapa 006: resumo privado do perfil da conta autenticada.


create index if not exists pings_author_created_idx on public.pings (author_id, created_at desc);

create or replace function public.my_profile_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_summary jsonb;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  select jsonb_build_object(
    'display_name', pr.display_name,
    'created_at', pr.created_at,
    'reputation', coalesce((
      select sum(re.delta) from public.reputation_events re where re.user_id = v_user_id
    ), 0),
    'pings', jsonb_build_object(
      'total', (select count(*) from public.pings p where p.author_id = v_user_id),
      'verified', (select count(*) from public.pings p where p.author_id = v_user_id and p.status = 'verified'::public.ping_status),
      'disputed', (select count(*) from public.pings p where p.author_id = v_user_id and p.status = 'disputed'::public.ping_status),
      'pending', (select count(*) from public.pings p where p.author_id = v_user_id and p.status = 'pending'::public.ping_status),
      'items', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', own.id,
          'title', own.title,
          'category', own.category::text,
          'status', own.status::text,
          'created_at', own.created_at,
          'confirmations', (select count(*) from public.ping_votes v where v.ping_id = own.id and v.value = 1),
          'challenges', (select count(*) from public.ping_votes v where v.ping_id = own.id and v.value = -1)
        ) order by own.created_at desc)
        from (select p.* from public.pings p where p.author_id = v_user_id order by p.created_at desc limit 100) own
      ), '[]'::jsonb)
    ),
    'reputation_events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'reason', recent.reason,
        'delta', recent.delta,
        'created_at', recent.created_at
      ) order by recent.created_at desc)
      from (select e.reason, e.delta, e.created_at from public.reputation_events e where e.user_id = v_user_id order by e.created_at desc limit 25) recent
    ), '[]'::jsonb)
  ) into v_summary
  from public.profiles pr
  where pr.id = v_user_id;

  return v_summary;
end;
$$;

revoke all on function public.my_profile_summary() from public, anon;
grant execute on function public.my_profile_summary() to authenticated;
notify pgrst, 'reload schema';



-- Etapa 007: categorias para locais perigosos e áreas desenhadas no mapa.

alter type public.ping_category add value if not exists 'dangerous_place';
alter type public.ping_category add value if not exists 'area';

-- Etapa 008: desenho de áreas e validação da geometria no banco.

create or replace function public.is_valid_ping_area(p_geometry jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_ring jsonb;
  v_point jsonb;
  v_previous jsonb;
  v_first jsonb;
  v_last jsonb;
  v_lon numeric;
  v_lat numeric;
  v_min_lon numeric := 180;
  v_max_lon numeric := -180;
  v_min_lat numeric := 90;
  v_max_lat numeric := -90;
  v_area numeric := 0;
  v_index integer := 0;
begin
  if p_geometry is null then return true; end if;
  if jsonb_typeof(p_geometry) <> 'object' or p_geometry ->> 'type' <> 'Polygon' then return false; end if;
  if jsonb_typeof(p_geometry -> 'coordinates') <> 'array'
     or jsonb_array_length(p_geometry -> 'coordinates') <> 1 then return false; end if;
  v_ring := p_geometry -> 'coordinates' -> 0;
  if jsonb_typeof(v_ring) <> 'array' or jsonb_array_length(v_ring) < 4 or jsonb_array_length(v_ring) > 26 then return false; end if;
  v_first := v_ring -> 0;
  v_last := v_ring -> (jsonb_array_length(v_ring) - 1);
  if v_first <> v_last then return false; end if;

  for v_point in select value from jsonb_array_elements(v_ring) loop
    if jsonb_typeof(v_point) <> 'array' or jsonb_array_length(v_point) <> 2
       or jsonb_typeof(v_point -> 0) <> 'number' or jsonb_typeof(v_point -> 1) <> 'number' then return false; end if;
    v_lon := (v_point ->> 0)::numeric;
    v_lat := (v_point ->> 1)::numeric;
    if v_lon < -180 or v_lon > 180 or v_lat < -90 or v_lat > 90 then return false; end if;
    v_min_lon := least(v_min_lon, v_lon);
    v_max_lon := greatest(v_max_lon, v_lon);
    v_min_lat := least(v_min_lat, v_lat);
    v_max_lat := greatest(v_max_lat, v_lat);
    if v_index > 0 then
      v_area := v_area + ((v_previous ->> 0)::numeric * v_lat) - (v_lon * (v_previous ->> 1)::numeric);
    end if;
    v_previous := v_point;
    v_index := v_index + 1;
  end loop;

  return (v_max_lon - v_min_lon) <= 0.5
    and (v_max_lat - v_min_lat) <= 0.5
    and abs(v_area) > 0.0000001;
exception when others then
  return false;
end;
$$;
revoke all on function public.is_valid_ping_area(jsonb) from public;
grant execute on function public.is_valid_ping_area(jsonb) to authenticated;

alter table public.pings add column area_geometry jsonb;
alter table public.pings add constraint pings_area_geometry_valid check (public.is_valid_ping_area(area_geometry));
alter table public.pings add constraint pings_area_category_matches_geometry check (
  (category = 'area'::public.ping_category and area_geometry is not null)
  or (category <> 'area'::public.ping_category and area_geometry is null)
);
grant select (area_geometry) on public.pings to anon, authenticated;
grant insert (area_geometry) on public.pings to authenticated;

create or replace function public.set_ping_area_center()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_point jsonb;
  v_count integer := 0;
  v_sum_lon numeric := 0;
  v_sum_lat numeric := 0;
  v_ring jsonb;
begin
  if new.category = 'area'::public.ping_category and new.area_geometry is null then
    raise exception 'A valid polygon is required for area pings';
  end if;
  if new.area_geometry is not null then
    if not public.is_valid_ping_area(new.area_geometry) then
      raise exception 'A valid polygon is required for area pings';
    end if;
    v_ring := new.area_geometry -> 'coordinates' -> 0;
    for v_point in select value from jsonb_array_elements(v_ring) with ordinality as points(value, position)
      where position < jsonb_array_length(v_ring)
    loop
      v_sum_lon := v_sum_lon + (v_point ->> 0)::numeric;
      v_sum_lat := v_sum_lat + (v_point ->> 1)::numeric;
      v_count := v_count + 1;
    end loop;
    new.longitude := (v_sum_lon / v_count)::double precision;
    new.latitude := (v_sum_lat / v_count)::double precision;
  end if;
  return new;
end;
$$;
revoke all on function public.set_ping_area_center() from public, anon, authenticated;
create trigger pings_area_center before insert or update of category, area_geometry on public.pings
for each row execute function public.set_ping_area_center();



-- Etapa 009: conquistas calculadas a partir das contribuições salvas.


create or replace function public.my_profile_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_summary jsonb;
  v_total integer;
  v_verified integer;
  v_disputed integer;
  v_pending integer;
  v_community_votes integer;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  select count(*)::integer,
         count(*) filter (where p.status = 'verified'::public.ping_status)::integer,
         count(*) filter (where p.status = 'disputed'::public.ping_status)::integer,
         count(*) filter (where p.status = 'pending'::public.ping_status)::integer
    into v_total, v_verified, v_disputed, v_pending
  from public.pings p
  where p.author_id = v_user_id;

  select count(*)::integer into v_community_votes
  from public.ping_votes v
  join public.pings p on p.id = v.ping_id
  where v.user_id = v_user_id and p.author_id <> v_user_id;

  select jsonb_build_object(
    'display_name', pr.display_name,
    'created_at', pr.created_at,
    'reputation', coalesce((select sum(re.delta) from public.reputation_events re where re.user_id = v_user_id), 0),
    'pings', jsonb_build_object(
      'total', v_total,
      'verified', v_verified,
      'disputed', v_disputed,
      'pending', v_pending,
      'items', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', own.id,
          'title', own.title,
          'category', own.category::text,
          'status', own.status::text,
          'created_at', own.created_at,
          'confirmations', (select count(*) from public.ping_votes v where v.ping_id = own.id and v.value = 1),
          'challenges', (select count(*) from public.ping_votes v where v.ping_id = own.id and v.value = -1)
        ) order by own.created_at desc)
        from (select p.* from public.pings p where p.author_id = v_user_id order by p.created_at desc limit 100) own
      ), '[]'::jsonb)
    ),
    'community_votes', v_community_votes,
    'achievements', jsonb_build_array(
      jsonb_build_object('id', 'first_ping', 'title', 'Primeira contribuição', 'description', 'Você publicou seu primeiro ping.', 'progress', least(v_total, 1), 'target', 1, 'earned', v_total >= 1),
      jsonb_build_object('id', 'five_pings', 'title', 'Presença no mapa', 'description', 'Publique cinco pings para contextualizar sua região.', 'progress', least(v_total, 5), 'target', 5, 'earned', v_total >= 5),
      jsonb_build_object('id', 'first_verified', 'title', 'Contribuição corroborada', 'description', 'Um ping seu recebeu status corroborado.', 'progress', least(v_verified, 1), 'target', 1, 'earned', v_verified >= 1),
      jsonb_build_object('id', 'five_verified', 'title', 'Referência comunitária', 'description', 'Cinco pings seus foram corroborados.', 'progress', least(v_verified, 5), 'target', 5, 'earned', v_verified >= 5),
      jsonb_build_object('id', 'ten_votes', 'title', 'Voz da comunidade', 'description', 'Participe de dez avaliações em pings de outras pessoas.', 'progress', least(v_community_votes, 10), 'target', 10, 'earned', v_community_votes >= 10),
      jsonb_build_object('id', 'fifty_votes', 'title', 'Olhar atento', 'description', 'Participe de cinquenta avaliações em pings de outras pessoas.', 'progress', least(v_community_votes, 50), 'target', 50, 'earned', v_community_votes >= 50)
    ),
    'reputation_events', coalesce((
      select jsonb_agg(jsonb_build_object('reason', recent.reason, 'delta', recent.delta, 'created_at', recent.created_at) order by recent.created_at desc)
      from (select e.reason, e.delta, e.created_at from public.reputation_events e where e.user_id = v_user_id order by e.created_at desc limit 25) recent
    ), '[]'::jsonb)
  ) into v_summary
  from public.profiles pr
  where pr.id = v_user_id;

  return v_summary;
end;
$$;

revoke all on function public.my_profile_summary() from public, anon;
grant execute on function public.my_profile_summary() to authenticated;

-- Etapa 010: exclusão dos próprios pings e suporte a áreas desenhadas.
-- O autor pode excluir os próprios pings em qualquer status.
-- Os votos e comentários associados também são removidos.
drop policy if exists "author deletes own pending ping or admin moderates" on public.pings;
drop policy if exists "author deletes own ping" on public.pings;
create policy "author deletes own ping" on public.pings for delete to authenticated
using (author_id = (select auth.uid()));

-- Qualquer categoria pode ocupar uma área.
-- A categoria Área exige um polígono.
alter table public.pings drop constraint if exists pings_area_category_matches_geometry;
alter table public.pings add constraint pings_area_category_matches_geometry check (
  category <> 'area'::public.ping_category or area_geometry is not null
);

-- Retorna os identificadores dos pings do próprio usuário.
create or replace function public.my_authored_ping_ids()
returns table (ping_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id from public.pings p where p.author_id = (select auth.uid());
$$;
revoke all on function public.my_authored_ping_ids() from public, anon;
grant execute on function public.my_authored_ping_ids() to authenticated;
notify pgrst, 'reload schema';



-- Etapa 011: agrupamento de relatos, validação e prazo por tipo de ocorrência.


-- Pode ser reaplicada para atualizar as funções sem alterar os prazos já salvos.


alter table public.pings
  add column if not exists incident_type text not null default 'general',
  add column if not exists incident_label text not null default 'Ocorrência',
  add column if not exists last_reported_at timestamptz,
  add column if not exists expires_at timestamptz,
  add column if not exists report_count integer not null default 0 check (report_count >= 0),
  add column if not exists validation_participants integer not null default 0 check (validation_participants >= 0),
  add column if not exists validation_support integer not null default 0 check (validation_support >= 0),
  add column if not exists validation_challenges integer not null default 0 check (validation_challenges >= 0);

update public.pings
set incident_type = case category::text
      when 'traffic' then case when incident_type = 'general' then 'traffic_general' else incident_type end
      when 'services' then case when incident_type = 'general' then 'services_general' else incident_type end
      when 'safety' then case when incident_type = 'general' then 'safety_general' else incident_type end
      when 'community' then case when incident_type = 'general' then 'community_general' else incident_type end
      when 'dangerous_place' then case when incident_type = 'general' then 'dangerous_place' else incident_type end
      when 'area' then case when incident_type = 'general' then 'area_general' else incident_type end
      else incident_type
    end,
    last_reported_at = coalesce(last_reported_at, created_at),
    expires_at = coalesce(expires_at, created_at + case category::text
      when 'traffic' then interval '3 hours'
      when 'services' then interval '12 hours'
      when 'safety' then interval '4 hours'
      when 'community' then interval '24 hours'
      when 'dangerous_place' then interval '30 days'
      when 'area' then interval '7 days'
      else interval '24 hours'
    end);

update public.pings
set incident_label = case incident_type
  when 'traffic_general' then 'Outro problema de trânsito'
  when 'traffic_accident' then 'Acidente'
  when 'traffic_closure' then 'Via interditada'
  when 'services_general' then 'Outro serviço afetado'
  when 'water_outage' then 'Falta de água'
  when 'power_outage' then 'Falta de energia'
  when 'safety_general' then 'Outra ocorrência de segurança'
  when 'flooding' then 'Enchente ou alagamento'
  when 'gunfire' then 'Tiroteio relatado'
  when 'gunfire_noise' then 'Barulho de tiros relatado'
  when 'dangerous_place' then 'Local perigoso'
  when 'area_general' then 'Ocorrência em uma área'
  else incident_label
end
where incident_label = 'Ocorrência';
alter table public.pings drop constraint if exists pings_incident_label_length;
alter table public.pings add constraint pings_incident_label_length check (char_length(btrim(incident_label)) between 1 and 80);

create table if not exists public.ping_reports (
  id uuid primary key default gen_random_uuid(),
  ping_id uuid not null references public.pings(id) on delete cascade,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(title) between 4 and 120),
  description text not null check (char_length(description) between 8 and 2000),
  incident_label text not null default 'Ocorrência' check (char_length(btrim(incident_label)) between 1 and 80),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  area_geometry jsonb,
  created_at timestamptz not null default now(),
  constraint ping_reports_ping_id_reporter_id_key unique (ping_id, reporter_id),
  check (area_geometry is null or public.is_valid_ping_area(area_geometry))
);

alter table public.ping_reports add column if not exists incident_label text not null default 'Ocorrência' check (char_length(btrim(incident_label)) between 1 and 80);

alter table public.ping_reports enable row level security;
revoke all on public.ping_reports from public, anon, authenticated;

insert into public.ping_reports (ping_id, reporter_id, title, description, incident_label, latitude, longitude, area_geometry, created_at)
select p.id, p.author_id, p.title, p.description, p.incident_label, p.latitude, p.longitude, p.area_geometry, p.created_at
from public.pings p
on conflict on constraint ping_reports_ping_id_reporter_id_key do nothing;

update public.pings p
set report_count = (select count(*)::integer from public.ping_reports r where r.ping_id = p.id),
    last_reported_at = coalesce((select max(r.created_at) from public.ping_reports r where r.ping_id = p.id), p.created_at);

alter table public.pings alter column last_reported_at set not null;
alter table public.pings alter column expires_at drop not null;
alter table public.pings drop constraint if exists pings_incident_type_valid;
alter table public.pings add constraint pings_incident_type_valid check (
  (category::text = 'traffic' and incident_type in ('traffic_general', 'traffic_accident', 'traffic_closure', 'traffic_pothole'))
  or (category::text = 'services' and incident_type in ('services_general', 'water_outage', 'power_outage', 'bad_sidewalk', 'fallen_tree', 'loose_wires', 'streetlight_outage', 'trash_accumulation', 'sewer_overflow'))
  or (category::text = 'safety' and incident_type in ('safety_general', 'flooding', 'gunfire', 'gunfire_noise'))
  or (category::text = 'community' and (incident_type = 'community_general' or incident_type ~ '^custom_[a-z0-9_]{1,55}$'))
  or (category::text = 'dangerous_place' and incident_type = 'dangerous_place')
  or (category::text = 'area' and incident_type = 'area_general')
);

create index if not exists pings_active_grouping_idx on public.pings (category, incident_type, last_reported_at desc, expires_at);
create index if not exists ping_reports_ping_created_idx on public.ping_reports (ping_id, created_at desc);

grant select (incident_type, incident_label, last_reported_at, expires_at, report_count, validation_participants, validation_support, validation_challenges) on public.pings to anon, authenticated;
revoke insert on public.pings from authenticated;
revoke insert (author_id, category, title, description, latitude, longitude) on public.pings from authenticated;
revoke insert (area_geometry) on public.pings from authenticated;

create or replace function public.ping_ttl(p_category text, p_event_type text)
returns interval
language sql
immutable
set search_path = ''
as $$
  select case
    when p_event_type = 'flooding' then interval '6 hours'
    when p_event_type = 'gunfire' then interval '60 minutes'
    when p_event_type = 'gunfire_noise' then interval '2 hours'
    when p_category = 'traffic' then interval '3 hours'
    when p_category = 'services' then interval '12 hours'
    when p_category = 'safety' then interval '4 hours'
    when p_category = 'community' then interval '24 hours'
    when p_category = 'dangerous_place' then interval '30 days'
    when p_category = 'area' then interval '7 days'
    else interval '24 hours'
  end;
$$;
revoke all on function public.ping_ttl(text, text) from public, anon, authenticated;

create or replace function public.ping_group_window(p_category text, p_event_type text)
returns interval
language sql
immutable
set search_path = ''
as $$
  select case
    when p_event_type = 'flooding' then interval '12 hours'
    when p_event_type = 'gunfire' then interval '2 hours'
    when p_event_type = 'gunfire_noise' then interval '4 hours'
    when p_category = 'traffic' then interval '3 hours'
    when p_category = 'services' then interval '12 hours'
    when p_category = 'safety' then interval '4 hours'
    when p_category = 'community' then interval '24 hours'
    when p_category = 'dangerous_place' then interval '30 days'
    when p_category = 'area' then interval '7 days'
    else interval '24 hours'
  end;
$$;
revoke all on function public.ping_group_window(text, text) from public, anon, authenticated;

create or replace function public.ping_group_radius(p_category text, p_event_type text, p_is_area boolean)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case
    when p_is_area or p_category = 'area' then 350
    when p_event_type in ('gunfire', 'gunfire_noise') then 400
    when p_event_type = 'flooding' then 300
    else 150
  end;
$$;
revoke all on function public.ping_group_radius(text, text, boolean) from public, anon, authenticated;

create or replace function public.refresh_ping_validation(p_ping_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_author_id uuid;
  v_support integer := 0;
  v_challenges integer := 0;
  v_total integer := 0;
  v_status public.ping_status := 'pending'::public.ping_status;
begin
  select p.author_id into v_author_id from public.pings p where p.id = p_ping_id;
  if v_author_id is null then return; end if;

  select count(*) filter (where signal.value = 1)::integer,
         count(*) filter (where signal.value = -1)::integer
    into v_support, v_challenges
  from (
    select distinct on (signals.user_id) signals.user_id, signals.value
    from (
      select r.reporter_id as user_id, 1::smallint as value, 0 as priority
      from public.ping_reports r where r.ping_id = p_ping_id
      union all
      select v.user_id, v.value, 1 as priority
      from public.ping_votes v where v.ping_id = p_ping_id
    ) signals
    order by signals.user_id, signals.priority desc
  ) signal
  where signal.user_id <> v_author_id;

  v_total := v_support + v_challenges;
  if v_total >= 3 and v_support >= 3 and v_support::numeric / v_total >= 0.70 then
    v_status := 'verified'::public.ping_status;
  elsif v_total >= 3 and v_challenges >= 3 and v_challenges::numeric / v_total >= 0.70 then
    v_status := 'disputed'::public.ping_status;
  end if;

  update public.pings
  set status = v_status,
      validation_participants = v_total,
      validation_support = v_support,
      validation_challenges = v_challenges
  where id = p_ping_id
    and (status is distinct from v_status or validation_participants is distinct from v_total
      or validation_support is distinct from v_support or validation_challenges is distinct from v_challenges);
end;
$$;
revoke all on function public.refresh_ping_validation(uuid) from public, anon, authenticated;

create or replace function public.on_ping_report_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_category text;
  v_event_type text;
begin
  select p.category::text, p.incident_type into v_category, v_event_type
  from public.pings p where p.id = new.ping_id;
  update public.pings p
  set report_count = p.report_count + 1,
      last_reported_at = new.created_at,
      expires_at = new.created_at + public.ping_ttl(v_category, v_event_type)
  where p.id = new.ping_id;
  perform public.refresh_ping_validation(new.ping_id);
  return new;
end;
$$;
revoke all on function public.on_ping_report_insert() from public, anon, authenticated;
drop trigger if exists ping_reports_update_incident on public.ping_reports;
create trigger ping_reports_update_incident after insert on public.ping_reports
for each row execute function public.on_ping_report_insert();

create or replace function public.on_ping_vote_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.refresh_ping_validation(case when tg_op = 'DELETE' then old.ping_id else new.ping_id end);
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function public.on_ping_vote_change() from public, anon, authenticated;
drop trigger if exists ping_votes_revalidate_incident on public.ping_votes;
create trigger ping_votes_revalidate_incident after insert or update or delete on public.ping_votes
for each row execute function public.on_ping_vote_change();

-- Pings expirados não recebem novos votos. Votos do autor não entram na validação.

create or replace function public.cast_ping_vote(p_ping_id uuid, p_value smallint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_user_id uuid := (select auth.uid());
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_value not in (-1, 0, 1) then raise exception 'Vote value must be -1, 0, or 1'; end if;
  if not exists (select 1 from public.pings p where p.id = p_ping_id and (p.expires_at is null or p.expires_at > now())) then
    raise exception 'This event has expired and no longer accepts votes';
  end if;
  if p_value = 0 then
    delete from public.ping_votes where ping_id = p_ping_id and user_id = v_user_id;
  else
    insert into public.ping_votes (ping_id, user_id, value)
    values (p_ping_id, v_user_id, p_value)
    on conflict (ping_id, user_id) do update set value = excluded.value, updated_at = now();
  end if;
end;
$$;
revoke all on function public.cast_ping_vote(uuid, smallint) from public, anon;
grant execute on function public.cast_ping_vote(uuid, smallint) to authenticated;

drop function if exists public.find_similar_pings(public.ping_category, text, double precision, double precision, boolean);
create function public.find_similar_pings(
  p_category public.ping_category,
  p_event_type text,
  p_latitude double precision,
  p_longitude double precision,
  p_is_area boolean default false
)
returns table (
  id uuid,
  title text,
  category text,
  incident_type text,
  incident_label text,
  status text,
  latitude double precision,
  longitude double precision,
  last_reported_at timestamptz,
  report_count integer,
  distance_m integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_radius integer;
  v_window interval;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_latitude is null or p_longitude is null or p_latitude not between -90 and 90 or p_longitude not between -180 and 180 then raise exception 'Invalid coordinates'; end if;
  v_radius := public.ping_group_radius(p_category::text, p_event_type, p_is_area);
  v_window := public.ping_group_window(p_category::text, p_event_type);

  return query
  select p.id, p.title, p.category::text, p.incident_type, p.incident_label, p.status::text,
         p.latitude, p.longitude, p.last_reported_at, p.report_count,
         round(6371000 * 2 * asin(least(1::double precision, sqrt(
           power(sin(radians(p.latitude - p_latitude) / 2), 2)
           + cos(radians(p_latitude)) * cos(radians(p.latitude)) * power(sin(radians(p.longitude - p_longitude) / 2), 2)
         ))))::integer as distance_m
  from public.pings p
  where p.category = p_category
    and p.incident_type = p_event_type
    and (p.expires_at is null or p.expires_at > now())
    and p.last_reported_at >= now() - v_window
    and not exists (select 1 from public.ping_reports r where r.ping_id = p.id and r.reporter_id = v_user_id)
    and 6371000 * 2 * asin(least(1::double precision, sqrt(
      power(sin(radians(p.latitude - p_latitude) / 2), 2)
      + cos(radians(p_latitude)) * cos(radians(p.latitude)) * power(sin(radians(p.longitude - p_longitude) / 2), 2)
    ))) <= public.ping_group_radius(p.category::text, p.incident_type, p_is_area or p.area_geometry is not null)
  order by distance_m
  limit 3;
end;
$$;
revoke all on function public.find_similar_pings(public.ping_category, text, double precision, double precision, boolean) from public, anon;
grant execute on function public.find_similar_pings(public.ping_category, text, double precision, double precision, boolean) to authenticated;

drop function if exists public.submit_ping_report(public.ping_category, text, text, text, double precision, double precision, jsonb, uuid);
create function public.submit_ping_report(
  p_category public.ping_category,
  p_event_type text,
  p_event_label text,
  p_title text,
  p_description text,
  p_latitude double precision,
  p_longitude double precision,
  p_area_geometry jsonb default null,
  p_existing_ping_id uuid default null
)
returns table (ping_id uuid, grouped boolean, status text, expires_at timestamptz, report_count integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_ping_id uuid;
  v_is_area boolean := p_area_geometry is not null;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_title is null or char_length(btrim(p_title)) not between 4 and 120 then raise exception 'Title must be between 4 and 120 characters'; end if;
  if p_description is null or char_length(btrim(p_description)) not between 8 and 2000 then raise exception 'Description must be between 8 and 2000 characters'; end if;
  if p_event_label is null or char_length(btrim(p_event_label)) not between 1 and 80 then raise exception 'Incident label must be between 1 and 80 characters'; end if;
  if p_latitude is null or p_longitude is null or p_latitude not between -90 and 90 or p_longitude not between -180 and 180 then raise exception 'Invalid coordinates'; end if;
  if not (
    (p_category::text = 'traffic' and p_event_type in ('traffic_general', 'traffic_accident', 'traffic_closure'))
    or (p_category::text = 'services' and p_event_type in ('services_general', 'water_outage', 'power_outage'))
    or (p_category::text = 'safety' and p_event_type in ('safety_general', 'flooding', 'gunfire', 'gunfire_noise'))
    or (p_category::text = 'community' and (p_event_type = 'community_general' or p_event_type ~ '^custom_[a-z0-9_]{1,55}$'))
    or (p_category::text = 'dangerous_place' and p_event_type = 'dangerous_place')
    or (p_category::text = 'area' and p_event_type = 'area_general')
  ) then raise exception 'Invalid incident type for this category'; end if;
  if p_category::text = 'area' and p_area_geometry is null then raise exception 'Area pings require a drawn area'; end if;
  if p_area_geometry is not null and not public.is_valid_ping_area(p_area_geometry) then raise exception 'Invalid area geometry'; end if;

  if p_existing_ping_id is not null then
    if not exists (
      select 1 from public.pings p
      where p.id = p_existing_ping_id
        and p.category = p_category
        and p.incident_type = p_event_type
        and (p.expires_at is null or p.expires_at > now())
        and p.last_reported_at >= now() - public.ping_group_window(p.category::text, p.incident_type)
        and not exists (select 1 from public.ping_reports r where r.ping_id = p.id and r.reporter_id = v_user_id)
        and 6371000 * 2 * asin(least(1::double precision, sqrt(
          power(sin(radians(p.latitude - p_latitude) / 2), 2)
          + cos(radians(p_latitude)) * cos(radians(p.latitude)) * power(sin(radians(p.longitude - p_longitude) / 2), 2)
        ))) <= public.ping_group_radius(p.category::text, p.incident_type, v_is_area or p.area_geometry is not null)
    ) then raise exception 'This ping is no longer a matching active event'; end if;
    v_ping_id := p_existing_ping_id;
  else
    insert into public.pings (author_id, category, incident_type, incident_label, title, description, latitude, longitude, area_geometry, last_reported_at, expires_at)
    values (v_user_id, p_category, p_event_type, btrim(p_event_label), btrim(p_title), btrim(p_description), p_latitude, p_longitude, p_area_geometry, now(), now() + public.ping_ttl(p_category::text, p_event_type))
    returning id into v_ping_id;
  end if;

  insert into public.ping_reports (ping_id, reporter_id, title, description, incident_label, latitude, longitude, area_geometry)
  values (v_ping_id, v_user_id, btrim(p_title), btrim(p_description), btrim(p_event_label), p_latitude, p_longitude, p_area_geometry)
  on conflict on constraint ping_reports_ping_id_reporter_id_key do nothing;
  if not found then raise exception 'You have already reported this event'; end if;

  return query select p.id, coalesce(p.id = p_existing_ping_id, false), p.status::text, p.expires_at, p.report_count
  from public.pings p where p.id = v_ping_id;
end;
$$;
revoke all on function public.submit_ping_report(public.ping_category, text, text, text, text, double precision, double precision, jsonb, uuid) from public, anon;
grant execute on function public.submit_ping_report(public.ping_category, text, text, text, text, double precision, double precision, jsonb, uuid) to authenticated;



-- Notificações pessoais exibidas no perfil
create table if not exists public.user_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  ping_id uuid not null references public.pings(id) on delete cascade,
  kind text not null check (kind in ('ping_created', 'ping_confirmed')),
  title text not null,
  message text not null,
  created_at timestamptz not null default now(),
  constraint user_notifications_ping_kind_unique unique (user_id, ping_id, kind)
);

create index if not exists user_notifications_user_created_idx
  on public.user_notifications (user_id, created_at desc);

alter table public.user_notifications enable row level security;
revoke all on public.user_notifications from public, anon, authenticated;
grant select, delete on public.user_notifications to authenticated;

drop policy if exists "users read own notifications" on public.user_notifications;
create policy "users read own notifications" on public.user_notifications
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "users dismiss own notifications" on public.user_notifications;
create policy "users dismiss own notifications" on public.user_notifications
  for delete to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.notify_ping_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.user_notifications (user_id, ping_id, kind, title, message)
    values (
      new.author_id,
      new.id,
      'ping_created',
      'Ping publicado',
      'Seu ping entrou no mapa e já pode receber avaliações da comunidade.'
    )
    on conflict (user_id, ping_id, kind) do nothing;
  elsif old.status is distinct from new.status
    and new.status = 'verified'::public.ping_status then
    insert into public.user_notifications (user_id, ping_id, kind, title, message)
    values (
      new.author_id,
      new.id,
      'ping_confirmed',
      'Ping confirmado',
      'A comunidade reuniu sinais suficientes para confirmar seu ping.'
    )
    on conflict (user_id, ping_id, kind) do nothing;
  end if;

  return new;
end;
$$;

revoke all on function public.notify_ping_activity() from public, anon, authenticated;
drop trigger if exists notify_ping_activity on public.pings;
create trigger notify_ping_activity
  after insert or update on public.pings
  for each row execute function public.notify_ping_activity();

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'user_notifications'
    ) then
    execute 'alter publication supabase_realtime add table public.user_notifications';
  end if;
end;
$$;

-- Atualiza os pings antigos usando a regra de uma contribuição por conta.
do $$
declare v_ping record;
begin
  for v_ping in select id from public.pings loop
    perform public.refresh_ping_validation(v_ping.id);
  end loop;
end;
$$;

-- O perfil mantém os pings expirados no histórico.
create or replace function public.my_profile_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_summary jsonb;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;

  select jsonb_build_object(
    'display_name', pr.display_name,
    'created_at', pr.created_at,
    'reputation', coalesce((select sum(re.delta) from public.reputation_events re where re.user_id = v_user_id), 0),
    'pings', jsonb_build_object(
      'total', (select count(*) from public.pings p where p.author_id = v_user_id),
      'verified', (select count(*) from public.pings p where p.author_id = v_user_id and (p.expires_at is null or p.expires_at > now()) and p.status = 'verified'::public.ping_status),
      'disputed', (select count(*) from public.pings p where p.author_id = v_user_id and (p.expires_at is null or p.expires_at > now()) and p.status = 'disputed'::public.ping_status),
      'pending', (select count(*) from public.pings p where p.author_id = v_user_id and (p.expires_at is null or p.expires_at > now()) and p.status = 'pending'::public.ping_status),
      'expired', (select count(*) from public.pings p where p.author_id = v_user_id and p.expires_at <= now()),
      'items', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', own.id, 'title', own.title, 'category', own.category::text,
          'incident_type', own.incident_type,
          'incident_label', own.incident_label,
          'status', case when own.expires_at <= now() then 'expired' else own.status::text end,
          'created_at', own.created_at, 'last_reported_at', own.last_reported_at,
          'expires_at', own.expires_at, 'report_count', own.report_count,
          'validation_participants', own.validation_participants,
          'confirmations', (select count(*) from public.ping_votes v where v.ping_id = own.id and v.value = 1),
          'challenges', (select count(*) from public.ping_votes v where v.ping_id = own.id and v.value = -1)
        ) order by own.created_at desc)
        from (select p.* from public.pings p where p.author_id = v_user_id order by p.created_at desc limit 100) own
      ), '[]'::jsonb)
    ),
    'community_votes', (select count(*) from public.ping_votes v join public.pings p on p.id = v.ping_id where v.user_id = v_user_id and p.author_id <> v_user_id),
    'achievements', jsonb_build_array(
      jsonb_build_object('id', 'first_ping', 'title', 'Primeira contribuição', 'description', 'Você publicou seu primeiro ping.', 'progress', least((select count(*) from public.pings p where p.author_id = v_user_id), 1), 'target', 1, 'earned', exists(select 1 from public.pings p where p.author_id = v_user_id)),
      jsonb_build_object('id', 'five_pings', 'title', 'Presença no mapa', 'description', 'Publique cinco pings para contextualizar sua região.', 'progress', least((select count(*) from public.pings p where p.author_id = v_user_id), 5), 'target', 5, 'earned', (select count(*) from public.pings p where p.author_id = v_user_id) >= 5),
      jsonb_build_object('id', 'first_verified', 'title', 'Contribuição corroborada', 'description', 'Um ping seu recebeu status corroborado.', 'progress', least((select count(*) from public.pings p where p.author_id = v_user_id and p.status = 'verified'::public.ping_status), 1), 'target', 1, 'earned', exists(select 1 from public.pings p where p.author_id = v_user_id and p.status = 'verified'::public.ping_status)),
      jsonb_build_object('id', 'five_verified', 'title', 'Referência comunitária', 'description', 'Cinco pings seus foram corroborados.', 'progress', least((select count(*) from public.pings p where p.author_id = v_user_id and p.status = 'verified'::public.ping_status), 5), 'target', 5, 'earned', (select count(*) from public.pings p where p.author_id = v_user_id and p.status = 'verified'::public.ping_status) >= 5),
      jsonb_build_object('id', 'ten_votes', 'title', 'Voz da comunidade', 'description', 'Participe de dez avaliações em pings de outras pessoas.', 'progress', least((select count(*) from public.ping_votes v join public.pings p on p.id = v.ping_id where v.user_id = v_user_id and p.author_id <> v_user_id), 10), 'target', 10, 'earned', (select count(*) from public.ping_votes v join public.pings p on p.id = v.ping_id where v.user_id = v_user_id and p.author_id <> v_user_id) >= 10),
      jsonb_build_object('id', 'fifty_votes', 'title', 'Olhar atento', 'description', 'Participe de cinquenta avaliações em pings de outras pessoas.', 'progress', least((select count(*) from public.ping_votes v join public.pings p on p.id = v.ping_id where v.user_id = v_user_id and p.author_id <> v_user_id), 50), 'target', 50, 'earned', (select count(*) from public.ping_votes v join public.pings p on p.id = v.ping_id where v.user_id = v_user_id and p.author_id <> v_user_id) >= 50)
    ),
    'reputation_events', coalesce((select jsonb_agg(jsonb_build_object('reason', recent.reason, 'delta', recent.delta, 'created_at', recent.created_at) order by recent.created_at desc) from (select e.reason, e.delta, e.created_at from public.reputation_events e where e.user_id = v_user_id order by e.created_at desc limit 25) recent), '[]'::jsonb)
  ) into v_summary
  from public.profiles pr where pr.id = v_user_id;
  return v_summary;
end;
$$;
revoke all on function public.my_profile_summary() from public, anon;
grant execute on function public.my_profile_summary() to authenticated;
notify pgrst, 'reload schema';

-- Desenhos podem acompanhar qualquer categoria; Área exige um polígono.
-- Esta função também atualiza a criação de pings nos bancos já configurados.
create or replace function public.set_ping_area_center()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_point jsonb;
  v_count integer := 0;
  v_sum_lon numeric := 0;
  v_sum_lat numeric := 0;
  v_ring jsonb;
begin
  if new.category = 'area'::public.ping_category and new.area_geometry is null then
    raise exception 'A valid polygon is required for area pings';
  end if;
  if new.area_geometry is not null then
    if not public.is_valid_ping_area(new.area_geometry) then
      raise exception 'A valid polygon is required for area pings';
    end if;
    v_ring := new.area_geometry -> 'coordinates' -> 0;
    for v_point in select value from jsonb_array_elements(v_ring) with ordinality as points(value, position)
      where position < jsonb_array_length(v_ring)
    loop
      v_sum_lon := v_sum_lon + (v_point ->> 0)::numeric;
      v_sum_lat := v_sum_lat + (v_point ->> 1)::numeric;
      v_count := v_count + 1;
    end loop;
    new.longitude := (v_sum_lon / v_count)::double precision;
    new.latitude := (v_sum_lat / v_count)::double precision;
  end if;
  return new;
end;
$$;
revoke all on function public.set_ping_area_center() from public, anon, authenticated;

-- Etapa 012: promoção de administradores e moderação registrada no banco.
-- O operador concede a permissão de administrador pelo SQL Editor do Supabase.
-- A moderação passa por uma função que registra cada alteração no histórico.
create table if not exists public.ping_moderation_events (
  id uuid primary key default gen_random_uuid(),
  ping_id uuid references public.pings(id) on delete set null,
  admin_id uuid not null references public.profiles(id) on delete restrict,
  previous_status public.ping_status,
  new_status public.ping_status not null,
  note text check (note is null or char_length(note) <= 500),
  created_at timestamptz not null default now()
);
alter table public.pings add column if not exists moderation_status public.ping_status;
alter table public.ping_moderation_events enable row level security;
revoke all on public.ping_moderation_events from public, anon, authenticated;
drop policy if exists "admins read moderation history" on public.ping_moderation_events;
create policy "admins read moderation history" on public.ping_moderation_events
  for select to authenticated using ((select public.is_admin()));
grant select on public.ping_moderation_events to authenticated;

-- O cliente não altera o status diretamente; autores podem editar seus
-- pings pendentes e administradores moderam pela função abaixo.
revoke update (status) on public.pings from authenticated;
drop policy if exists "author edits pending ping or admin moderates" on public.pings;
drop policy if exists "authors edit own pending ping" on public.pings;
create policy "authors edit own pending ping" on public.pings for update to authenticated
  using (author_id = (select auth.uid()) and status = 'pending'::public.ping_status)
  with check (author_id = (select auth.uid()) and status = 'pending'::public.ping_status);

create or replace function public.refresh_ping_validation(p_ping_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_author_id uuid;
  v_category text;
  v_override public.ping_status;
  v_support integer := 0;
  v_challenges integer := 0;
  v_total integer := 0;
  v_status public.ping_status := 'pending'::public.ping_status;
begin
  select p.author_id, p.category::text, p.moderation_status into v_author_id, v_category, v_override
  from public.pings p where p.id = p_ping_id;
  if v_author_id is null then return; end if;

  select count(*) filter (where signal.value = 1)::integer,
         count(*) filter (where signal.value = -1)::integer
    into v_support, v_challenges
  from (
    select distinct on (signals.user_id) signals.user_id, signals.value
    from (
      select r.reporter_id as user_id, 1::smallint as value, 0 as priority
      from public.ping_reports r where r.ping_id = p_ping_id
      union all
      select v.user_id, v.value, 1 as priority
      from public.ping_votes v where v.ping_id = p_ping_id
    ) signals
    order by signals.user_id, signals.priority desc
  ) signal
  where signal.user_id <> v_author_id;

  v_total := v_support + v_challenges;
  if v_category = 'dangerous_place' and v_total >= 5 and v_support::numeric / v_total >= 0.75 then
    v_status := 'verified'::public.ping_status;
  elsif v_category = 'dangerous_place' and v_total >= 5 and v_challenges::numeric / v_total >= 0.75 then
    v_status := 'disputed'::public.ping_status;
  elsif v_category <> 'dangerous_place' and v_total >= 3 and v_support >= 3 and v_support::numeric / v_total >= 0.70 then
    v_status := 'verified'::public.ping_status;
  elsif v_category <> 'dangerous_place' and v_total >= 3 and v_challenges >= 3 and v_challenges::numeric / v_total >= 0.70 then
    v_status := 'disputed'::public.ping_status;
  end if;
  if v_override is not null then v_status := v_override; end if;

  update public.pings
  set status = v_status,
      validation_participants = v_total,
      validation_support = v_support,
      validation_challenges = v_challenges
  where id = p_ping_id
    and (status is distinct from v_status or validation_participants is distinct from v_total
      or validation_support is distinct from v_support or validation_challenges is distinct from v_challenges);
end;
$$;
revoke all on function public.refresh_ping_validation(uuid) from public, anon, authenticated;

create or replace function public.moderate_ping(
  p_ping_id uuid,
  p_status public.ping_status,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_id uuid := (select auth.uid());
  v_previous_status public.ping_status;
  v_expires_at timestamptz;
begin
  if v_admin_id is null or not public.is_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  if p_status not in ('pending'::public.ping_status, 'verified'::public.ping_status, 'disputed'::public.ping_status) then
    raise exception 'Invalid moderation status';
  end if;
  if p_note is not null and char_length(p_note) > 500 then
    raise exception 'Moderation note must be 500 characters or fewer';
  end if;

  select p.status, p.expires_at into v_previous_status, v_expires_at
  from public.pings p where p.id = p_ping_id for update;
  if not found then raise exception 'Ping not found'; end if;
  if v_expires_at is not null and v_expires_at <= now() then
    raise exception 'Expired pings remain in history and cannot be revalidated';
  end if;

  update public.pings
  set status = p_status,
      moderation_status = case when p_status = 'pending'::public.ping_status then null else p_status end,
      updated_at = now()
  where id = p_ping_id;
  insert into public.ping_moderation_events (ping_id, admin_id, previous_status, new_status, note)
  values (p_ping_id, v_admin_id, v_previous_status, p_status, nullif(btrim(p_note), ''));
end;
$$;
revoke all on function public.moderate_ping(uuid, public.ping_status, text) from public, anon;
grant execute on function public.moderate_ping(uuid, public.ping_status, text) to authenticated;

-- Para promover uma conta, execute no SQL Editor depois que ela for criada:
-- update public.profiles p set role = 'admin'::public.app_role
-- from auth.users u where p.id = u.id and lower(u.email) = lower('admin-email@example.com');
-- Para remover a permissão de administrador:
-- update public.profiles p set role = 'user'::public.app_role
-- from auth.users u where p.id = u.id and lower(u.email) = lower('admin-email@example.com');

-- Etapa 014: administradores podem excluir qualquer ping. Pings pendentes
-- são removidos ao expirar; pings confirmados/contestados permanecem no histórico.
drop policy if exists "author deletes own ping" on public.pings;
drop policy if exists "authors and admins delete pings" on public.pings;
create policy "authors and admins delete pings" on public.pings for delete to authenticated
using (author_id = (select auth.uid()) or (select public.is_admin()));

create or replace function public.purge_expired_unvalidated_pings()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer;
begin
  delete from public.pings
  where status = 'pending'::public.ping_status
    and expires_at <= now();
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;
revoke all on function public.purge_expired_unvalidated_pings() from public, anon;
grant execute on function public.purge_expired_unvalidated_pings() to authenticated;

-- Etapa 013: novos tipos de ocorrência e cores escolhidas por quem cria o ping.



alter table public.pings add column if not exists color text not null default '#267A57';
alter table public.pings drop constraint if exists pings_color_allowed;
alter table public.pings add constraint pings_color_allowed check (color in (
  '#267A57', '#2673A5', '#B74C3D', '#C08A22', '#7556A6', '#B74D83', '#536577', '#292A28'
));
grant select (color) on public.pings to anon, authenticated;

alter table public.pings drop constraint if exists pings_incident_type_valid;
alter table public.pings add constraint pings_incident_type_valid check (
  (category::text = 'traffic' and incident_type in ('traffic_general', 'traffic_accident', 'traffic_closure', 'traffic_pothole'))
  or (category::text = 'services' and incident_type in ('services_general', 'water_outage', 'power_outage', 'bad_sidewalk', 'fallen_tree', 'loose_wires', 'streetlight_outage', 'trash_accumulation', 'sewer_overflow'))
  or (category::text = 'safety' and incident_type in ('safety_general', 'flooding', 'gunfire', 'gunfire_noise'))
  or (category::text = 'community' and (incident_type = 'community_general' or incident_type ~ '^custom_[a-z0-9_]{1,55}$'))
  or (category::text = 'dangerous_place' and incident_type = 'dangerous_place')
  or (category::text = 'area' and incident_type = 'area_general')
);

-- O nome da ocorrência identifica o ping; a observação é opcional.

alter table public.pings drop constraint if exists pings_title_check;
alter table public.pings add constraint pings_title_check check (char_length(title) between 1 and 120);
alter table public.pings drop constraint if exists pings_description_check;
alter table public.pings add constraint pings_description_check check (char_length(description) <= 2000);
alter table public.ping_reports drop constraint if exists ping_reports_title_check;
alter table public.ping_reports add constraint ping_reports_title_check check (char_length(title) between 1 and 120);
alter table public.ping_reports drop constraint if exists ping_reports_description_check;
alter table public.ping_reports add constraint ping_reports_description_check check (char_length(description) <= 2000);

drop function if exists public.submit_ping_report(public.ping_category, text, text, text, text, double precision, double precision, jsonb, uuid);
drop function if exists public.submit_ping_report(public.ping_category, text, text, text, text, text, double precision, double precision, jsonb, uuid);
create function public.submit_ping_report(
  p_category public.ping_category,
  p_event_type text,
  p_event_label text,
  p_description text,
  p_color text,
  p_latitude double precision,
  p_longitude double precision,
  p_area_geometry jsonb default null,
  p_existing_ping_id uuid default null
)
returns table (ping_id uuid, grouped boolean, status text, expires_at timestamptz, report_count integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_ping_id uuid;
  v_is_area boolean := p_area_geometry is not null;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if char_length(btrim(coalesce(p_description, ''))) > 2000 then raise exception 'Description must be at most 2000 characters'; end if;
  if p_event_label is null or char_length(btrim(p_event_label)) not between 1 and 80 then raise exception 'Incident label must be between 1 and 80 characters'; end if;
  if p_color is null or p_color not in ('#267A57', '#2673A5', '#B74C3D', '#C08A22', '#7556A6', '#B74D83', '#536577', '#292A28') then raise exception 'Invalid ping color'; end if;
  if p_latitude is null or p_longitude is null or p_latitude not between -90 and 90 or p_longitude not between -180 and 180 then raise exception 'Invalid coordinates'; end if;
  if not (
    (p_category::text = 'traffic' and p_event_type in ('traffic_general', 'traffic_accident', 'traffic_closure', 'traffic_pothole'))
    or (p_category::text = 'services' and p_event_type in ('services_general', 'water_outage', 'power_outage', 'bad_sidewalk', 'fallen_tree', 'loose_wires', 'streetlight_outage', 'trash_accumulation', 'sewer_overflow'))
    or (p_category::text = 'safety' and p_event_type in ('safety_general', 'flooding', 'gunfire', 'gunfire_noise'))
    or (p_category::text = 'community' and (p_event_type = 'community_general' or p_event_type ~ '^custom_[a-z0-9_]{1,55}$'))
    or (p_category::text = 'dangerous_place' and p_event_type = 'dangerous_place')
    or (p_category::text = 'area' and p_event_type = 'area_general')
  ) then raise exception 'Invalid incident type for this category'; end if;
  if p_category::text = 'area' and p_area_geometry is null then raise exception 'Area pings require a drawn area'; end if;
  if p_area_geometry is not null and not public.is_valid_ping_area(p_area_geometry) then raise exception 'Invalid area geometry'; end if;

  if p_existing_ping_id is not null then
    if not exists (
      select 1 from public.pings p
      where p.id = p_existing_ping_id
        and p.category = p_category
        and p.incident_type = p_event_type
        and (p.expires_at is null or p.expires_at > now())
        and p.last_reported_at >= now() - public.ping_group_window(p.category::text, p.incident_type)
        and not exists (select 1 from public.ping_reports r where r.ping_id = p.id and r.reporter_id = v_user_id)
        and 6371000 * 2 * asin(least(1::double precision, sqrt(
          power(sin(radians(p.latitude - p_latitude) / 2), 2)
          + cos(radians(p_latitude)) * cos(radians(p.latitude)) * power(sin(radians(p.longitude - p_longitude) / 2), 2)
        ))) <= public.ping_group_radius(p.category::text, p.incident_type, v_is_area or p.area_geometry is not null)
    ) then raise exception 'This ping is no longer a matching active event'; end if;
    v_ping_id := p_existing_ping_id;
  else
    insert into public.pings (author_id, category, incident_type, incident_label, title, description, latitude, longitude, area_geometry, color, last_reported_at, expires_at)
    values (v_user_id, p_category, p_event_type, btrim(p_event_label), btrim(p_event_label), btrim(coalesce(p_description, '')), p_latitude, p_longitude, p_area_geometry, p_color, now(), now() + public.ping_ttl(p_category::text, p_event_type))
    returning id into v_ping_id;
  end if;

  insert into public.ping_reports (ping_id, reporter_id, title, description, incident_label, latitude, longitude, area_geometry)
  values (v_ping_id, v_user_id, btrim(p_event_label), btrim(coalesce(p_description, '')), btrim(p_event_label), p_latitude, p_longitude, p_area_geometry)
  on conflict on constraint ping_reports_ping_id_reporter_id_key do nothing;
  if not found then raise exception 'You have already reported this event'; end if;

  return query select p.id, coalesce(p.id = p_existing_ping_id, false), p.status::text, p.expires_at, p.report_count
  from public.pings p where p.id = v_ping_id;
end;
$$;
revoke all on function public.submit_ping_report(public.ping_category, text, text, text, text, double precision, double precision, jsonb, uuid) from public, anon;
grant execute on function public.submit_ping_report(public.ping_category, text, text, text, text, double precision, double precision, jsonb, uuid) to authenticated;

create or replace function public.is_persistent_ping_type(p_event_type text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_event_type = any(array[
    'traffic_pothole', 'sunken_asphalt', 'bad_sidewalk', 'fallen_tree', 'loose_wires',
    'streetlight_outage', 'trash_accumulation', 'sewer_overflow', 'open_drain', 'water_leak',
    'fallen_tree_risk', 'fallen_pole', 'illegal_dumping', 'water_pollution',
    'missed_trash_collection', 'public_unit_closed', 'public_service_disruption',
    'water_outage', 'power_outage', 'dangerous_place'
  ]::text[]), false);
$$;
revoke all on function public.is_persistent_ping_type(text) from public, anon, authenticated;

create or replace function public.ping_ttl(p_category text, p_event_type text)
returns interval
language sql
immutable
set search_path = ''
as $$
  select case
    when p_category = 'dangerous_place' then null
    when public.is_persistent_ping_type(p_event_type) then interval '30 days'
    when p_event_type = 'flooding' then interval '6 hours'
    when p_event_type = 'gunfire' then interval '60 minutes'
    when p_event_type = 'gunfire_noise' then interval '2 hours'
    when p_category = 'traffic' then interval '3 hours'
    when p_category = 'services' then interval '12 hours'
    when p_category = 'safety' then interval '4 hours'
    when p_category = 'community' then interval '24 hours'
    when p_category = 'dangerous_place' then interval '30 days'
    when p_category = 'area' then interval '7 days'
    else interval '24 hours'
  end;
$$;
revoke all on function public.ping_ttl(text, text) from public, anon, authenticated;

create or replace function public.ping_group_window(p_category text, p_event_type text)
returns interval
language sql
immutable
set search_path = ''
as $$
  select case
    when public.is_persistent_ping_type(p_event_type) then interval '30 days'
    when p_event_type = 'flooding' then interval '12 hours'
    when p_event_type = 'gunfire' then interval '2 hours'
    when p_event_type = 'gunfire_noise' then interval '4 hours'
    when p_category = 'traffic' then interval '3 hours'
    when p_category = 'services' then interval '12 hours'
    when p_category = 'safety' then interval '4 hours'
    when p_category = 'community' then interval '24 hours'
    when p_category = 'dangerous_place' then interval '30 days'
    when p_category = 'area' then interval '7 days'
    else interval '24 hours'
  end;
$$;
revoke all on function public.ping_group_window(text, text) from public, anon, authenticated;

create table if not exists public.ping_reconfirmations (
  ping_id uuid not null references public.pings(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  last_confirmed_at timestamptz not null default now(),
  primary key (ping_id, user_id)
);
alter table public.ping_reconfirmations enable row level security;
revoke all on public.ping_reconfirmations from public, anon, authenticated;

update public.pings p
set expires_at = p.last_reported_at + interval '30 days'
where public.is_persistent_ping_type(p.incident_type)
  and (p.expires_at is null or p.expires_at > now());

create or replace function public.confirm_ping_still_exists(p_ping_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_category text;
  v_event_type text;
  v_last_reported_at timestamptz;
  v_expires_at timestamptz;
  v_last_user_confirmation timestamptz;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;

  select p.category::text, p.incident_type, p.last_reported_at, p.expires_at
  into v_category, v_event_type, v_last_reported_at, v_expires_at
  from public.pings p
  where p.id = p_ping_id
  for update;
  if not found then raise exception 'Ping not found'; end if;
  if not public.is_persistent_ping_type(v_event_type) then raise exception 'This ping does not need a long-term confirmation'; end if;
  if v_expires_at is not null and v_expires_at <= now() then raise exception 'This ping has already moved to history'; end if;
  if v_last_reported_at > now() - interval '7 days' then raise exception 'This ping confirmation is not due'; end if;

  select r.last_confirmed_at into v_last_user_confirmation
  from public.ping_reconfirmations r
  where r.ping_id = p_ping_id and r.user_id = v_user_id;
  if v_last_user_confirmation >= now() - interval '30 days' then
    raise exception 'You already confirmed this ping recently';
  end if;

  insert into public.ping_reconfirmations (ping_id, user_id, last_confirmed_at)
  values (p_ping_id, v_user_id, now())
  on conflict (ping_id, user_id) do update set last_confirmed_at = excluded.last_confirmed_at;

  update public.pings
  set last_reported_at = now(), expires_at = now() + public.ping_ttl(v_category, v_event_type)
  where id = p_ping_id;
end;
$$;
revoke all on function public.confirm_ping_still_exists(uuid) from public, anon;
grant execute on function public.confirm_ping_still_exists(uuid) to authenticated;
notify pgrst, 'reload schema';

alter table public.pings drop constraint if exists pings_incident_type_valid;
alter table public.pings add constraint pings_incident_type_valid check (
  (category::text = 'traffic' and incident_type in (
    'traffic_general', 'traffic_accident', 'traffic_closure', 'traffic_pothole',
    'traffic_congestion', 'traffic_signage_damaged', 'traffic_signal_outage',
    'bike_lane_blocked', 'crosswalk_faded', 'bus_stop_damaged', 'train_ferry_disruption', 'sunken_asphalt'
  ))
  or (category::text = 'services' and incident_type in (
    'services_general', 'water_outage', 'power_outage', 'bad_sidewalk', 'fallen_tree', 'loose_wires',
    'streetlight_outage', 'trash_accumulation', 'sewer_overflow', 'open_drain', 'water_leak',
    'fallen_tree_risk', 'fallen_pole', 'illegal_dumping', 'water_pollution', 'missed_trash_collection',
    'public_unit_closed', 'public_service_disruption'
  ))
  or (category::text = 'safety' and incident_type in (
    'safety_general', 'flooding', 'gunfire', 'gunfire_noise', 'fire_smoke', 'landslide_risk'
  ))
  or (category::text = 'community' and incident_type in (
    'community_general', 'lost_item', 'found_item', 'community_event', 'donation_support_point'
  ))
  or (category::text = 'community' and incident_type ~ '^custom_[a-z0-9_]{1,55}$')
  or (category::text = 'dangerous_place' and incident_type = 'dangerous_place')
  or (category::text = 'area' and incident_type = 'area_general')
);

create or replace function public.submit_ping_report(
  p_category public.ping_category,
  p_event_type text,
  p_event_label text,
  p_description text,
  p_color text,
  p_latitude double precision,
  p_longitude double precision,
  p_area_geometry jsonb default null,
  p_existing_ping_id uuid default null
)
returns table (ping_id uuid, grouped boolean, status text, expires_at timestamptz, report_count integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_ping_id uuid;
  v_is_area boolean := p_area_geometry is not null;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if char_length(btrim(coalesce(p_description, ''))) > 2000 then raise exception 'Description must be at most 2000 characters'; end if;
  if p_event_label is null or char_length(btrim(p_event_label)) not between 1 and 80 then raise exception 'Incident label must be between 1 and 80 characters'; end if;
  if p_color is null or p_color not in ('#267A57', '#2673A5', '#B74C3D', '#C08A22', '#7556A6', '#B74D83', '#536577', '#292A28') then raise exception 'Invalid ping color'; end if;
  if p_latitude is null or p_longitude is null or p_latitude not between -90 and 90 or p_longitude not between -180 and 180 then raise exception 'Invalid coordinates'; end if;
  if not (
    (p_category::text = 'traffic' and p_event_type in (
      'traffic_general', 'traffic_accident', 'traffic_closure', 'traffic_pothole',
      'traffic_congestion', 'traffic_signage_damaged', 'traffic_signal_outage',
      'bike_lane_blocked', 'crosswalk_faded', 'bus_stop_damaged', 'train_ferry_disruption', 'sunken_asphalt'
    ))
    or (p_category::text = 'services' and p_event_type in (
      'services_general', 'water_outage', 'power_outage', 'bad_sidewalk', 'fallen_tree', 'loose_wires',
      'streetlight_outage', 'trash_accumulation', 'sewer_overflow', 'open_drain', 'water_leak',
      'fallen_tree_risk', 'fallen_pole', 'illegal_dumping', 'water_pollution', 'missed_trash_collection',
      'public_unit_closed', 'public_service_disruption'
    ))
    or (p_category::text = 'safety' and p_event_type in (
      'safety_general', 'flooding', 'gunfire', 'gunfire_noise', 'fire_smoke', 'landslide_risk'
    ))
    or (p_category::text = 'community' and p_event_type in (
      'community_general', 'lost_item', 'found_item', 'community_event', 'donation_support_point'
    ))
    or (p_category::text = 'community' and p_event_type ~ '^custom_[a-z0-9_]{1,55}$')
    or (p_category::text = 'dangerous_place' and p_event_type = 'dangerous_place')
    or (p_category::text = 'area' and p_event_type = 'area_general')
  ) then raise exception 'Invalid incident type for this category'; end if;
  if p_category::text = 'area' and p_area_geometry is null then raise exception 'Area pings require a drawn area'; end if;
  if p_area_geometry is not null and not public.is_valid_ping_area(p_area_geometry) then raise exception 'Invalid area geometry'; end if;

  if p_existing_ping_id is not null then
    if not exists (
      select 1 from public.pings p
      where p.id = p_existing_ping_id
        and p.category = p_category
        and p.incident_type = p_event_type
        and (p.expires_at is null or p.expires_at > now())
        and p.last_reported_at >= now() - public.ping_group_window(p.category::text, p.incident_type)
        and not exists (select 1 from public.ping_reports r where r.ping_id = p.id and r.reporter_id = v_user_id)
        and 6371000 * 2 * asin(least(1::double precision, sqrt(
          power(sin(radians(p.latitude - p_latitude) / 2), 2)
          + cos(radians(p_latitude)) * cos(radians(p.latitude)) * power(sin(radians(p.longitude - p_longitude) / 2), 2)
        ))) <= public.ping_group_radius(p.category::text, p.incident_type, v_is_area or p.area_geometry is not null)
    ) then raise exception 'This ping is no longer a matching active event'; end if;
    v_ping_id := p_existing_ping_id;
  else
    insert into public.pings (author_id, category, incident_type, incident_label, title, description, latitude, longitude, area_geometry, color, last_reported_at, expires_at)
    values (v_user_id, p_category, p_event_type, btrim(p_event_label), btrim(p_event_label), btrim(coalesce(p_description, '')), p_latitude, p_longitude, p_area_geometry, p_color, now(), now() + public.ping_ttl(p_category::text, p_event_type))
    returning id into v_ping_id;
  end if;

  insert into public.ping_reports (ping_id, reporter_id, title, description, incident_label, latitude, longitude, area_geometry)
  values (v_ping_id, v_user_id, btrim(p_event_label), btrim(coalesce(p_description, '')), btrim(p_event_label), p_latitude, p_longitude, p_area_geometry)
  on conflict on constraint ping_reports_ping_id_reporter_id_key do nothing;
  if not found then raise exception 'You have already reported this event'; end if;

  return query select p.id, coalesce(p.id = p_existing_ping_id, false), p.status::text, p.expires_at, p.report_count
  from public.pings p where p.id = v_ping_id;
end;
$$;
revoke all on function public.submit_ping_report(public.ping_category, text, text, text, text, double precision, double precision, jsonb, uuid) from public, anon;
grant execute on function public.submit_ping_report(public.ping_category, text, text, text, text, double precision, double precision, jsonb, uuid) to authenticated;
notify pgrst, 'reload schema';


-- Etapa 202612010001: validação rigorosa e sem expiração automática para Local perigoso.
-- Reaplicar esta etapa não altera as demais categorias.
alter table public.pings alter column expires_at drop not null;
update public.pings set expires_at = null where category::text = 'dangerous_place' and expires_at > now();
select public.refresh_ping_validation(id) from public.pings where category::text = 'dangerous_place' and expires_at is null;
notify pgrst, 'reload schema';
