"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { EXCLUDE_LABELS, formatRise, mealRises, periodOptions, rankFoods, type ExcludeReason, type FoodRank } from "../../lib/core/insights";
import { dayTagStats, mealTagStats, type DayTagStat } from "../../lib/core/tagstats";
import { buildPayload, splitSensors } from "../../lib/core/process";
import { loadExcludedFoods, type FoodList } from "../../lib/data/excluded-foods";
import type { Loaded } from "../../lib/data/load";
import { sharedWindow } from "../../lib/data/window-cache";
import { KST_MS } from "../../lib/db/convert";
import { isSignedOutError, withAuth } from "../../lib/supabase/auth-guard";
import { createBrowserSupabase } from "../../lib/supabase/client";

const REASONS = Object.entries(EXCLUDE_LABELS) as [ExcludeReason, string][];
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const barColor = (r: number) => (r >= 60 ? "var(--vlow)" : r >= 30 ? "var(--low)" : r >= 15 ? "var(--high)" : "var(--in)");

function RankList({ foods }: { foods: FoodRank[] }) {
  const max = Math.max(...foods.map((f) => f.avgRise), 1);
  return (
    <ul className="rank">
      {foods.map((f) => (
        <li key={f.name} style={f.count === 1 ? { opacity: 0.45 } : undefined}>
          <span className="rfood">
            <span className="rname" title={f.name}>{f.name}</span>
            {f.together.length > 0 && <span className="rwith">함께: {f.together.join(", ")}</span>}
          </span>
          <span className="rbar"><i style={{ width: `${Math.max(0, (f.avgRise / max) * 100)}%`, background: barColor(f.avgRise) }} /></span>
          <span className="rval">{formatRise(f.avgRise)}</span>
          <span className="rcnt">{f.count}회</span>
        </li>
      ))}
    </ul>
  );
}

/** 음식 순위 카드. exempt는 이 목록에서 뺄 음식이고, null이면 불러오지 못한 상태다. */
function FoodCard({ title, foods, exempt }: { title: string; foods: FoodRank[]; exempt: string[] | null }) {
  const shown = foods.filter((f) => !exempt?.includes(f.name));
  const hidden = foods.length - shown.length;
  return (
    <div className="card rankcard">
      <h2>{title}</h2>
      {shown.length ? <RankList foods={shown} /> : <div className="sub">없음</div>}
      {hidden > 0 && <div className="sub">예외 음식 {hidden}개를 뺐습니다. <Link href="/settings">설정</Link></div>}
      {!exempt && <div role="alert" className="lf-err">예외 음식 목록을 불러오지 못했습니다. 모든 음식을 보여줍니다.</div>}
    </div>
  );
}

function DayTagList({ tags }: { tags: DayTagStat[] }) {
  return (
    <ul className="rank daytagrank">
      {tags.map((t) => (
        <li key={t.name} style={t.count === 1 ? { opacity: 0.45 } : undefined}>
          <span className="rfood">
            <span className="rname" title={t.name}>#{t.name}</span>
            <span className="rwith">{t.diff === null ? "비교할 다른 날 없음" : `다른 날보다 ${formatRise(t.diff)}`} · 목표 범위 {t.tir}%</span>
          </span>
          <span className="rval">{t.mean} mg/dL</span>
          <span className="rcnt">{t.count}일</span>
        </li>
      ))}
    </ul>
  );
}

