"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useRef, useState } from "react";
import { loadRecords, recordRows, type Records } from "../../lib/data/export";
import { parseBackup, planCount, planRestore, planText, restoreRecords, type RestorePlan } from "../../lib/data/restore";
import { isSignedOutError, withAuth } from "../../lib/supabase/auth-guard";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** 백업 파일을 고르면 추가할 기록을 먼저 보여주고, 확인한 뒤에 저장한다. */
export default function RestoreBackup({ sb, onRestored }: { sb: SupabaseClient; onRestored: (text: string) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<{ backup: Records; plan: RestorePlan } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<void>, hint = "") => {
    setBusy(true); setError(null);
    try {
      await fn();
    } catch (e) {
      if (!isSignedOutError(e)) setError(errText(e) + hint);
    } finally {
      setBusy(false);
    }
  };
  const pick = (file: File | undefined) => {
    if (!file) return;
    setPreview(null);
    void run(async () => {
      const backup = parseBackup(await file.text());
      setPreview({ backup, plan: planRestore(backup, await withAuth(sb, () => loadRecords(sb))) });
    });
  };
  const apply = (backup: Records) => run(async () => {
    const { add } = await withAuth(sb, () => restoreRecords(sb, backup));
    setPreview(null);
    onRestored(planCount(add) ? `✓ ${planText(add)}을 복원했습니다` : "추가할 기록이 없습니다");
  }, " 일부만 저장되었을 수 있습니다. 다시 누르면 남은 기록만 추가합니다.");

  const count = preview ? planCount(preview.plan.add) : 0;
  return (
    <div className="restore">
      <h3>백업 복원</h3>
      <div className="sub">JSON 백업 파일에서 지금 없는 기록만 추가합니다. 저장하기 전에 추가할 기록을 보여줍니다.</div>
      <input ref={fileRef} type="file" className="sr-only" accept=".json,application/json" tabIndex={-1} aria-label="백업 파일"
        onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
      <div className="exbtns">
        <button className="btn" type="button" disabled={busy} onClick={() => fileRef.current?.click()}>백업 파일 고르기</button>
      </div>
      {busy && <div className="sub" aria-busy="true">처리하는 중…</div>}
      {error && <div role="alert" className="lf-err">{error}</div>}
      {preview && (
        <div className="card">
          <div>{count ? `추가할 기록: ${planText(preview.plan.add)}` : "추가할 기록이 없습니다. 백업의 기록이 모두 있습니다."}</div>
          <div className="sub">이미 있는 기록 {preview.plan.kept}건은 바꾸지 않습니다. 백업 뒤에 지운 기록은 다시 추가됩니다.</div>
          {count > 0 && (
            <ul className="restorelist" tabIndex={0} aria-label="추가할 기록 목록">
              {recordRows(preview.plan.add).map(([date, time, kind, text, note, tags], i) => (
                <li key={i}>{[date, time, kind, text || note || tags].filter(Boolean).join(" · ")}</li>
              ))}
            </ul>
          )}
          <div className="exbtns">
            {count > 0 && <button className="btn primary" type="button" disabled={busy} onClick={() => apply(preview.backup)}>{count}건 추가</button>}
            <button className="btn" type="button" disabled={busy} onClick={() => { setPreview(null); setError(null); }}>{count ? "취소" : "닫기"}</button>
          </div>
        </div>
      )}
    </div>
  );
}
