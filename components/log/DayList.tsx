"use client";

import { Fragment } from "react";
import { riseText, type MealRise } from "../../lib/core/insights";
import type { DayEntry } from "../../lib/data/log";
import BookmarkIcon from "./BookmarkIcon";

const TYPE_LABEL = { meal: "식사", supplement: "약·영양제", weight: "체중", bloodPressure: "혈압" } as const;

export default function DayList({ entries, rises = {}, selectedId, onSelect }: {
  entries: DayEntry[];
  /** 식사 id별 혈당 상승폭 */
  rises?: Record<string, MealRise>;
  selectedId?: string;
  onSelect: (e: DayEntry) => void;
}) {
  if (entries.length === 0) return <div className="card sub">이 날의 기록이 없습니다.</div>;
  return (
    <ul className="card daylist">
      {entries.map((e) => (
        <li key={`${e.type}-${e.id}`}>
          <button type="button" aria-current={e.id === selectedId ? "true" : undefined} onClick={() => onSelect(e)}>
            <span className="t">{e.time || "--:--"}</span>
            <span className="k">{TYPE_LABEL[e.type]}</span>
            <span className="x">
              {e.meal?.bookmarked && <><span className="bm" role="img" aria-label="북마크"><BookmarkIcon filled size={14} /></span>{" "}</>}
              {e.text}{" "}
              {rises[e.id] && <span className="rise">{riseText(rises[e.id])}</span>}
              {e.meal?.tags && e.meal.tags.length > 0 && (
                <span className="tags">{e.meal.tags.map((t) => <Fragment key={t}><span className="tg">#{t}</span>{" "}</Fragment>)}</span>
              )}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
