// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import BloodPressureForm from "../components/log/BloodPressureForm";
import LogScreen from "../components/log/LogScreen";
import MealForm from "../components/log/MealForm";
import WeightForm from "../components/log/WeightForm";
import { listDay } from "../lib/data/log";
import { listDrafts, readDraft, writeDraft } from "../lib/drafts";

vi.mock("../lib/supabase/client", () => ({ createBrowserSupabase: () => ({}) }));
vi.mock("../lib/supabase/auth-guard", () => ({ withAuth: (_sb: unknown, fn: () => unknown) => fn(), isSignedOutError: () => false }));
vi.mock("../lib/data/log", async (original) => ({
  ...(await original<typeof import("../lib/data/log")>()),
  listDay: vi.fn().mockResolvedValue([]), loadDayRises: vi.fn().mockResolvedValue({}),
  loadItemHistory: vi.fn().mockResolvedValue({ names: [], recent: [] }),
  latestWeight: vi.fn().mockResolvedValue(72.4), latestBloodPressure: vi.fn().mockResolvedValue(null), loadDayTags: vi.fn().mockResolvedValue([]),
}));

const DAY = "2026-12-13";
beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); vi.useRealTimers(); });

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name: string | RegExp) => act(async () => { fireEvent.click(screen.getByRole("button", { name })); });
const mealForm = (over = {}) => render(<MealForm kind="meal" save={vi.fn().mockResolvedValue("m1")} names={[]} frequent={[]} day={DAY} {...over} />);
const NOTICE = /임시 저장한 내용을 불러왔습니다/;
const edited = { id: "m1", draft: { eatenAt: Date.parse(`${DAY}T11:42:00Z`), kind: "meal" as const, note: "원래", items: [{ name: "두유", amount: null }] } };

test("저장소: 7일이 지난 임시 저장은 버린다", () => {
  vi.useFakeTimers({ now: Date.parse("2026-12-13T00:00:00Z") });
  writeDraft({ kind: "weight", day: DAY }, { kg: "70" });
  vi.setSystemTime(Date.parse("2026-12-19T23:00:00Z"));
  expect(listDrafts()).toEqual([{ kind: "weight", day: DAY }]);
  vi.setSystemTime(Date.parse("2026-12-20T00:00:01Z"));
  expect(listDrafts()).toEqual([]);
  expect(readDraft({ kind: "weight", day: DAY })).toBeNull();
  expect(localStorage).toHaveLength(0);
});

test("저장소: 깨진 값은 무시한다", () => {
  localStorage.setItem(`draft:v1:weight:${DAY}`, "{");
  expect(readDraft({ kind: "weight", day: DAY })).toBeNull();
  expect(listDrafts()).toEqual([]);
});

