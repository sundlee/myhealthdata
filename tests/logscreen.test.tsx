// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import LogScreen from "../components/log/LogScreen";
import { invalidateWindow } from "../lib/data/window-cache";
import { latestBloodPressure, listDay, loadDayRises, loadDayTags, saveBloodPressure, saveDayTags } from "../lib/data/log";

vi.mock("../lib/supabase/client", () => ({ createBrowserSupabase: () => ({}) }));
vi.mock("../lib/supabase/auth-guard", () => ({
  withAuth: (_sb: unknown, fn: () => unknown) => fn(), isSignedOutError: () => false,
}));
vi.mock("../lib/data/window-cache", () => ({ invalidateWindow: vi.fn() }));
vi.mock("../lib/data/log", async (original) => ({
  ...(await original<typeof import("../lib/data/log")>()),
  listDay: vi.fn().mockResolvedValue([]),
  loadDayRises: vi.fn().mockResolvedValue({}),
  loadItemHistory: vi.fn().mockResolvedValue({ names: [], recent: [] }),
  latestWeight: vi.fn().mockResolvedValue(null),
  latestBloodPressure: vi.fn().mockResolvedValue(null),
  loadDayTags: vi.fn().mockResolvedValue([]),
  saveDayTags: vi.fn().mockResolvedValue(undefined),
  deleteMeal: vi.fn().mockResolvedValue(undefined),
  saveWeight: vi.fn().mockResolvedValue("w1"),
  saveBloodPressure: vi.fn().mockResolvedValue("b1"),
}));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const open = async () => {
  await act(async () => { render(<LogScreen />); });
  return screen.getByLabelText("날짜");
};
const set = (input: HTMLElement, value: string) => act(async () => { fireEvent.change(input, { target: { value } }); });

test("기록 시작일에서는 전날로 갈 수 없다", async () => {
  const input = await open();
  expect(input).toHaveAttribute("min", "2026-11-13");
  await set(input, "2026-11-14");
  expect(screen.getByRole("button", { name: "전날" })).toBeEnabled();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "전날" })); });
  expect(input).toHaveValue("2026-11-13");
  expect(screen.getByRole("button", { name: "전날" })).toBeDisabled();
});

test("시작일 전 날짜를 입력하면 이동하지 않고, 칸을 벗어나면 되돌린다", async () => {
  const input = await open();
  await set(input, "2026-11-20");
  await set(input, "2026-11-12");
  expect(vi.mocked(listDay).mock.calls.map((c) => c[1])).not.toContain("2026-11-12");
  await act(async () => { fireEvent.blur(input); });
  expect(input).toHaveValue("2026-11-20");
  expect(screen.getByRole("status")).toHaveTextContent("2026년 11월 13일");
});

test("화살표 키로는 시작일 전 날짜로 바뀌지 않는다", async () => {
  const input = await open();
  await set(input, "2026-11-13");
  fireEvent.keyDown(input, { key: "ArrowDown" });
  await set(input, "2026-11-12");
  expect(input).toHaveValue("2026-11-13");
  fireEvent.keyDown(input, { key: "ArrowUp" });
  await set(input, "2026-11-14");
  expect(input).toHaveValue("2026-11-14");
});

test("숫자로 연도를 치는 중간값은 지우지 않는다", async () => {
  const input = await open();
  fireEvent.keyDown(input, { key: "ArrowUp" });
  fireEvent.keyDown(input, { key: "2" });
  await set(input, "0002-12-19");
  expect(input).toHaveValue("0002-12-19");
});

const at = (iso: string) => vi.setSystemTime(new Date(iso));
const clickToday = () => act(async () => { fireEvent.click(screen.getByRole("button", { name: "오늘" })); });

test("오늘 버튼: 다른 날짜에서 오늘 날짜와 현재 시각으로 바꾼다", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    at("2026-12-19T07:30:00+09:00");
    const input = await open();
    await set(input, "2026-12-01");
    at("2026-12-19T09:15:00+09:00");
    await clickToday();
    expect(input).toHaveValue("2026-12-19");
    expect(screen.getByLabelText("먹은 시각")).toHaveValue("2026-12-19T09:15");
  } finally { vi.useRealTimers(); }
});

test("오늘 버튼: 이미 오늘이면 직접 고친 시각만 현재로 바꾸고 입력한 항목은 남긴다", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    at("2026-12-19T07:30:00+09:00");
    await open();
    fireEvent.change(screen.getByLabelText("먹은 시각"), { target: { value: "2026-12-18T06:00" } });
    fireEvent.change(screen.getByLabelText("이름"), { target: { value: "두유" } });
    fireEvent.click(screen.getByRole("button", { name: "추가" }));
    at("2026-12-19T09:15:00+09:00");
    await clickToday();
    expect(screen.getByLabelText("먹은 시각")).toHaveValue("2026-12-19T09:15");
    expect(screen.getByText("두유")).toBeInTheDocument();
  } finally { vi.useRealTimers(); }
});

test.each(["체중", "혈압"])("오늘 버튼: %s 폼의 측정 시각도 현재로 바꾼다", async (name) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    at("2026-12-19T07:30:00+09:00");
    await open();
    await act(async () => { fireEvent.click(screen.getByRole("tab", { name })); });
    const time = screen.getByLabelText("측정 시각");
    fireEvent.change(time, { target: { value: "2026-12-10T06:00" } });
    at("2026-12-19T09:15:00+09:00");
    await clickToday();
    expect(time).toHaveValue("2026-12-19T09:15");
  } finally { vi.useRealTimers(); }
});

