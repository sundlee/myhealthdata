-- 혈압 기록. 맥박은 재지 않았으면 null이다.
create table blood_pressures (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  measured_on date not null,
  measured_time time null,
  systolic smallint not null check (systolic between 50 and 300),
  diastolic smallint not null check (diastolic between 20 and 200),
  pulse smallint null check (pulse between 20 and 250),
  note text null,
  check (systolic > diastolic)
);

create index blood_pressures_user_measured_on_idx on blood_pressures (user_id, measured_on);

alter table blood_pressures enable row level security;
grant select, insert, update, delete on blood_pressures to authenticated;
create policy own_rows on blood_pressures for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
