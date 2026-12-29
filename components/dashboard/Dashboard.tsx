"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { mealRises } from "../../lib/core/insights";
import { buildPayload, parseClarity, parseHealth, splitSensors, type Payload } from "../../lib/core/process";
import { weightByDate, runSpans, sleepSpans } from "../../lib/core/overlay";
import { labelWindow } from "../../lib/core/window";
import { periodText, redrawCharts, renderDashboard, renderRecords, sourceText } from "../../lib/dashboard/render";
import { loadRecords, toCsv } from "../../lib/data/export";
import type { Loaded } from "../../lib/data/load";
import { isBackup } from "../../lib/data/restore";
import { uploadClarity, uploadHealth } from "../../lib/data/upload";
import { invalidateWindow, sharedWindow } from "../../lib/data/window-cache";
import { fromTimestamptz, kstDate, KST_MS } from "../../lib/db/convert";
import { isSignedOutError, withAuth } from "../../lib/supabase/auth-guard";
import { createBrowserSupabase } from "../../lib/supabase/client";
import RestoreBackup from "./RestoreBackup";

const ACCEPT = ".csv,.json,text/csv,application/json";
/** naive ms -> "YYYY-MM-DD HH:MM" */
const naiveText = (n: number) => new Date(n).toISOString().slice(0, 16).replace("T", " ");
/** 파일 하나의 진행 중 읽기가 차지하는 비율. 나머지는 저장이다. */
const READ_SHARE = 0.1;
/** 전체 진행 중 파일 처리가 차지하는 비율. 나머지는 대시보드 갱신이다. */
const FILES_SHARE = 0.9;
/** 파일 해석은 화면을 멈추므로, 그 전에 프로그레스바를 그릴 시간을 준다. */
const letPaint = () => new Promise<void>(r => setTimeout(r, 30));
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function Dashboard() {
  const sb = useMemo(() => createBrowserSupabase(), []);
  const rootRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const msgTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [payload, setPayload] = useState<Payload | null>(null);
  /** 불러온 날(한국 날짜) */
  const [today, setToday] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ pct: number; text: string } | null>(null);
  const busyRef = useRef(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const toast = useCallback((text: string) => {
    setMsg(text);
    clearTimeout(msgTimer.current);
    msgTimer.current = setTimeout(() => setMsg(null), 6000);
  }, []);

  /** 다시 불러온다. 실패하면 이전 화면을 그대로 두고 오류 문구 목록을 돌려준다. */
  const refresh = useCallback(async (): Promise<string[]> => {
    const now = Date.now() + KST_MS;
    let l: Loaded, at: number;
    try {
      ({ loaded: l, at } = await withAuth(sb, () => sharedWindow(sb, now)));
    } catch (e) {
      if (isSignedOutError(e)) return [];
      setLoadError(errText(e));
      return ["! 데이터를 불러오지 못했습니다: " + errText(e)];
    }
    const errors: string[] = [];
    let p: Payload | null = null;
    if (l.readings.length) {
      try {
        p = labelWindow(buildPayload(l.readings, l.health, naiveText(at)));
      } catch (e) {
        errors.push("! 데이터를 계산하지 못했습니다: " + errText(e));
      }
    }
    setLoaded(l); setPayload(p); setToday(kstDate(now)); setLoadError(null);
    return errors;
  }, [sb]);

  const loadFiles = useCallback(async (fileList: FileList | null) => {
    const files = [...(fileList ?? [])];
    if (!files.length || busyRef.current) return;
    busyRef.current = true;
    setMsg(null);
    const ok: string[] = [], fail: string[] = [];
    /** i번째 파일의 진행(0~1)을 전체 진행으로 바꿔 보여준다. */
    const show = (i: number, part: number, step: string) => setProgress({
      pct: Math.round(100 * FILES_SHARE * (i + part) / files.length),
      text: (files.length > 1 ? `파일 ${i + 1}/${files.length} ` : "파일 ") + step,
    });
    try {
      for (const [i, f] of files.entries()) {
        const lower = f.name.toLowerCase();
        const onProgress = (done: number, total: number) =>
          show(i, READ_SHARE + (1 - READ_SHARE) * done / total, "저장 중…");
        try {
          show(i, 0, "읽는 중…");
          await letPaint();
          const text = await f.text();
          if (lower.endsWith(".csv")) {
            const readings = parseClarity(text);
            if (!readings.length) throw new Error("혈당 측정값(EGV)을 찾지 못했습니다. Dexcom Clarity에서 내보낸 CSV인지 확인하세요.");
            onProgress(0, 1);
            const r = await withAuth(sb, () => uploadClarity(sb, readings, onProgress));
            ok.push(`Dexcom Clarity CSV: 측정값 ${r.rows.toLocaleString()}개 저장 (${naiveText(fromTimestamptz(r.from))} ~ ${naiveText(fromTimestamptz(r.to))})`);
          } else if (lower.endsWith(".json")) {
            if (isBackup(text)) throw new Error("기록 백업 파일입니다. 아래 \"백업 복원\"에서 고르세요.");
            const health = parseHealth(text);
            onProgress(0, 1);
            await withAuth(sb, () => uploadHealth(sb, health, onProgress));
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
      setProgress({ pct: 100 * FILES_SHARE, text: "대시보드를 새로 그리는 중…" });
      invalidateWindow();
      const errors = await refresh();
      toast([...ok.map(t => "✓ " + t), ...fail.map(t => "! " + t), ...errors].join("\n"));
    } finally {
      busyRef.current = false;
      setProgress(null);
    }
  }, [sb, refresh, toast]);

  const [exporting, setExporting] = useState(false);
  const exportRecords = async (type: "csv" | "json") => {
    setExporting(true);
    try {
      const r = await withAuth(sb, () => loadRecords(sb));
      const now = Date.now() + KST_MS;
      const file = type === "csv"
        ? new Blob([toCsv(r)], { type: "text/csv;charset=utf-8" })
        : new Blob([JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), ...r }, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(file);
      a.download = `myhealthdata-${kstDate(now)}.${type}`;
      a.click();
      // 바로 지우면 내려받기가 취소되는 브라우저가 있다.
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    } catch (e) {
      if (!isSignedOutError(e)) toast("! 내보내지 못했습니다: " + errText(e));
    } finally {
      setExporting(false);
    }
  };

  useEffect(() => {
    refresh().then(errors => { if (errors.length) toast(errors.join("\n")); });
  }, [refresh, toast]);

  useEffect(() => {
    if (!loaded || !rootRef.current) return;
    const extra = {
      meals: loaded.meals, rises: mealRises(loaded.meals, splitSensors(loaded.readings).flagged),
      weightByDate: weightByDate(loaded.weights), notes: loaded.notes, bloodPressures: loaded.bloodPressures, today,
      runs: runSpans(loaded.health), sleeps: sleepSpans(loaded.health),
    };
    if (payload) renderDashboard(rootRef.current, payload, extra);
    else renderRecords(rootRef.current, extra);
  }, [payload, loaded, today]);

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
  // 혈당 데이터가 없어도 체중이나 혈압 기록이 있으면 그 부분만 보여준다.
  const recordsOnly = !payload && !!loaded && (loaded.weights.length > 0 || loaded.bloodPressures.length > 0);
  const period = payload ? periodText(payload) : loaded ? (recordsOnly ? "혈당 데이터가 없습니다. 체중과 혈압 기록만 보여줍니다." : "불러온 데이터가 없습니다.") : "";

  return (
    <main>
      <header>
        <div className="toolbar">
          <span className="hint">
            <button className="btn primary" type="button" disabled={!!progress} aria-describedby="loadTip" onClick={() => fileRef.current?.click()}>새 파일 불러오기</button>
            <span role="tooltip" id="loadTip">덱스콤 G7 연속 혈당측정기의 기록과 Apple 헬스킷 파일을 첨부해주세요.</span>
          </span>
          <button className="btn" type="button" onClick={toggleTheme}>테마</button>
        </div>
        <input ref={fileRef} type="file" className="sr-only" accept={ACCEPT} multiple tabIndex={-1} aria-hidden="true" onChange={onPick} />
        <h1>내 건강 정보</h1>
        <div className="sub" id="period">{period}</div>
      </header>

      {!loaded && !loadError && <div className="sub" aria-busy="true">불러오는 중…</div>}

      {!loaded && loadError && (
        <div className="loaded" role="alert">데이터를 불러오지 못했습니다: {loadError}</div>
      )}

      {loaded && !payload && (
        <section id="empty">
          <label className="drop" id="dropZone">
            <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 15V3M7 8l5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" /></svg>
            <div className="big">덱스콤 G7 연속 혈당측정기의 기록과 Apple 헬스킷 파일을 첨부해주세요.</div>
            <div className="sub">두 파일을 한 번에 골라도 됩니다. 파일은 브라우저 안에서 읽고, 측정값만 내 계정에 저장합니다.</div>
            <input type="file" className="sr-only" accept={ACCEPT} multiple disabled={!!progress} onChange={onPick} />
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
      {recordsOnly && <div id="records" ref={rootRef} />}

      {progress && (
        <div id="progress">
          <div className="ptext"><span>{progress.text}</span><span>{progress.pct}%</span></div>
          <div className="pbar" role="progressbar" aria-label="파일 불러오기" aria-valuemin={0} aria-valuemax={100}
            aria-valuenow={progress.pct} aria-valuetext={`${progress.text} ${progress.pct}%`}>
            <i style={{ width: `${progress.pct}%` }} />
          </div>
        </div>
      )}

      <div id="msg" role="status" aria-live="polite" style={{ display: msg ? "block" : "none" }}>{msg}</div>

      {loaded && (
        <section className="export">
          <h2>기록 내보내기와 복원</h2>
          <div className="sub">직접 입력한 식사, 약·영양제, 체중, 혈압, 날짜 메모와 태그를 모든 기간에서 내려받습니다. 혈당과 Apple 건강 데이터는 넣지 않습니다.</div>
          <div className="exbtns">
            <button className="btn" type="button" disabled={exporting} onClick={() => exportRecords("csv")}>CSV (엑셀)</button>
            <button className="btn" type="button" disabled={exporting} onClick={() => exportRecords("json")}>JSON (백업)</button>
          </div>
          <RestoreBackup sb={sb} onRestored={async (text) => {
            toast(text);
            invalidateWindow();
            const errors = await refresh();
            if (errors.length) toast([text, ...errors].join("\n"));
          }} />
        </section>
      )}

      <footer>
        <p>이 페이지는 개인 기록용입니다. 의학적 판단은 의료진과 상의하세요.</p>
        <p>GMI = 3.31 + 0.02392 × 평균 혈당. CV = 표준편차 ÷ 평균. 착용률 = 측정 개수 ÷ (기간 × 288).</p>
        <p id="src">{payload ? sourceText(payload) : ""}</p>
      </footer>
    </main>
  );
}
