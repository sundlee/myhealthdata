-- 식사 기록과 CGM 데이터 스키마. 모든 테이블에 RLS를 켠다.

create table meals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  eaten_at timestamptz not null,
  kind text not null check (kind in ('meal', 'supplement')),
  time_precise boolean not null default true,
  unknown boolean not null default false,
  note text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  legacy_key text unique null
);

create table meal_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  meal_id uuid not null references meals(id) on delete cascade,
  position int not null,
  name text not null,
  amount text null
);

create table weights (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  measured_on date not null,
  measured_time time null,
  kg numeric(5,1) not null,
  legacy_key text unique null
);

create table day_notes (
  user_id uuid not null default auth.uid(),
  date date not null,
  note text not null,
  primary key (user_id, date)
);

create table cgm_readings (
  user_id uuid not null default auth.uid(),
  t timestamptz not null,
  g smallint not null,
  transmitter_id text not null,
  transmitter_secs int null,
  primary key (user_id, t)
);

create table health_daily (
  user_id uuid not null default auth.uid(),
  date date not null,
  metric text not null,
  value numeric not null,
  primary key (user_id, date, metric)
);

create table uploads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  kind text not null check (kind in ('clarity', 'health')),
  uploaded_at timestamptz not null default now(),
  rows int not null,
  range_from timestamptz not null,
  range_to timestamptz not null,
  export_day date null
);

create index meals_user_eaten_at_idx on meals (user_id, eaten_at);
create index weights_user_measured_on_idx on weights (user_id, measured_on);
create index cgm_readings_user_tx_t_idx on cgm_readings (user_id, transmitter_id, t);

alter table meals enable row level security;
alter table meal_items enable row level security;
alter table weights enable row level security;
alter table day_notes enable row level security;
alter table cgm_readings enable row level security;
alter table health_daily enable row level security;
alter table uploads enable row level security;

create index meal_items_meal_id_idx on meal_items (meal_id);

grant select, insert, update, delete on meals to authenticated;
grant select, insert, update, delete on meal_items to authenticated;
grant select, insert, update, delete on weights to authenticated;
grant select, insert, update, delete on day_notes to authenticated;
grant select, insert, update, delete on cgm_readings to authenticated;
grant select, insert, update, delete on health_daily to authenticated;
grant select, insert, update, delete on uploads to authenticated;

create policy own_rows on meals for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_rows on meal_items for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and exists (select 1 from meals m where m.id = meal_id and m.user_id = (select auth.uid())));
create policy own_rows on weights for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_rows on day_notes for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_rows on cgm_readings for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_rows on health_daily for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_rows on uploads for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
