// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ loadWindow: vi.fn(), uploadClarity: vi.fn(), uploadHealth: vi.fn(), withAuth: vi.fn(), loadRecords: vi.fn(), restoreRecords: vi.fn() }));
vi.mock("../lib/supabase/client", () => ({ createBrowserSupabase: () => ({}) }));
vi.mock("../lib/data/load", () => ({ loadWindow: mocks.loadWindow }));
vi.mock("../lib/data/export", async original => ({
  ...(await original<typeof import("../lib/data/export")>()), loadRecords: mocks.loadRecords,
}));
vi.mock("../lib/data/restore", async original => ({
  ...(await original<typeof import("../lib/data/restore")>()), restoreRecords: mocks.restoreRecords,
}));
vi.mock("../lib/data/upload", () => ({ uploadClarity: mocks.uploadClarity, uploadHealth: mocks.uploadHealth }));
vi.mock("../lib/supabase/auth-guard", async original => ({
  ...(await original<typeof import("../lib/supabase/auth-guard")>()), withAuth: mocks.withAuth,
}));
import Dashboard from "../components/dashboard/Dashboard";
import { invalidateWindow } from "../lib/data/window-cache";
import { SignedOutError } from "../lib/supabase/auth-guard";

const EMPTY = { readings: [], health: null, meals: [], weights: [], bloodPressures: [], notes: {} };
const CSV = "h\n1,2026-12-13T08:00:00,EGV,,,,,100,,,,,60,T1\n";
const csvFile = () => new File([CSV], "a.csv", { type: "text/csv" });
const RESULT = { rows: 1, from: "2026-12-12T23:00:00.000Z", to: "2026-12-12T23:00:00.000Z" };

