"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { buildPayload, parseClarity, parseHealth, type Payload } from "../../lib/core/process";
import { weightByDate } from "../../lib/core/overlay";
import { labelWindow } from "../../lib/core/window";
import { periodText, redrawCharts, renderDashboard, sourceText } from "../../lib/dashboard/render";
import { loadWindow, type Loaded } from "../../lib/data/load";
import { uploadClarity, uploadHealth } from "../../lib/data/upload";
import { fromTimestamptz, KST_MS } from "../../lib/db/convert";
import { isSignedOutError, withAuth } from "../../lib/supabase/auth-guard";
import { createBrowserSupabase } from "../../lib/supabase/client";

const ACCEPT = ".csv,.json,text/csv,application/json";
/** naive ms -> "YYYY-MM-DD HH:MM" */
const naiveText = (n: number) => new Date(n).toISOString().slice(0, 16).replace("T", " ");
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function Dashboard() {
  const sb = useMemo(() => createBrowserSupabase(), []);
  const rootRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const msgTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [payload, setPayload] = useState<Payload | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const toast = useCallback((text: string) => {
    setMsg(text);
    clearTimeout(msgTimer.current);
    msgTimer.current = setTimeout(() => setMsg(null), 6000);
  }, []);

  /** 다시 불러온다. 실패하면 이전 화면을 그대로 두고 오류 문구 목록을 돌려준다. */
  const refresh = useCallback(async (): Promise<string[]> => {
    const now = Date.now() + KST_MS;
    let l: Loaded;
    try {
      l = await withAuth(sb, () => loadWindow(sb, now));
    } catch (e) {
      if (isSignedOutError(e)) return [];
      setLoadError(errText(e));
      return ["! 데이터를 불러오지 못했습니다: " + errText(e)];
    }
    const errors: string[] = [];
    let p: Payload | null = null;
    if (l.readings.length) {
      try {
        p = labelWindow(buildPayload(l.readings, l.health, naiveText(now)));
      } catch (e) {
        errors.push("! 데이터를 계산하지 못했습니다: " + errText(e));
      }
    }
    setLoaded(l); setPayload(p); setLoadError(null);
    return errors;
  }, [sb]);

  const loadFiles = useCallback(async (fileList: FileList | null) => {
    const files = [...(fileList ?? [])];
    if (!files.length) return;
    const ok: string[] = [], fail: string[] = [];
    for (const f of files) {
      const lower = f.name.toLowerCase();
      try {
        const text = await f.text();
        if (lower.endsWith(".csv")) {
          const readings = parseClarity(text);
          if (!readings.length) throw new Error("혈당 측정값(EGV)을 찾지 못했습니다. Dexcom Clarity에서 내보낸 CSV인지 확인하세요.");
          const r = await withAuth(sb, () => uploadClarity(sb, readings));
          ok.push(`Dexcom Clarity CSV: 측정값 ${r.rows.toLocaleString()}개 저장 (${naiveText(fromTimestamptz(r.from))} ~ ${naiveText(fromTimestamptz(r.to))})`);
        } else if (lower.endsWith(".json")) {
          const health = parseHealth(text);
          await withAuth(sb, () => uploadHealth(sb, health));
          const dates = Object.values(health.series).flat().map(([d]) => d).sort();
          ok.push(`Apple 건강 JSON: 지표 ${Object.keys(health.series).length}개 저장` +
            (dates.length ? ` (${dates[0]} ~ ${dates[dates.length - 1]})` : ""));
        } else {
          throw new Error("CSV 또는 JSON 파일만 불러올 수 있습니다.");
        }
      } catch (e) {
        if (isSignedOutError(e)) return;
        fail.push(`${f.name}: ${errText(e)}`);
      }
    }
    const errors = await refresh();
    toast([...ok.map(t => "✓ " + t), ...fail.map(t => "! " + t), ...errors].join("\n"));
  }, [sb, refresh, toast]);

  useEffect(() => {
    refresh().then(errors => { if (errors.length) toast(errors.join("\n")); });
  }, [refresh, toast]);

  useEffect(() => {
    if (payload && loaded && rootRef.current) {
      renderDashboard(rootRef.current, payload, { meals: loaded.meals, weightByDate: weightByDate(loaded.weights), notes: loaded.notes });
    }
  }, [payload, loaded]);

  // 화면 폭이나 시스템 테마가 바뀌면 차트를 다시 그린다.
  useEffect(() => {
    let rt: ReturnType<typeof setTimeout>;
    const onResize = () => { clearTimeout(rt); rt = setTimeout(redrawCharts, 150); };
    const mq = matchMedia("(prefers-color-scheme: dark)");
    addEventListener("resize", onResize);
    mq.addEventListener("change", redrawCharts);
    return () => { clearTimeout(rt); removeEventListener("resize", onResize); mq.removeEventListener("change", redrawCharts); };
  }, []);

  // 페이지 어디에든 파일을 끌어다 놓으면 불러온다.
  useEffect(() => {
    let dragDepth = 0;
    const enter = (e: DragEvent) => { if (e.dataTransfer?.types?.includes("Files")) { dragDepth++; document.body.classList.add("dragging"); } };
    const leave = () => { if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove("dragging"); } };
    const over = (e: DragEvent) => e.preventDefault();
    const drop = (e: DragEvent) => {
      e.preventDefault(); dragDepth = 0; document.body.classList.remove("dragging");
      if (e.dataTransfer?.files?.length) loadFiles(e.dataTransfer.files);
    };
    addEventListener("dragenter", enter); addEventListener("dragleave", leave);
    addEventListener("dragover", over); addEventListener("drop", drop);
    return () => {
      removeEventListener("dragenter", enter); removeEventListener("dragleave", leave);
      removeEventListener("dragover", over); removeEventListener("drop", drop);
    };
  }, [loadFiles]);

  useEffect(() => () => clearTimeout(msgTimer.current), []);

  function toggleTheme() {
    const dark = matchMedia("(prefers-color-scheme: dark)").matches;
    const cur = document.documentElement.dataset.theme || (dark ? "dark" : "light");
    const next = cur === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("theme", next); } catch (e) {}
    redrawCharts();
  }

  const onPick = (e: React.ChangeEvent<HTMLInputElement>) => { loadFiles(e.target.files); e.target.value = ""; };
  const period = payload ? periodText(payload) : loaded ? "불러온 데이터가 없습니다." : "";

  return (
    <main>
      <header>
        <div className="toolbar">
          <span className="hint">
            <button className="btn primary" type="button" aria-describedby="loadTip" onClick={() => fileRef.current?.click()}>새 파일 불러오기</button>
            <span role="tooltip" id="loadTip">덱스콤 G7 연속 혈당측정기의 기록과 Apple 헬스킷 파일을 첨부해주세요.</span>
          </span>
          <button className="btn" type="button" onClick={toggleTheme}>테마</button>
        </div>
        <input ref={fileRef} type="file" className="sr-only" accept={ACCEPT} multiple tabIndex={-1} aria-hidden="true" onChange={onPick} />
        <h1>내 건강 정보</h1>
        <div className="sub" id="period">{period}</div>
      </header>

      {!loaded && loadError && (
        <div className="loaded" role="alert">데이터를 불러오지 못했습니다: {loadError}</div>
      )}

      {loaded && !payload && (
        <section id="empty">
          <label className="drop" id="dropZone">
            <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 15V3M7 8l5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" /></svg>
            <div className="big">덱스콤 G7 연속 혈당측정기의 기록과 Apple 헬스킷 파일을 첨부해주세요.</div>
            <div className="sub">두 파일을 한 번에 골라도 됩니다. 파일은 브라우저 안에서 읽고, 측정값만 내 계정에 저장합니다.</div>
            <input type="file" className="sr-only" accept={ACCEPT} multiple onChange={onPick} />
          </label>
          <div className="loaded">
            {loaded?.readings.length
              ? <span className="ok">✓ Dexcom Clarity CSV 불러옴</span>
              : "• Dexcom Clarity CSV: 필요합니다 (혈당 데이터)"}
            <br />
            {loaded?.health
              ? <span className="ok">✓ Apple 건강 JSON 불러옴</span>
              : "• Apple 건강 JSON: 선택 사항입니다 (걸음 수, 운동, 심박수)"}
          </div>
        </section>
      )}

      {payload && <div id="dash" ref={rootRef} />}

      <div id="msg" role="status" aria-live="polite" style={{ display: msg ? "block" : "none" }}>{msg}</div>

      <footer>
        <p>이 페이지는 개인 기록용입니다. 의학적 판단은 의료진과 상의하세요.</p>
        <p>GMI = 3.31 + 0.02392 × 평균 혈당. CV = 표준편차 ÷ 평균. 착용률 = 측정 개수 ÷ (기간 × 288).</p>
        <p id="src">{payload ? sourceText(payload) : ""}</p>
      </footer>
    </main>
  );
}
