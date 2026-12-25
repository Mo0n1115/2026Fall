-- The database of 틈 (Supabase, Postgres). Running this file once in the SQL editor of an empty project
-- sets up everything the server functions use; it holds no data.
-- Only the server reaches these tables, with the service role key: row level security is on without
-- any policy, and the public roles have no rights.
-- subway_times is filled separately, from the file made by scripts/build_timetable.py.

create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  -- Raised by a password reset; sessions made before it stop counting.
  session_version integer not null default 0
);

-- Ways in to an account. provider_id is the provider's number for the user, or the user name.
create table public.identities (
  provider text not null check (provider in ('kakao', 'google', 'local')),
  provider_id text not null check (length(provider_id) between 1 and 64),
  account_id uuid not null references public.accounts (id) on delete cascade,
  secret text, -- password hash, local only
  attempts integer not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  email text check (length(email) <= 254), -- confirmed address, local only
  primary key (provider, provider_id)
);
create index identities_account on public.identities (account_id);
create unique index identities_email on public.identities (email) where email is not null;

create table public.saved_routes (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 40),
  places jsonb not null check (length(places::text) <= 600),
  preference text not null default 'comfort' check (preference in ('comfort', 'fast')),
  created_at timestamptz not null default now(),
  account_id uuid references public.accounts (id) on delete cascade
);
create index saved_routes_account on public.saved_routes (account_id, created_at desc);

-- One-time links sent by mail; only the hash of the token is kept.
create table public.email_tokens (
  hash text primary key,
  purpose text not null check (purpose in ('verify', 'reset')),
  provider text not null default 'local' check (provider = 'local'),
  username text not null,
  email text not null,
  expires_at timestamptz not null default now() + interval '30 minutes',
  foreign key (provider, username) references public.identities (provider, provider_id) on delete cascade
);
create index email_tokens_user on public.email_tokens (provider, username);

-- Mails of the last day, by hashed address, for the sending limits.
create table public.mail_log (
  recipient text not null,
  kind text not null,
  sent_at timestamptz not null default now()
);
create index mail_log_time on public.mail_log (sent_at);

-- Times of the last day's sign-ups, for the sign-up limit.
create table public.signup_log (asked_at timestamptz not null default now());
create index signup_log_time on public.signup_log (asked_at);

-- Openly licensed answers: timetables (TAGO) for a month, doors at the exits (Seoul Metro) for a week.
create table public.tago_cache (
  cache_key text primary key check (length(cache_key) <= 80),
  rows jsonb not null,
  fetched_at timestamptz not null default now()
);

-- Seoul Metro's timetable, lines 1-9: "hhmm,destination[,express]" joined by ";".
create table public.subway_times (
  line text not null,
  station text not null,
  day text not null,
  dir text not null,
  times text not null,
  primary key (line, station, day, dir)
);

-- How many people were pointed to each car of a line 4 train, per boarding station, direction and
-- ten minutes of boarding time. Counts only: nothing here tells who asked or where they are going.
create table public.car_claims (
  station text not null check (length(station) <= 20),
  way smallint not null check (way in (1, 2)),
  slot integer not null, -- boarding time, in ten-minute steps since 1970
  counts integer[] not null default array_fill(0, array[10]),
  primary key (station, way, slot)
);

-- Points one more person to a car. p_cars are the cars worth recommending, best first, and p_loads
-- their usual load in %. A person adds 100/160 % (160 to a car); the first car is left only for one
-- that is then at least 1.5 % emptier. Counts are dropped an hour after boarding.
create function public.claim_car(p_station text, p_way integer, p_slot integer, p_cars integer[], p_loads integer[]) returns integer
language plpgsql set search_path to '' as $$
declare taken integer[]; pick integer; first_load numeric; pick_load numeric;
begin
  perform pg_advisory_xact_lock(771003);
  delete from public.car_claims where slot < floor(extract(epoch from now()) / 600) - 6;
  insert into public.car_claims (station, way, slot) values (p_station, p_way, p_slot) on conflict do nothing;
  select counts into taken from public.car_claims where station = p_station and way = p_way and slot = p_slot;
  first_load := p_loads[1] + taken[p_cars[1]] * 0.625;
  select c.car, c.load + taken[c.car] * 0.625 into pick, pick_load
    from unnest(p_cars, p_loads) with ordinality as c(car, load, n) order by 2, c.n limit 1;
  if first_load - pick_load < 1.5 then pick := p_cars[1]; end if;
  update public.car_claims set counts[pick] = counts[pick] + 1 where station = p_station and way = p_way and slot = p_slot;
  return pick;