export default function InsightsScreen() {
  const sb = useMemo(() => createBrowserSupabase(), []);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [exempt, setExempt] = useState<Record<FoodList, string[] | null>>({ high: [], low: [] });
  const [error, setError] = useState<string | null>(null);
  const [key, setKey] = useState("all");

  useEffect(() => {
    // 예외 음식을 못 읽어도 순위는 보여준다. 목록이 바뀌어 보이지 않도록 함께 기다린다.
    const exemptOf = (list: FoodList) =>
      withAuth(sb, () => loadExcludedFoods(sb, list)).catch((e) => { if (!isSignedOutError(e)) console.error(e); return null; });
    const foods = Promise.all([exemptOf("high"), exemptOf("low")]);
    withAuth(sb, () => sharedWindow(sb, Date.now() + KST_MS))
      .then(async (w) => { const [high, low] = await foods; setExempt({ high, low }); setLoaded(w.loaded); }, (e) => { if (!isSignedOutError(e)) setError(errText(e)); });
  }, [sb]);

  // 대시보드와 같은 일별 통계를 쓴다.
  const views = useMemo(() => (loaded?.readings.length ? buildPayload(loaded.readings, null, "").views : []), [loaded]);

  const calc = useMemo(() => {
    if (!loaded) return null;
    const { flagged, sensors } = splitSensors(loaded.readings);
    const options = periodOptions(sensors, flagged);
    const opt = options.find((o) => o.key === key) ?? options[0];
    const meals = opt.key === "all"
      ? loaded.meals
      : loaded.meals.filter((m) => m.eatenAt >= opt.from && m.eatenAt <= opt.to);
    const rises = mealRises(meals, flagged);
    return {
      options, opt, rank: rankFoods(meals, rises), mealTags: mealTagStats(meals, rises),
      dayTags: dayTagStats(loaded.dayTags, views.find((v) => v.key === opt.key)?.daily ?? []),
    };
  }, [loaded, key, views]);

  if (error) return <main><div className="loaded" role="alert">데이터를 불러오지 못했습니다: {error}</div></main>;
  if (!calc) return <main><div className="sub">불러오는 중…</div></main>;

  const { options, opt, rank, mealTags, dayTags } = calc;
  const excludedTotal = REASONS.reduce((s, [k]) => s + rank.excluded[k], 0);
  const parts = REASONS.filter(([k]) => rank.excluded[k] > 0).map(([k, l]) => `${l} ${rank.excluded[k]}`);
  const pendingText = rank.pending > 0 ? ` · 혈당 데이터 대기 중 ${rank.pending}회` : "";
  const empty = rank.high.length === 0 && rank.low.length === 0;

  return (
    <main>
      <h1>음식과 혈당</h1>
      <div className="filters" role="radiogroup" aria-label="기간">
        {options.map((o) => (
          <button key={o.key} type="button" role="radio" aria-checked={o.key === opt.key} onClick={() => setKey(o.key)}>{o.label}</button>
        ))}
      </div>

      {empty ? (
        <div className="card"><div className="sub">아직 계산할 수 있는 식사가 없습니다.</div></div>
      ) : (
        <>
          <FoodCard title="혈당을 많이 올린 음식" foods={rank.high} exempt={exempt.high} />
          <FoodCard title="혈당을 거의 올리지 않은 음식" foods={rank.low} exempt={exempt.low} />
          <div className="note">상승폭은 함께 먹은 음식을 모두 더한 식사 전체의 값입니다. 1회만 먹은 음식은 목록 뒤에 흐리게 표시합니다.</div>
        </>
      )}

      {(rank.used > 0 || excludedTotal > 0 || rank.pending > 0) && <div className="note">
        {empty && rank.used === 0 && excludedTotal === 0
          ? pendingText.replace(/^ · /, "")
          : `계산에 쓴 식사 ${rank.used}회 · 뺀 식사 ${excludedTotal}회${parts.length ? ` (${parts.join(", ")})` : ""}${pendingText}`}
      </div>}

      <div className="card rankcard">
        <h2>식사 태그별 상승폭</h2>
        {mealTags.tags.length > 0 ? (
          <>
            <RankList foods={mealTags.tags.map((t) => ({ ...t, name: `#${t.name}` }))} />
            {mealTags.all && <div className="sub">모든 식사의 평균은 {formatRise(mealTags.all.avgRise)} mg/dL입니다 ({mealTags.all.count}회).</div>}
          </>
        ) : <div className="sub">비교할 식사 태그가 없습니다. 기록 화면에서 식사에 태그를 붙이세요.</div>}
      </div>
      <div className="card rankcard">
        <h2>날짜 태그별 평균 혈당</h2>
        {dayTags.length > 0 ? <DayTagList tags={dayTags} />
          : <div className="sub">비교할 날짜 태그가 없습니다. 기록 화면에서 날짜에 태그를 붙이세요.</div>}
      </div>
      <div className="note">날짜 태그에는 혈당을 하루의 70% 이상 측정한 날만 씁니다. 한 번만 쓴 태그는 흐리게 표시합니다. 차이는 태그 때문이 아닐 수 있습니다.</div>
    </main>
  );
}
