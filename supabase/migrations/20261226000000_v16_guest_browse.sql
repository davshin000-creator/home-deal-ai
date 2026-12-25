
create table if not exists public.nestrova_guest_browse_v16 (
  id bigint generated always as identity primary key,
  guest_key text not null check (guest_key ~ '^[0-9a-f]{64}$'),
  reserved_at timestamptz not null default now()
);

alter table public.nestrova_guest_browse_v16 enable row level security;

revoke all on table public.nestrova_guest_browse_v16
from public, anon, authenticated;

create index if not exists nestrova_guest_browse_v16_time
on public.nestrova_guest_browse_v16 (reserved_at);

create index if not exists nestrova_guest_browse_v16_guest_time
on public.nestrova_guest_browse_v16 (guest_key, reserved_at);

create or replace function public.reserve_nestrova_guest_browse_v16(
  p_guest_key text,
  p_month_cap integer
) returns boolean
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  day_start timestamptz :=
    date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';

  month_start timestamptz :=
    date_trunc('month', now() at time zone 'UTC') at time zone 'UTC';
begin
  if p_guest_key is null
    or p_guest_key !~ '^[0-9a-f]{64}$'
    or p_month_cap is null
    or p_month_cap < 1
    or p_month_cap > 20 then
    return false;
  end if;

  perform pg_advisory_xact_lock(1620261231::bigint);

  delete from public.nestrova_guest_browse_v16
  where reserved_at < now() - interval '35 days';

  if (select count(*)
      from public.nestrova_guest_browse_v16
      where reserved_at >= month_start) >= p_month_cap

    or (select count(*)
        from public.nestrova_guest_browse_v16
        where reserved_at >= day_start) >= 2

    or exists (
        select 1 from public.nestrova_guest_browse_v16
        where reserved_at >= day_start
          and guest_key = p_guest_key
    )
  then
    return false;
  end if;

  insert into public.nestrova_guest_browse_v16 (guest_key)
  values (p_guest_key);

  return true;
end;
$$;

revoke all on function
public.reserve_nestrova_guest_browse_v16(text, integer)
from public, anon, authenticated;

grant execute on function
public.reserve_nestrova_guest_browse_v16(text, integer)
to service_role;
