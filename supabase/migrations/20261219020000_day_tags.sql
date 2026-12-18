-- 날짜별 태그. 하루에 한 행이다.
create table day_tags (
  user_id uuid not null default auth.uid(),
  date date not null,
  tags text[] not null,
  primary key (user_id, date)
);

alter table day_tags enable row level security;
grant select, insert, update, delete on day_tags to authenticated;
create policy own_rows on day_tags for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