end $$;

-- Notices shown over the map. Edited by hand in the Supabase table editor; the site follows within
-- about a minute, without a deploy. A closed one is back on the next visit, or the next day when
-- 오늘 더 보지 않기 was ticked; that is remembered by id on each device.
create table public.notices (
  id bigint generated always as identity primary key,
  visible boolean not null default true,
  title text not null check (length(btrim(title)) between 1 and 60),
  body text not null default '' check (length(body) <= 600),
  icon text not null default 'alert' check (icon in ('alert', 'train', 'bus', 'clock')),
  position integer not null default 0,
  created_at timestamptz not null default now()
);
comment on table public.notices is '틈 앱의 공지사항. 한 번에 5개까지 표시합니다. 고치면 1분쯤 뒤 사이트에 반영됩니다. 닫으면 다음 방문 때, 오늘 더 보지 않기를 고르면 다음 날 다시 보입니다.';
comment on column public.notices.visible is '끄면(false) 사이트에서 사라집니다.';
comment on column public.notices.title is '제목, 60자까지';
comment on column public.notices.body is '내용, 600자까지. 줄을 바꾸면 문단이 나뉩니다.';
comment on column public.notices.icon is 'alert(주의), train(지하철), bus(버스), clock(시간)';
comment on column public.notices.position is '작은 숫자가 위에 나옵니다.';

-- One password attempt. Returns nothing while locked; the fifth attempt in a row locks for 15 minutes.
create function public.claim_attempt(p_name text) returns table (account_id uuid, secret text)
language sql set search_path to '' as $$
  update public.identities i set
    attempts = case when i.locked_until is not null then 1 else i.attempts + 1 end,
    locked_until = case when i.locked_until is null and i.attempts + 1 >= 5 then now() + interval '15 minutes' else null end
  where i.provider = 'local' and i.provider_id = p_name and (i.locked_until is null or i.locked_until < now())
  returning i.account_id, i.secret;
$$;

-- Room for one more mail? Per address 1 a minute and 5 a day; 90 a day in all, 50 of them confirmations.
create function public.claim_mail(p_kind text, p_to text) returns boolean
language plpgsql set search_path to '' as $$
begin
  perform pg_advisory_xact_lock(771001);
  delete from public.mail_log where sent_at < now() - interval '1 day';
  -- Expired links hold addresses that were never confirmed.
  delete from public.email_tokens where expires_at < now();
  if exists (select 1 from public.mail_log where recipient = p_to and sent_at > now() - interval '1 minute')
    or (select count(*) from public.mail_log where recipient = p_to) >= 5
    or (select count(*) from public.mail_log) >= 90
    or (p_kind = 'verify' and (select count(*) from public.mail_log where kind = 'verify') >= 50)
  then return false; end if;
  insert into public.mail_log (recipient, kind) values (p_to, p_kind);
  return true;
end $$;

-- Room for one more user name? 60 an hour and 300 a day, across everyone.
-- Counted when asked, not when the account is stored, so parallel requests cannot slip past.
create function public.claim_signup() returns boolean
language plpgsql set search_path to '' as $$
begin
  perform pg_advisory_xact_lock(771002);
  delete from public.signup_log where asked_at < now() - interval '1 day';
  if (select count(*) from public.signup_log where asked_at > now() - interval '1 hour') >= 60
    or (select count(*) from public.signup_log) >= 300
  then return false; end if;
  insert into public.signup_log default values;
  return true;
end $$;