test("날짜 태그: 날짜를 옮기면 그 날의 태그를 보여주고, 추가하면 그 날짜에 저장한다", async () => {
  vi.mocked(loadDayTags).mockImplementation(async (_sb, d) => (d === "2026-12-01" ? ["여행"] : []));
  const input = await open();
  expect(screen.queryByText("여행")).toBeNull();
  await set(input, "2026-12-01");
  expect(screen.getByText("여행")).toBeInTheDocument();
  await act(async () => { fireEvent.change(screen.getByLabelText("날짜 태그"), { target: { value: "회식 " } }); });
  expect(vi.mocked(saveDayTags).mock.calls.map((c) => c.slice(1))).toEqual([["2026-12-01", ["여행", "회식"]]]);
});

test("날짜 태그: 저장이 끝나기 전에 날짜를 옮겼다 돌아와도 저장한 뒤의 태그를 읽는다", async () => {
  const stored: Record<string, string[]> = {};
  let finish = () => {};
  vi.mocked(loadDayTags).mockImplementation(async (_sb, d) => stored[d] ?? []);
  vi.mocked(saveDayTags).mockImplementationOnce((_sb, d, t) => new Promise((r) => { finish = () => { stored[d] = t; r(); }; }));
  const input = await open();
  await set(input, "2026-12-01");
  await act(async () => { fireEvent.change(screen.getByLabelText("날짜 태그"), { target: { value: "회식 " } }); });
  await set(input, "2026-12-02");
  await set(input, "2026-12-01");
  await act(async () => { finish(); });
  expect(screen.getByText("회식")).toBeInTheDocument();
});

test("혈압 탭은 체중 탭 오른쪽에 있고, 목록에서 고르면 수정 폼을 연다", async () => {
  vi.mocked(listDay).mockResolvedValueOnce([{
    type: "bloodPressure", id: "b1", time: "07:10", text: "120/80mmHg",
    bloodPressure: { date: "2026-12-13", time: "07:10", systolic: 120, diastolic: 80, pulse: null, note: null },
  }]);
  await open();
  expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["식사", "약·영양제", "체중", "혈압"]);
  await act(async () => { fireEvent.click(screen.getByRole("tab", { name: "혈압" })); });
  expect(screen.getByLabelText("수축기 혈압 (mmHg)")).toHaveValue("");
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: /120\/80mmHg/ })); });
  expect(screen.getByLabelText("수축기 혈압 (mmHg)")).toHaveValue("120");
  expect(screen.getByRole("button", { name: "수정 저장" })).toBeInTheDocument();
});

const mealEntry = { type: "meal" as const, id: "m1", time: "12:00", text: "두유", meal: { eatenAt: 0, kind: "meal" as const, note: null, items: [] } };

test("하루 목록에 혈당 상승폭을 보여준다", async () => {
  vi.mocked(listDay).mockResolvedValueOnce([mealEntry]);
  vi.mocked(loadDayRises).mockResolvedValueOnce({ m1: { mealId: "m1", status: "ok", rise: 42 } });
  await open();
  expect(screen.getByRole("button", { name: /두유/ })).toHaveTextContent("+42");
});

test("상승폭을 읽지 못해도 하루 목록은 보여준다", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(listDay).mockResolvedValueOnce([mealEntry]);
  vi.mocked(loadDayRises).mockRejectedValueOnce(new Error("boom"));
  await open();
  expect(screen.getByRole("button", { name: /두유/ })).toBeInTheDocument();
  expect(screen.queryByRole("alert")).toBeNull();
  log.mockRestore();
});

test("기록을 저장하거나 삭제하면 대시보드가 다시 읽도록 한다", async () => {
  vi.mocked(listDay).mockResolvedValueOnce([mealEntry]);
  await open();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: /두유/ })); });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "삭제" })); });
  expect(invalidateWindow).not.toHaveBeenCalled();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "삭제 확인" })); });
  expect(invalidateWindow).toHaveBeenCalledTimes(1);
  await act(async () => { fireEvent.click(screen.getByRole("tab", { name: "체중" })); });
  fireEvent.change(screen.getByLabelText("체중 (kg)"), { target: { value: "70" } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "저장" })); });
  expect(invalidateWindow).toHaveBeenCalledTimes(2);
});

test("혈압 탭: 최근 혈압을 채우고, 저장하면 새 최근 혈압으로 다시 채운다", async () => {
  vi.mocked(latestBloodPressure)
    .mockResolvedValueOnce({ systolic: 128, diastolic: 82, pulse: 66 })
    .mockResolvedValueOnce({ systolic: 129, diastolic: 82, pulse: 66 });
  await open();
  await act(async () => { fireEvent.click(screen.getByRole("tab", { name: "혈압" })); });
  expect(screen.getByLabelText("수축기 혈압 (mmHg)")).toHaveValue("128");
  fireEvent.click(screen.getByRole("button", { name: "수축기 혈압 1 늘리기" }));
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "저장" })); });
  expect(vi.mocked(saveBloodPressure).mock.calls[0][1]).toMatchObject({ systolic: 129, diastolic: 82, pulse: 66 });
  expect(screen.getByLabelText("수축기 혈압 (mmHg)")).toHaveValue("129");
});
