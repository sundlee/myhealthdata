-- 식사 기록에 태그를 추가한다. 기존 행은 태그가 없는 상태가 된다.
alter table meals add column tags text[] not null default '{}';