-- The account of a Kakao or Google user, made when it is connected to a user name.
create function public.ensure_identity(p_provider text, p_id text) returns uuid
language plpgsql set search_path to '' as $$
declare found uuid; made uuid;
begin
  select account_id into found from public.identities where provider = p_provider and provider_id = p_id;
  if found is not null then return found; end if;
  insert into public.accounts default values returning id into made;
  insert into public.identities (provider, provider_id, account_id) values (p_provider, p_id, made) on conflict do nothing;
  select account_id into found from public.identities where provider = p_provider and provider_id = p_id;
  if found <> made then delete from public.accounts where id = made; end if;
  return found;
end $$;

create function public.merge_accounts(keep uuid, gone uuid) returns void
language plpgsql set search_path to '' as $$
begin
  if keep = gone then return; end if;
  perform 1 from public.accounts where id = keep for update;
  if not found then raise exception 'no such account'; end if;
  update public.identities set account_id = keep where account_id = gone;
  update public.saved_routes set account_id = keep where account_id = gone;
  delete from public.accounts where id = gone;
end $$;

create function public.verify_email(p_hash text) returns text
language plpgsql set search_path to '' as $$
declare t public.email_tokens;
begin
  delete from public.email_tokens where hash = p_hash and purpose = 'verify' and expires_at > now() returning * into t;
  if t.hash is null then return 'invalid'; end if;
  begin
    update public.identities set email = t.email where provider = 'local' and provider_id = t.username;
  exception when unique_violation then return 'taken';
  end;
  -- Links sent to an earlier address stop working.
  delete from public.email_tokens where username = t.username;
  return 'ok';
end $$;

create function public.reset_password(p_hash text, p_secret text) returns boolean
language plpgsql set search_path to '' as $$
declare t public.email_tokens; acct uuid;
begin
  delete from public.email_tokens where hash = p_hash and purpose = 'reset' and expires_at > now() returning * into t;
  if t.hash is null then return false; end if;
  update public.identities set secret = p_secret, attempts = 0, locked_until = null
    where provider = 'local' and provider_id = t.username returning account_id into acct;
  update public.accounts set session_version = session_version + 1 where id = acct;
  delete from public.email_tokens where username = t.username;
  return true;
end $$;

-- Push messages along a trip: what a device waits for now (its next train or bus, getting off, or the
-- time to arrive on foot), until that is over. No account, route or position is kept with it.
create table public.ride_alerts (
  id text primary key check (length(id) = 64), -- SHA-256 of the push address
  endpoint text not null check (length(endpoint) <= 1000),
  p256dh text not null check (length(p256dh) <= 100),
  auth text not null check (length(auth) <= 40),
  goal text not null check (goal in ('BOARD', 'ALIGHT', 'ARRIVE')),
  kind text not null check (kind in ('SUBWAY', 'BUS', 'WALK')),
  place text not null check (length(place) <= 30), -- what is asked about: a line, a station or a stop number
  vehicle text not null check (length(vehicle) <= 12),
  stop text not null check (length(stop) <= 40), -- where to get on or off
  label text not null default '' check (length(label) <= 40), -- the vehicle in words, to get on
  after text not null default '' check (length(after) <= 80), -- where to walk after getting off
  walk integer check (walk between 0 and 14400), -- seconds from there to the destination, after the last ride
  before text[] not null default '{}' check (cardinality(before) <= 2), -- the stations before the stop, nearest first
  due_at timestamptz not null, -- when the vehicle should be there
  check_at timestamptz not null, -- when to look at the vehicle next
  misses smallint not null default 0,
  lost boolean not null default false, -- told that the vehicle cannot be found
  told boolean not null default false, -- told to get ready to get off
  near smallint not null default 0, -- looks since it was first seen close to the stop
  expires_at timestamptz not null
);
create index ride_alerts_check on public.ride_alerts (check_at);

-- How often the alerts asked each source today; they may use only a part of the daily limits.
create table public.alert_calls (
  day date not null,
  source text not null check (source in ('SUBWAY', 'BUS')),
  calls integer not null default 0,
  primary key (day, source)
);

