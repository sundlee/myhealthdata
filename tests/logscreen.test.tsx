// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import LogScreen from "../components/log/LogScreen";
import { listDay } from "../lib/data/log";

vi.mock("../lib/supabase/client", () => ({ createBrowserSupabase: () => ({}) }));
vi.mock("../lib/supabase/auth-guard", () => ({
  withAuth: (_sb: unknown, fn: () => unknown) => fn(), isSignedOutError: () => false,
}));
vi.mock("../lib/data/log", async (original) => ({
  ...(await original<typeof import("../lib/data/log")>()),
  listDay: vi.fn().mockResolvedValue([]),
  loadItemHistory: vi.fn().mockResolvedValue({ names: [], recent: [] }),
  latestWeight: vi.fn().mockResolvedValue(null),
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
