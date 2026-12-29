"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MealRise } from "../../lib/core/insights";
import type { BloodPressureValues } from "../../lib/core/types";
import { KST_MS, kstDate } from "../../lib/db/convert";
import {
  deleteBloodPressure, deleteMeal, deleteWeight, frequentItems, latestBloodPressure, latestWeight, listDay, loadDayRises, loadDayTags,
  loadItemHistory,
  saveBloodPressure, saveDayTags, saveMeal, saveWeight,
  LOG_START, LOG_START_MSG, type DayEntry,
} from "../../lib/data/log";
import { invalidateWindow } from "../../lib/data/window-cache";
import { draftKey, listDrafts, removeDraft, type DraftSlot } from "../../lib/drafts";
import { isSignedOutError, withAuth } from "../../lib/supabase/auth-guard";
import { createBrowserSupabase } from "../../lib/supabase/client";
import BloodPressureForm from "./BloodPressureForm";
import DayList from "./DayList";
import DayTags from "./DayTags";
import MealForm from "./MealForm";
import WeightForm from "./WeightForm";
import { useStepGuard } from "./useStepGuard";

type Tab = "meal" | "supplement" | "weight" | "bloodPressure";
const TABS: { id: Tab; label: string }[] = [
  { id: "meal", label: "식사" }, { id: "supplement", label: "약·영양제" }, { id: "weight", label: "체중" },
  { id: "bloodPressure", label: "혈압" },
];
const DAY = 86_400_000;
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const shift = (date: string, days: number) => kstDate(Date.parse(`${date}T00:00:00Z`) + days * DAY);