-- The same ride sent again keeps what is known of it, and is never looked at later than before.
create function public.save_ride_alert(p jsonb) returns boolean
language plpgsql set search_path to '' as $$
declare v_same boolean;
begin
  perform pg_advisory_xact_lock(771004);
  select (goal, kind, place, vehicle, stop) = (p->>'goal', p->>'kind', p->>'place', p->>'vehicle', p->>'stop') into v_same from public.ride_alerts where id = p->>'id' and kind <> 'WALK';
  v_same := coalesce(v_same, false);
  if (select count(*) from public.ride_alerts where id <> p->>'id') >= 300 then return false; end if;
  insert into public.ride_alerts as r (id, endpoint, p256dh, auth, goal, kind, place, vehicle, stop, label, after, walk, before, due_at, check_at, expires_at)
    values (p->>'id', p->>'endpoint', p->>'p256dh', p->>'auth', p->>'goal', p->>'kind', p->>'place', p->>'vehicle', p->>'stop', p->>'label', p->>'after', (p->>'walk')::integer,
      array(select jsonb_array_elements_text(p->'before')), (p->>'due_at')::timestamptz, (p->>'check_at')::timestamptz, (p->>'expires_at')::timestamptz)
    on conflict (id) do update set endpoint = excluded.endpoint, p256dh = excluded.p256dh, auth = excluded.auth,
      lost = r.lost and v_same, told = r.told and v_same, near = case when v_same then r.near else 0 end,
      misses = 0, goal = excluded.goal, kind = excluded.kind, place = excluded.place, vehicle = excluded.vehicle, stop = excluded.stop, label = excluded.label, after = excluded.after, walk = excluded.walk, before = excluded.before,
      due_at = case when v_same then least(r.due_at, excluded.due_at) else excluded.due_at end,
      check_at = case when v_same then least(r.check_at, excluded.check_at) else excluded.check_at end, expires_at = excluded.expires_at;
  return true;
end $$;

-- The rides to look at now. Each is handed out once: whoever asks again within a minute gets nothing.
create function public.claim_ride_alerts() returns setof public.ride_alerts
language sql set search_path to '' as $$
  update public.ride_alerts set check_at = now() + interval '1 minute'
    where id in (select id from public.ride_alerts where check_at <= now() order by check_at limit 100 for update skip locked)
    returning *;
$$;

create function public.use_alert_call(p_source text, p_limit integer) returns boolean
language plpgsql set search_path to '' as $$
declare today date := (now() at time zone 'Asia/Seoul')::date;
begin
  delete from public.alert_calls where day < today;
  insert into public.alert_calls as c (day, source, calls) values (today, p_source, 1)
    on conflict (day, source) do update set calls = c.calls + 1 where c.calls < p_limit;
  return found;
end $$;

-- Runs every 30 seconds, and calls the site only while a ride is due: an idle day costs nothing there.
create function public.wake_ride_alerts() returns void
language plpgsql set search_path to '' as $$
begin
  delete from public.ride_alerts where expires_at < now();
  if exists (select 1 from public.ride_alerts where check_at <= now()) then
    perform net.http_post(url := 'https://teum.m0on1115.com/api/alerts/tick', body := '{}'::jsonb, timeout_milliseconds := 20000);
  end if;
end $$;

alter table public.accounts enable row level security;
alter table public.identities enable row level security;
alter table public.saved_routes enable row level security;
alter table public.email_tokens enable row level security;
alter table public.mail_log enable row level security;
alter table public.signup_log enable row level security;
alter table public.tago_cache enable row level security;
alter table public.subway_times enable row level security;
alter table public.car_claims enable row level security;
alter table public.notices enable row level security;
alter table public.ride_alerts enable row level security;
alter table public.alert_calls enable row level security;

revoke all on all tables in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
grant all on all tables in schema public to service_role;
grant execute on all functions in schema public to service_role;

create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('wake-ride-alerts', '30 seconds', 'select public.wake_ride_alerts()');
select cron.schedule('trim-cron-log', '17 18 * * *', $$delete from cron.job_run_details where end_time < now() - interval '1 day'$$);
