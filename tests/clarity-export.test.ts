// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const source = (name: string) => readFileSync(`extensions/clarity-export/${name}`, "utf8");
const runPage = () => new Function(source("page.js"))();
const text = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

let exported: string[];
/** 실제 Clarity 화면의 동작을 흉내 낸다. 90일이 넘으면 확인을 눌러도 팝업이 닫히지 않는다. */
function fakeOverview() {
  document.body.innerHTML = `
    <div class="date-range-picker__bar"></div><span class="date-range-picker__time-duration">14일</span>
    <button class="report-icon-bar__export-icon-button"></button><div id="slot"></div><div id="dialog"></div>`;
  const $ = (s: string) => document.querySelector<HTMLElement>(s)!;
  let start = new Date(2026, 11, 16), end = new Date(2026, 11, 29);
  const days = () => Math.round((Date.UTC(end.getFullYear(), end.getMonth(), end.getDate()) - Date.UTC(start.getFullYear(), start.getMonth(), start.getDate())) / 86_400_000) + 1;
  $(".date-range-picker__bar").onclick = () => {
    $("#slot").innerHTML = `<div class="date-range-picker__popup-container"><input name="start_date"><input name="end_date"><button class="ok"></button></div>`;
    const picker = (name: string, set: (d: Date) => void) => {
      (document.querySelector(`[name=${name}]`) as any)._flatpickr = { setDate: (d: Date) => set(d), close() {} };
    };
    picker("start_date", (d) => { start = d; }); picker("end_date", (d) => { end = d; });
    $("#slot .ok").onclick = () => {
      if (days() > 90) return;
      $("#slot").innerHTML = ""; $(".date-range-picker__time-duration").textContent = `${days()}일`;
    };
  };
  $(".report-icon-bar__export-icon-button").onclick = () => {
    $("#dialog").innerHTML = `<div class="dialog-window--show"><button class="modal-dialog__upper-right-close-button"></button>
      <export-dialog><button name="submitExport"></button></export-dialog></div>`;
    $(".modal-dialog__upper-right-close-button").onclick = () => { $("#dialog").innerHTML = ""; };
    $("[name=submitExport]").onclick = () => { exported.push(`${text(start)}~${text(end)}`); $("export-dialog").innerHTML = ""; };
  };
}

beforeEach(() => { exported = []; delete (window as any).__clarityExport; });
afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ""; });
const at = (iso: string) => vi.useFakeTimers({ now: new Date(iso) });
const status = () => document.getElementById("clarity-export-status")?.textContent;

test.each([
  ["2026-12-29T20:00:00", ["2026-11-13~2026-12-29"]],
  ["2027-02-10T08:00:00", ["2026-11-13~2027-2-10"]],
  ["2027-02-11T08:00:00", ["2026-11-13~2027-2-10", "2027-2-11~2027-2-11"]],
  ["2027-06-01T08:00:00", ["2026-11-13~2027-2-10", "2027-2-11~2027-5-11", "2027-5-12~2027-6-1"]],
])("시작일부터 오늘(%s)까지 90일씩 나눠 빠짐없이 내보낸다", async (now, expected) => {
  at(now);
  fakeOverview();
  runPage();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(exported).toEqual(expected);
  expect(status()).toContain("완료");
});

test("같은 화면에 두 번 넣어도 한 번만 내보낸다", async () => {
  at("2026-12-29T20:00:00");
  fakeOverview();
  runPage(); runPage();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(exported).toHaveLength(1);
});

test("화면 구조가 바뀌면 내보내지 않고 오류를 보인다", async () => {
  at("2026-12-29T20:00:00");
  fakeOverview();
  document.querySelector(".report-icon-bar__export-icon-button")!.remove();
  runPage();
  await vi.advanceTimersByTimeAsync(300_000);
  expect(exported).toEqual([]);
  expect(status()).toContain("중단");
});

/** 배경 스크립트를 가짜 chrome으로 실행한다. */
function background() {
  const on: Record<string, (...a: any[]) => Promise<void>> = {};
  let store: Record<string, unknown> = {};
  const executeScript = vi.fn().mockResolvedValue([]);
  const listen = (name: string) => ({ addListener: (fn: any) => { on[name] = fn; } });
  const chrome = {
    action: { onClicked: listen("click") },
    tabs: { onUpdated: listen("updated"), create: vi.fn().mockResolvedValue({ id: 7 }), update: vi.fn() },
    scripting: { executeScript },
    downloads: { onDeterminingFilename: listen("filename") },
    storage: { session: {
      get: async () => ({ ...store }), set: async (v: object) => { store = { ...store, ...v }; }, remove: async (k: string) => { delete store[k]; },
    } },
  };
  new Function("chrome", source("background.js"))(chrome);
  const loaded = (id: number, url: string) => on.updated(id, { status: "complete" }, { id, url });
  const ran = () => executeScript.mock.calls.map((c) => c[0].files?.[0] ?? "home");
  return { on, loaded, ran };
}

const HOME = "https://clarity.dexcom.eu/", REPORT = "https://clarity.dexcom.eu/i/#/overview";
test("배경: 첫 화면에서 한 번 누르고, 로그인 주소는 건드리지 않고, 보고서에서 내보낸다", async () => {
  const b = background();
  await b.on.click();
  await b.loaded(7, HOME);
  await b.loaded(7, "https://signup.dexcom.eu/connect/authorize");
  await b.loaded(7, HOME);
  expect(b.ran()).toEqual(["home"]);
  await b.loaded(7, REPORT);
  await b.loaded(7, REPORT);
  expect(b.ran()).toEqual(["home", "page.js"]);
});

test("배경: 아이콘을 누르지 않았거나 다른 탭이면 아무것도 하지 않는다", async () => {
  const b = background();
  await b.loaded(7, REPORT);
  await b.on.click();
  await b.loaded(8, REPORT);
  expect(b.ran()).toEqual([]);
});

test("배경: Clarity에서 받은 CSV만 Health Data Export 폴더로 보낸다", () => {
  const b = background();
  const saved = (item: object) => {
    const suggest = vi.fn();
    b.on.filename({ referrer: "", ...item }, suggest);
    return suggest.mock.calls[0]?.[0];
  };
  const to = { filename: "Health Data Export/Clarity_a.csv", conflictAction: "uniquify" };
  expect(saved({ url: "https://clarity.dexcom.eu/x", filename: "Clarity_a.csv" })).toEqual(to);
  expect(saved({ url: "blob:https://clarity.dexcom.eu/123", filename: "Clarity_a.csv" })).toEqual(to);
  // 관계없는 다운로드는 Chrome의 기본 위치를 그대로 쓴다.
  expect(saved({ url: "https://clarity.dexcom.eu/x", filename: "report.pdf" })).toBeUndefined();
  expect(saved({ url: "https://example.com/x", filename: "Clarity_a.csv" })).toBeUndefined();
  expect(saved({ url: "https://clarity.dexcom.eu.example.com/x", filename: "Clarity_a.csv" })).toBeUndefined();
});

test("권한은 Clarity 주소로 제한한다", () => {
  const m = JSON.parse(source("manifest.json"));
  expect(m.host_permissions).toEqual(["https://clarity.dexcom.eu/*"]);
  expect(m.permissions.sort()).toEqual(["downloads", "scripting", "storage"]);
});
