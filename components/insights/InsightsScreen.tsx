"use client";

import { useEffect, useMemo, useState } from "react";
import { EXCLUDE_LABELS, formatRise, mealRises, periodOptions, rankFoods, type ExcludeReason, type FoodRank } from "../../lib/core/insights";
import { splitSensors } from "../../lib/core/process";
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

export default function InsightsScreen() {
  const sb = useMemo(() => createBrowserSupabase(), []);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [key, setKey] = useState("all");

  useEffect(() => {
    withAuth(sb, () => sharedWindow(sb, Date.now() + KST_MS))
      .then((w) => setLoaded(w.loaded), (e) => { if (!isSignedOutError(e)) setError(errText(e)); });
  }, [sb]);

  const calc = useMemo(() => {
    if (!loaded) return null;
    const { flagged, sensors } = splitSensors(loaded.readings);
    const options = periodOptions(sensors, flagged);
    const opt = options.find((o) => o.key === key) ?? options[0];
    const meals = opt.key === "all"
      ? loaded.meals
      : loaded.meals.filter((m) => m.eatenAt >= opt.from && m.eatenAt <= opt.to);
    return { options, opt, rank: rankFoods(meals, mealRises(meals, flagged)), hasReadings: flagged.length > 0 };
  }, [loaded, key]);

  if (error) return <main><div className="loaded" role="alert">데이터를 불러오지 못했습니다: {error}</div></main>;
  if (!calc) return <main><div className="sub">불러오는 중…</div></main>;

  const { options, opt, rank } = calc;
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
          <div className="card rankcard">
            <h2>혈당을 많이 올린 음식</h2>
            {rank.high.length ? <RankList foods={rank.high} /> : <div className="sub">없음</div>}
          </div>
          <div className="card rankcard">
            <h2>혈당을 거의 올리지 않은 음식</h2>
            {rank.low.length ? <RankList foods={rank.low} /> : <div className="sub">없음</div>}
          </div>
          <div className="note">상승폭은 함께 먹은 음식을 모두 더한 식사 전체의 값입니다. 1회만 먹은 음식은 목록 뒤에 흐리게 표시합니다.</div>
        </>
      )}

      {(rank.used > 0 || excludedTotal > 0 || rank.pending > 0) && <div className="note">
        {empty && rank.used === 0 && excludedTotal === 0
          ? pendingText.replace(/^ · /, "")
          : `계산에 쓴 식사 ${rank.used}회 · 뺀 식사 ${excludedTotal}회${parts.length ? ` (${parts.join(", ")})` : ""}${pendingText}`}
      </div>}
    </main>
  );
}