function deferred<T>() {
  let resolve!: (v: T) => void, reject!: (e: unknown) => void;
  const promise = new Promise<T>((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
}
async function open() {
  const { container } = render(<Dashboard />);
  await screen.findByText(/Dexcom Clarity CSV: 필요합니다/);
  const input = container.querySelector<HTMLInputElement>("header input[type=file]")!;
  return (files: File[]) => fireEvent.change(input, { target: { files } });
}
const value = () => Number(screen.getByRole("progressbar").getAttribute("aria-valuenow"));
const loadButton = () => screen.getByRole("button", { name: "새 파일 불러오기" });

beforeEach(() => {
  invalidateWindow();
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  mocks.withAuth.mockReset().mockImplementation((_sb: unknown, fn: () => unknown) => fn());
  mocks.loadWindow.mockReset().mockResolvedValue(EMPTY);
  mocks.uploadClarity.mockReset().mockResolvedValue(RESULT);
  mocks.uploadHealth.mockReset();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

test("처리하는 동안 프로그레스바가 나아가고, 끝나면 사라진다", async () => {
  const up = deferred<typeof RESULT>(), reload = deferred<typeof EMPTY>();
  mocks.uploadClarity.mockReturnValue(up.promise);
  const pick = await open();
  expect(screen.queryByRole("progressbar")).toBeNull();
  mocks.loadWindow.mockReturnValue(reload.promise);

  pick([csvFile()]);
  expect(screen.getByRole("progressbar")).toBeInTheDocument();
  expect(loadButton()).toBeDisabled();
  await waitFor(() => expect(mocks.uploadClarity).toHaveBeenCalled());
  const onProgress = mocks.uploadClarity.mock.calls[0][2];
  const start = value();
  act(() => onProgress(500, 1000));
  const half = value();
  expect(half).toBeGreaterThan(start);
  act(() => onProgress(1000, 1000));
  expect(value()).toBeGreaterThan(half);
  expect(value()).toBeLessThan(100);

  await act(async () => up.resolve(RESULT));
  expect(await screen.findByText(/대시보드를 새로 그리는 중/)).toBeInTheDocument();
  await act(async () => reload.resolve(EMPTY));
  await waitFor(() => expect(screen.queryByRole("progressbar")).toBeNull());
  expect(screen.getByRole("status")).toHaveTextContent("측정값 1개 저장");
  expect(loadButton()).toBeEnabled();
});

test("여러 파일이면 몇 번째 파일인지 보여준다", async () => {
  const second = deferred<typeof RESULT>();
  mocks.uploadClarity.mockResolvedValueOnce(RESULT).mockReturnValueOnce(second.promise);
  const pick = await open();
  pick([csvFile(), csvFile()]);
  expect(screen.getByText(/1\/2/)).toBeInTheDocument();
  expect(await screen.findByText(/2\/2/)).toBeInTheDocument();
  await act(async () => second.resolve(RESULT));
  await waitFor(() => expect(screen.queryByRole("progressbar")).toBeNull());
});

test("파일이 실패해도 프로그레스바가 사라진다", async () => {
  mocks.uploadClarity.mockRejectedValue(new Error("boom"));
  (await open())([csvFile()]);
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("a.csv: boom"));
  expect(screen.queryByRole("progressbar")).toBeNull();
});

test("로그아웃 상태여도 프로그레스바가 사라진다", async () => {
  const pick = await open();
  mocks.withAuth.mockRejectedValue(new SignedOutError());
  pick([csvFile()]);
  await waitFor(() => expect(screen.queryByRole("progressbar")).toBeNull());
  expect(mocks.uploadClarity).not.toHaveBeenCalled();
});

test("처리하는 동안 놓은 파일은 받지 않는다", async () => {
  const up = deferred<typeof RESULT>();
  mocks.uploadClarity.mockReturnValue(up.promise);
  const pick = await open();
  pick([csvFile()]);
  await waitFor(() => expect(mocks.uploadClarity).toHaveBeenCalledTimes(1));
  fireEvent.drop(window, { dataTransfer: { files: [csvFile()] } });
  await act(() => new Promise(r => setTimeout(r, 100)));
  await act(async () => up.resolve(RESULT));
  await waitFor(() => expect(screen.queryByRole("progressbar")).toBeNull());
  expect(mocks.uploadClarity).toHaveBeenCalledTimes(1);
});

test("혈당 데이터가 없어도 혈압 기록이 있으면 보여주고, 파일 첨부 안내도 유지한다", async () => {
  const date = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
  mocks.loadWindow.mockResolvedValue({
    ...EMPTY, bloodPressures: [{ date, time: "00:00", systolic: 121, diastolic: 79, pulse: null, note: null }],
  });
  await open();
  expect(await screen.findByText("121/79")).toBeInTheDocument();
});

test("처음 불러오는 동안 안내를 보여준다", async () => {
  const first = deferred<typeof EMPTY>();
  mocks.loadWindow.mockReturnValue(first.promise);
  render(<Dashboard />);
  expect(screen.getByText("불러오는 중…")).toBeInTheDocument();
  await act(async () => first.resolve(EMPTY));
  expect(screen.queryByText("불러오는 중…")).toBeNull();
});

test("파일을 올리면 공유한 데이터를 버리고 새로 읽는다", async () => {
  const pick = await open();
  expect(mocks.loadWindow).toHaveBeenCalledTimes(1);
  pick([csvFile()]);
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("측정값 1개 저장"));
  expect(mocks.loadWindow).toHaveBeenCalledTimes(2);
});

test("내보내기: 고른 형식의 파일을 내려받는다", async () => {
  mocks.loadRecords.mockResolvedValue({ meals: [], weights: [], bloodPressures: [], dayNotes: [], dayTags: [] });
  const names: string[] = [];
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} }));
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { names.push(this.download); });
  await open();
  for (const name of ["CSV (엑셀)", "JSON (백업)"]) {
    await act(async () => { fireEvent.click(screen.getByRole("button", { name })); });
  }
  expect(names).toEqual([expect.stringMatching(/^myhealthdata-\d{4}-\d\d-\d\d\.csv$/), expect.stringMatching(/\.json$/)]);
  click.mockRestore();
});

