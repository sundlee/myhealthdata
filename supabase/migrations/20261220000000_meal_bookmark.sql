-- 식사 기록에 북마크를 추가한다. 기존 행은 북마크하지 않은 상태가 된다.
alter table meals add column bookmarked boolean not null default false;
