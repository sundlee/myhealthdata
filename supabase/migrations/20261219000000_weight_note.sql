-- 체중 기록에 메모를 추가한다. 기존 행의 메모는 null이다.
alter table weights add column note text null;