test("식사: 저장하지 않고 화면을 떠나도 입력이 돌아온다", async () => {
  mealForm();
  type("이름", "두유"); type("양", "1개");
  await click("추가");
  type("이름", "오"); type("메모", "점심"); type("먹은 시각", `${DAY}T12:10`);
  await click("북마크");
  cleanup();

  mealForm();
  expect(screen.getByText("두유")).toBeInTheDocument();
  expect(screen.getByLabelText("두유 양")).toHaveValue("1개");
  expect(screen.getByLabelText("이름")).toHaveValue("오");
  expect(screen.getByLabelText("메모")).toHaveValue("점심");
  expect(screen.getByLabelText("먹은 시각")).toHaveValue(`${DAY}T12:10`);
  expect(screen.getByRole("button", { name: "북마크" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByText(NOTICE)).toBeInTheDocument();
});

test("입력하지 않았으면 임시 저장하지 않는다", () => {
  mealForm();
  expect(listDrafts()).toEqual([]);
  cleanup();
  mealForm();
  expect(screen.queryByText(NOTICE)).toBeNull();
});

test("저장하면 임시 저장을 지우고, 실패하면 남긴다", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const save = vi.fn().mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce("m1");
  mealForm({ save });
  type("이름", "두유");
  await click("추가");
  await click("저장");
  expect(listDrafts()).toHaveLength(1);
  await click("저장");
  expect(listDrafts()).toEqual([]);
  vi.mocked(console.error).mockRestore();
});

test("수정: 임시 저장은 그 기록에만 쓰고, 지우면 원래 값으로 돌아간다", async () => {
  mealForm({ initial: edited });
  type("메모", "고침"); type("먹은 시각", `${DAY}T12:00`);
  cleanup();

  mealForm();
  expect(screen.getByLabelText("메모")).toHaveValue("");
  cleanup();

  mealForm({ initial: edited });
  expect(screen.getByLabelText("메모")).toHaveValue("고침");
  await click("임시 저장 지우기");
  expect(screen.getByLabelText("메모")).toHaveValue("원래");
  expect(screen.getByLabelText("먹은 시각")).toHaveValue(`${DAY}T11:42`);
  expect(screen.queryByText(NOTICE)).toBeNull();
  expect(listDrafts()).toEqual([]);
});

test("수정을 저장하거나 기록을 삭제하면 임시 저장을 지운다", async () => {
  mealForm({ initial: edited });
  type("메모", "고침");
  await click("수정 저장");
  expect(listDrafts()).toEqual([]);
  cleanup();
  mealForm({ initial: edited, onDelete: vi.fn().mockResolvedValue(undefined) });
  type("메모", "고침");
  await click("삭제");
  await click("삭제 확인");
  expect(listDrafts()).toEqual([]);
});

test("체중: 미리 채운 값은 임시 저장하지 않고, 고친 값은 돌아온다", () => {
  const form = () => render(<WeightForm save={vi.fn()} day={DAY} lastKg={72.4} />);
  form();
  expect(listDrafts()).toEqual([]);
  type("체중 (kg)", "71.9");
  cleanup();
  form();
  expect(screen.getByLabelText("체중 (kg)")).toHaveValue("71.9");
});

test("혈압: 입력이 돌아온다", () => {
  const form = () => render(<BloodPressureForm save={vi.fn()} day={DAY} />);
  form();
  type("수축기 혈압 (mmHg)", "121"); type("맥박 (bpm)", "60");
  cleanup();
  form();
  expect(screen.getByLabelText("수축기 혈압 (mmHg)")).toHaveValue("121");
  expect(screen.getByLabelText("맥박 (bpm)")).toHaveValue("60");
});

const open = () => act(async () => { render(<LogScreen />); });

test("기록 화면: 다른 날짜에 작성 중인 기록을 알리고 이어서 쓴다", async () => {
  writeDraft({ kind: "weight", day: "2026-11-20" }, { kg: "71.9", note: "공복", time: null });
  await open();
  await click("2026-11-20 체중 이어서 쓰기");
  expect(screen.getByLabelText("날짜")).toHaveValue("2026-11-20");
  expect(screen.getByLabelText("체중 (kg)")).toHaveValue("71.9");
  expect(screen.queryByRole("button", { name: /이어서 쓰기/ })).toBeNull();
});

test("기록 화면: 수정하던 기록을 이어서 쓴다", async () => {
  mealForm({ initial: edited });
  type("메모", "고침");
  cleanup();
  vi.mocked(listDay).mockImplementation(async (_sb, date) =>
    date === DAY ? [{ type: "meal", id: "m1", time: "11:42", text: "두유", meal: edited.draft }] : []);
  await open();
  await click(`${DAY} 식사 수정 이어서 쓰기`);
  expect(screen.getByRole("button", { name: "수정 저장" })).toBeInTheDocument();
  expect(screen.getByLabelText("메모")).toHaveValue("고침");
  vi.mocked(listDay).mockReset().mockResolvedValue([]);
});

test("기록 화면: 다른 탭에 작성 중인 기록을 지울 수 있다", async () => {
  await open();
  type("메모", "점심");
  await act(async () => { fireEvent.click(screen.getByRole("tab", { name: "체중" })); });
  expect(screen.getByRole("button", { name: /식사 이어서 쓰기/ })).toBeInTheDocument();
  await click(/식사 임시 저장 지우기/);
  expect(screen.queryByRole("button", { name: /이어서 쓰기/ })).toBeNull();
  expect(listDrafts()).toEqual([]);
});

test("수정: 바꾼 종류도 임시 저장한다", async () => {
  mealForm({ initial: edited });
  await act(async () => { fireEvent.click(screen.getByRole("radio", { name: "약·영양제" })); });
  cleanup();
  mealForm({ initial: edited });
  expect(screen.getByRole("radio", { name: "약·영양제" })).toBeChecked();
});

test("혈압: 미리 채운 값은 임시 저장하지 않고, 고친 값만 돌아온다", () => {
  const form = (systolic: number) =>
    render(<BloodPressureForm save={vi.fn()} day={DAY} last={{ systolic, diastolic: 82, pulse: 66 }} />);
  form(128);
  expect(listDrafts()).toEqual([]);
  type("이완기 혈압 (mmHg)", "79");
  cleanup();
  form(131);
  expect(screen.getByLabelText("수축기 혈압 (mmHg)")).toHaveValue("131");
  expect(screen.getByLabelText("이완기 혈압 (mmHg)")).toHaveValue("79");
});
