-- Migração para validação rigorosa e validade indeterminada de Local perigoso.
-- Aplicar uma vez no SQL Editor do Supabase após o deploy do cliente atualizado.
-- Mantém pings já expirados no histórico; atualiza somente os Local perigoso ainda ativos.

begin;
alter table public.pings alter column expires_at drop not null;
update public.pings set expires_at = null where category::text = 'dangerous_place' and expires_at > now();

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

create or replace function public.find_similar_pings(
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

update public.pings set expires_at = null where category::text = 'dangerous_place' and expires_at > now();
select public.refresh_ping_validation(id) from public.pings where category::text = 'dangerous_place' and expires_at is null;
notify pgrst, 'reload schema';
commit;