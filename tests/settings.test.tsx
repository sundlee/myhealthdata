// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ load: vi.fn(), add: vi.fn(), remove: vi.fn(), names: vi.fn() }));
vi.mock("../lib/supabase/client", () => ({ createBrowserSupabase: () => ({}) }));
vi.mock("../lib/supabase/auth-guard", () => ({ withAuth: (_sb: unknown, fn: () => unknown) => fn(), isSignedOutError: () => false }));
vi.mock("../lib/data/excluded-foods", () => ({
  loadExcludedFoods: mocks.load, addExcludedFood: mocks.add, removeExcludedFood: mocks.remove,
}));
vi.mock("../lib/data/log", async (orig) => ({ ...(await orig<object>()), loadItemNames: mocks.names }));
import SettingsScreen from "../components/settings/SettingsScreen";

beforeEach(() => {
  mocks.load.mockReset().mockResolvedValue(["피자"]);
  mocks.names.mockReset().mockResolvedValue(["두유", "두유 라떼", "피자"]);
  mocks.add.mockReset().mockResolvedValue(undefined);
  mocks.remove.mockReset().mockResolvedValue(undefined);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const open = () => act(async () => { render(<SettingsScreen />); });
const type = (value: string) => fireEvent.change(screen.getByLabelText("음식 이름"), { target: { value } });
const click = (name: string) => act(async () => { fireEvent.click(screen.getByRole("button", { name })); });
const list = () => within(screen.getByRole("list", { name: "예외 음식" }));

test("이름을 정리해 추가하고 바로 저장한다", async () => {
  await open();
  type("  두유   라떼 ");
  await click("추가");
  expect(mocks.add).toHaveBeenCalledWith({}, "두유 라떼");
  expect(list().getByText("두유 라떼")).toBeInTheDocument();
  expect(screen.getByLabelText("음식 이름")).toHaveValue("");
});

test("기록한 이름을 추천하고, 이미 넣은 음식은 추천하지 않는다", async () => {
  await open();
  type("피");
  expect(screen.queryByRole("button", { name: "피자" })).toBeNull();
  type("두유");
  await click("두유 라떼");
  expect(mocks.add).toHaveBeenCalledWith({}, "두유 라떼");
});

test("이미 있는 음식은 다시 저장하지 않는다", async () => {
  await open();
  type("피자");
  await click("추가");
  expect(mocks.add).not.toHaveBeenCalled();
  expect(list().getAllByRole("listitem")).toHaveLength(1);
});

test("삭제한다", async () => {
  await open();
  await click("피자 삭제");
  expect(mocks.remove).toHaveBeenCalledWith({}, "피자");
  expect(screen.getByText("예외 음식이 없습니다.")).toBeInTheDocument();
});

test("저장하지 못하면 알리고 목록과 입력을 그대로 둔다", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.add.mockRejectedValue(new Error("x"));
  await open();
  type("떡");
  await click("추가");
  expect(screen.getByRole("alert")).toHaveTextContent("저장하지 못했습니다");
  expect(list().queryByText("떡")).toBeNull();
  expect(screen.getByLabelText("음식 이름")).toHaveValue("떡");
});

test("목록을 불러오지 못하면 입력 칸을 내지 않는다", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.load.mockRejectedValue(new Error("x"));
  await open();
  expect(screen.getByRole("alert")).toHaveTextContent("예외 음식 목록을 불러오지 못했습니다");
  expect(screen.queryByLabelText("음식 이름")).toBeNull();
});

test("추천 이름을 불러오지 못해도 추가할 수 있다", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.names.mockRejectedValue(new Error("x"));
  await open();
  type("떡");
  await click("추가");
  expect(mocks.add).toHaveBeenCalledWith({}, "떡");
});
