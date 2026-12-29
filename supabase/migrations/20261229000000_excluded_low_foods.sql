-- "혈당을 거의 올리지 않은 음식" 목록에서 뺄 음식 이름.
create table excluded_low_foods (
  user_id uuid not null default auth.uid(),
  name text not null check (name <> ''),
  primary key (user_id, name)
);

alter table excluded_low_foods enable row level security;
grant select, insert, update, delete on excluded_low_foods to authenticated;
create policy own_rows on excluded_low_foods for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
