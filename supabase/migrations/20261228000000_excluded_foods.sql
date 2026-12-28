-- "혈당을 많이 올린 음식" 목록에서 뺄 음식 이름.
create table excluded_foods (
  user_id uuid not null default auth.uid(),
  name text not null check (name <> ''),
  primary key (user_id, name)
);

alter table excluded_foods enable row level security;
grant select, insert, update, delete on excluded_foods to authenticated;
create policy own_rows on excluded_foods for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