export default function LogScreen() {
  const sb = useMemo(() => createBrowserSupabase(), []);
  const [date, setDate] = useState(() => kstDate(Date.now() + KST_MS));
  // 시작일 전 날짜는 이동하지 않고 입력 칸에만 둔다. 연도를 치는 중간값(0002년 등)이 지워지지 않게 한다.
  const [earlyDate, setEarlyDate] = useState<string | null>(null);
  // 오늘 버튼을 누른 횟수. 바뀌면 폼이 시각을 현재로 되돌린다.
  const [nowTick, setNowTick] = useState(0);
  const stepGuard = useStepGuard();
  // 날짜를 오늘로 둔 채 자정이 지나면, 탭이 다시 보일 때 새 오늘로 옮긴다.
  const onToday = useRef(true);
  const today = () => kstDate(Date.now() + KST_MS);
  const lastToday = useRef(today());
  const [tab, setTab] = useState<Tab>("meal");
  const [entries, setEntries] = useState<DayEntry[]>([]);
  const [rises, setRises] = useState<Record<string, MealRise>>({});
  const [history, setHistory] = useState<{ names: string[]; frequent: Record<"meal" | "supplement", { name: string; amount: string | null }[]> }>({
    names: [], frequent: { meal: [], supplement: [] },
  });
  const [lastKg, setLastKg] = useState<number | null>(null);
  const [lastBp, setLastBp] = useState<BloodPressureValues | null>(null);
  const [weightSaves, setWeightSaves] = useState(0);
  const [editing, setEditing] = useState<DayEntry | null>(null);
  /** 지금 폼이 아닌 곳에 남아 있는 임시 저장 */
  const [drafts, setDrafts] = useState<DraftSlot[]>([]);
  /** 이어서 수정할 기록. 그 날짜의 목록을 읽은 뒤에 연다. */
  const resuming = useRef<DraftSlot | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const msgTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const toast = useCallback((text: string) => {
    setMsg(text);
    clearTimeout(msgTimer.current);
    msgTimer.current = setTimeout(() => setMsg(null), 4000);
  }, []);
  useEffect(() => () => clearTimeout(msgTimer.current), []);
  useEffect(() => {
    const check = () => {
      if (document.visibilityState === "hidden") return;
      const now = today();
      if (now === lastToday.current) return;
      lastToday.current = now;
      if (onToday.current) { setEditing(null); setDate(now); }
    };
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => { document.removeEventListener("visibilitychange", check); window.removeEventListener("focus", check); };
  }, []);

  const dayReq = useRef(0);
  const loadDay = useCallback(async () => {
    const req = ++dayReq.current;
    try {
      const day = await withAuth(sb, () => listDay(sb, date));
      if (req !== dayReq.current) return;
      setEntries(day); setLoadError(null);
      const slot = resuming.current;
      if (slot) {
        resuming.current = null;
        const entry = day.find((e) => e.id === slot.id);
        if (entry) { setTab(entry.type); setEditing(entry); } else toast("수정하던 기록을 찾지 못했습니다");
      }
    } catch (e) {
      if (req === dayReq.current && !isSignedOutError(e)) setLoadError(errText(e));
      return;
    }
    // 상승폭은 참고 정보다. 읽지 못해도 기록 목록은 그대로 쓴다.
    try {
      const r = await withAuth(sb, () => loadDayRises(sb, date));
      if (req === dayReq.current) setRises(r);
    } catch (e) {
      if (!isSignedOutError(e)) console.error(e);
    }
  }, [sb, date, toast]);
  const loadHistory = useCallback(async () => {
    try {
      const now = Date.now() + KST_MS;
      const h = await withAuth(sb, () => loadItemHistory(sb, now));
      setHistory({
        names: h.names,
        frequent: {
          meal: frequentItems(h.recent.filter((r) => r.kind === "meal"), now),
          supplement: frequentItems(h.recent.filter((r) => r.kind === "supplement"), now),
        },
      });
    } catch (e) {
      if (!isSignedOutError(e)) setLoadError(errText(e));
    }
  }, [sb]);
  const loadLastKg = useCallback(async () => {
    try {
      setLastKg(await withAuth(sb, () => latestWeight(sb)));
    } catch (e) {
      if (!isSignedOutError(e)) setLoadError(errText(e));
    }
  }, [sb]);
  const loadLastBp = useCallback(async () => {
    try {
      setLastBp(await withAuth(sb, () => latestBloodPressure(sb)));
    } catch (e) {
      if (!isSignedOutError(e)) setLoadError(errText(e));
    }
  }, [sb]);
  useEffect(() => { void loadDay(); }, [loadDay]);
  useEffect(() => { void loadLastKg(); }, [loadLastKg]);
  useEffect(() => { void loadLastBp(); }, [loadLastBp]);
  useEffect(() => { void loadHistory(); }, [loadHistory]);
  const reload = useCallback(() => Promise.all([loadDay(), loadHistory(), loadLastKg(), loadLastBp()]),
    [loadDay, loadHistory, loadLastKg, loadLastBp]);

  // 새 체중을 저장하면 폼을 새로 만들어 최근 체중으로 다시 채운다.
  const weightDone = () => { setWeightSaves((n) => n + 1); done(); };
  const done = () => { invalidateWindow(); setEditing(null); toast("✓ 저장했습니다"); void reload(); };
  const removed = () => { invalidateWindow(); setEditing(null); toast("✓ 삭제했습니다"); void reload(); };
  const saveM = useCallback((d: Parameters<typeof saveMeal>[1], id?: string) => withAuth(sb, () => saveMeal(sb, d, id)), [sb]);
  const saveW = useCallback((w: Parameters<typeof saveWeight>[1], id?: string) => withAuth(sb, () => saveWeight(sb, w, id)), [sb]);
  const saveB = useCallback((b: Parameters<typeof saveBloodPressure>[1], id?: string) => withAuth(sb, () => saveBloodPressure(sb, b, id)), [sb]);

  // 날짜 태그의 읽기와 쓰기를 차례로 한다. 저장이 끝나기 전에 날짜를 옮겼다 돌아와도 옛 태그를 읽지 않는다.
  const tagQueue = useRef<Promise<unknown>>(Promise.resolve());
  const inTagOrder = <T,>(fn: () => Promise<T>): Promise<T> => {
    const p = tagQueue.current.then(() => withAuth(sb, fn));
    tagQueue.current = p.catch(() => {});
    return p;
  };

  const pick = (e: DayEntry) => { setEditing(e); setTab(e.type); };
  const changeTab = (t: Tab) => { setEditing(null); setTab(t); };
  const changeDate = (d: string) => {
    if (d < LOG_START) { setEarlyDate(d); return; }
    resuming.current = null;
    setEarlyDate(null); setEditing(null); onToday.current = d === today(); setDate(d);
  };
  const goToday = () => { changeDate(today()); setNowTick((n) => n + 1); };
  const leaveDate = () => { if (earlyDate) { setEarlyDate(null); toast(LOG_START_MSG); } };

  const edit = editing && editing.type === tab ? editing : null;

  const here = draftKey({ kind: tab, day: date, id: edit?.id });
  // 앞선 폼의 임시 저장이 끝난 뒤에 읽는다. 자식의 effect가 먼저 실행된다.
  useEffect(() => { setDrafts(listDrafts().filter((s) => draftKey(s) !== here)); }, [here]);
  const resume = (slot: DraftSlot) => {
    const entry = slot.id && slot.day === date ? entries.find((e) => e.id === slot.id) : undefined;
    if (entry) { pick(entry); return; }
    changeDate(slot.day); setTab(slot.kind);
    if (slot.id) { resuming.current = slot; if (slot.day === date) void loadDay(); }
  };
  const discard = (slot: DraftSlot) => { removeDraft(slot); setDrafts((ds) => ds.filter((s) => s !== slot)); };

  return (
    <main className="logscreen">
      <div className="datenav">
        <button type="button" className="btn" aria-label="전날" disabled={date <= LOG_START} onClick={() => changeDate(shift(date, -1))}>‹</button>
        <input type="date" aria-label="날짜" min={LOG_START} value={earlyDate ?? date}
          onKeyDown={stepGuard.onKeyDown}
          onChange={(e) => e.target.value && !stepGuard.blocked(earlyDate ?? date, e.target.value) && changeDate(e.target.value)} onBlur={leaveDate} />
        <button type="button" className="btn" aria-label="다음날" onClick={() => changeDate(shift(date, 1))}>›</button>
        <button type="button" className="btn" onClick={goToday}>오늘</button>
      </div>

      <DayTags key={date} load={() => inTagOrder(() => loadDayTags(sb, date))}
        save={(t) => inTagOrder(() => saveDayTags(sb, date, t))}
        onSaveError={() => toast(`${date} 태그를 저장하지 못했습니다`)} />

      <div className="filters" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} aria-checked={tab === t.id}
            onClick={() => changeTab(t.id)}>{t.label}</button>
        ))}
      </div>

      {drafts.length > 0 && (
        <div className="card lf-drafts">
          <div className="sub">저장하지 않은 기록이 있습니다.</div>
          {drafts.map((s) => {
            const text = `${s.day} ${TABS.find((t) => t.id === s.kind)?.label}${s.id ? " 수정" : ""}`;
            return (
              <div key={draftKey(s)} className="lf-draft">
                <button type="button" className="btn" onClick={() => resume(s)}>{text} 이어서 쓰기</button>
                <button type="button" className="btn" aria-label={`${text} 임시 저장 지우기`} onClick={() => discard(s)}>✕</button>
              </div>
            );
          })}
        </div>
      )}

      {loadError && <div role="alert" className="lf-err">기록을 불러오지 못했습니다: {loadError}</div>}

      {tab === "weight" ? (
        <WeightForm key={edit?.id ?? `new-${date}-${weightSaves}`} save={saveW} day={date} nowTick={nowTick} lastKg={lastKg}
          initial={edit?.weight ? { id: edit.id, weight: edit.weight } : undefined}
          onSaved={edit ? done : weightDone} onDelete={async (id) => { await withAuth(sb, () => deleteWeight(sb, id)); removed(); }} />
      ) : tab === "bloodPressure" ? (
        <BloodPressureForm key={edit?.id ?? `new-${date}`} save={saveB} day={date} nowTick={nowTick} last={lastBp}
          initial={edit?.bloodPressure ? { id: edit.id, bloodPressure: edit.bloodPressure } : undefined}
          onSaved={done} onDelete={async (id) => { await withAuth(sb, () => deleteBloodPressure(sb, id)); removed(); }} />
      ) : (
        <MealForm key={`${tab}-${edit?.id ?? `new-${date}`}`} kind={tab} save={saveM} day={date} nowTick={nowTick}
          names={history.names} frequent={history.frequent[tab]}
          initial={edit?.meal ? { id: edit.id, draft: edit.meal } : undefined}
          onSaved={done} onDelete={async (id) => { await withAuth(sb, () => deleteMeal(sb, id)); removed(); }} />
      )}

      <DayList entries={entries} rises={rises} selectedId={edit?.id} onSelect={pick} />

      <div id="msg" role="status" aria-live="polite" style={{ display: msg ? "block" : "none" }}>{msg}</div>
    </main>
  );
}