test("내보내기가 실패하면 알린다", async () => {
  mocks.loadRecords.mockRejectedValue(new Error("boom"));
  await open();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "CSV (엑셀)" })); });
  expect(screen.getByRole("status")).toHaveTextContent("내보내지 못했습니다: boom");
});

const NONE = { meals: [], weights: [], bloodPressures: [], dayNotes: [], dayTags: [] };
const WEIGHTS = [70, 71].map((kg, i) => ({ measured_on: `2026-12-1${i}`, measured_time: null, kg, note: null }));
const backup = (r: object) => new File([JSON.stringify({ version: 1, ...NONE, ...r })], "myhealthdata-2026-12-27.json", { type: "application/json" });
async function pickBackup(file: File) {
  await open();
  await act(async () => { fireEvent.change(screen.getByLabelText("백업 파일"), { target: { files: [file] } }); });
}

test("백업 복원: 추가할 기록을 먼저 보여주고, 확인한 뒤에만 저장한다", async () => {
  mocks.loadRecords.mockResolvedValue({ ...NONE, weights: [WEIGHTS[0]] });
  mocks.restoreRecords.mockReset().mockResolvedValue({ add: { ...NONE, weights: [WEIGHTS[1]] }, kept: 1 });
  await pickBackup(backup({ weights: WEIGHTS }));
  expect(await screen.findByText("추가할 기록: 체중 1건")).toBeInTheDocument();
  expect(screen.getByText(/이미 있는 기록 1건은 바꾸지 않습니다/)).toBeInTheDocument();
  expect(screen.getByText(/2026-12-11.*71\.0kg/)).toBeInTheDocument();
  expect(mocks.restoreRecords).not.toHaveBeenCalled();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "1건 추가" })); });
  expect(mocks.restoreRecords).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("status")).toHaveTextContent("체중 1건을 복원했습니다");
  expect(mocks.loadWindow).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("button", { name: "1건 추가" })).toBeNull();
});

test("백업 복원: 모두 있으면 추가할 것이 없다고 알린다", async () => {
  mocks.loadRecords.mockResolvedValue({ ...NONE, weights: WEIGHTS });
  await pickBackup(backup({ weights: WEIGHTS }));
  expect(await screen.findByText(/추가할 기록이 없습니다/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /건 추가/ })).toBeNull();
});

test("백업 복원: 취소하면 저장하지 않는다", async () => {
  mocks.loadRecords.mockResolvedValue(NONE);
  mocks.restoreRecords.mockReset();
  await pickBackup(backup({ weights: WEIGHTS }));
  fireEvent.click(await screen.findByRole("button", { name: "취소" }));
  expect(screen.queryByText(/^추가할 기록:/)).toBeNull();
  expect(mocks.restoreRecords).not.toHaveBeenCalled();
});

test("백업 복원: 잘못된 파일과 저장 실패를 알린다", async () => {
  await pickBackup(new File(["abc"], "x.json"));
  expect(await screen.findByRole("alert")).toHaveTextContent("JSON 백업 파일이 아닙니다");
  mocks.loadRecords.mockResolvedValue(NONE);
  mocks.restoreRecords.mockReset().mockRejectedValue(new Error("boom"));
  await act(async () => { fireEvent.change(screen.getByLabelText("백업 파일"), { target: { files: [backup({ weights: WEIGHTS })] } }); });
  await act(async () => { fireEvent.click(await screen.findByRole("button", { name: "2건 추가" })); });
  expect(screen.getByRole("alert")).toHaveTextContent("boom");
  expect(screen.getByRole("alert")).toHaveTextContent("다시 누르면 남은 기록만 추가합니다");
});

test("새 파일 불러오기에 백업 파일을 넣으면 백업 복원을 안내한다", async () => {
  const pick = await open();
  pick([backup({})]);
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("아래 \"백업 복원\"에서 고르세요"));
  expect(mocks.uploadHealth).not.toHaveBeenCalled();
});
