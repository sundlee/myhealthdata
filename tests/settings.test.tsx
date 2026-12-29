// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ load: vi.fn(), add: vi.fn(), remove: vi.fn(), names: vi.fn(), signOut: vi.fn(), goToLogin: vi.fn() }));
const SB = vi.hoisted(() => ({ auth: {} as { signOut?: unknown } }));
vi.mock("../lib/supabase/client", () => ({ createBrowserSupabase: () => SB }));
vi.mock("../lib/supabase/auth-guard", () => ({ withAuth: (_sb: unknown, fn: () => unknown) => fn(), isSignedOutError: () => false, goToLogin: mocks.goToLogin }));
vi.mock("../lib/data/excluded-foods", () => ({
  loadExcludedFoods: mocks.load, addExcludedFood: mocks.add, removeExcludedFood: mocks.remove,
}));
vi.mock("../lib/data/log", async (orig) => ({ ...(await orig<object>()), loadItemNames: mocks.names }));
import SettingsScreen from "../components/settings/SettingsScreen";

beforeEach(() => {
  SB.auth.signOut = mocks.signOut.mockReset().mockResolvedValue({ error: null });
  mocks.goToLogin.mockReset();
  mocks.load.mockReset().mockResolvedValue(["피자"]);
  mocks.names.mockReset().mockResolvedValue(["두유", "두유 라떼", "피자"]);
  mocks.add.mockReset().mockResolvedValue(undefined);
  mocks.remove.mockReset().mockResolvedValue(undefined);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const open = () => act(async () => { render(<SettingsScreen />); });
const LISTS = [["high", "혈당을 많이 올린 음식 예외"], ["low", "혈당을 거의 올리지 않은 음식 예외"]] as const;
/** 두 카드는 모양이 같다. 카드 하나 안에서만 찾는다. */
const inCard = (title: string) => {
  const card = within(screen.getByRole("region", { name: title }));
  return {
    card,
    type: (value: string) => fireEvent.change(card.getByLabelText("음식 이름"), { target: { value } }),
    click: (name: string) => act(async () => { fireEvent.click(card.getByRole("button", { name })); }),
    list: () => within(card.getByRole("list", { name: "예외 음식" })),
  };
};
const click = (name: string) => act(async () => { fireEvent.click(screen.getByRole("button", { name })); });

test.each(LISTS)("%s 목록: 이름을 정리해 추가하고 바로 저장한다", async (kind, title) => {
  await open();
  const { card, type, click, list } = inCard(title);
  type("  두유   라떼 ");
  await click("추가");
  expect(mocks.add).toHaveBeenCalledWith(SB, kind, "두유 라떼");
  expect(list().getByText("두유 라떼")).toBeInTheDocument();
  expect(card.getByLabelText("음식 이름")).toHaveValue("");
});

test.each(LISTS)("%s 목록: 기록한 이름을 추천하고, 이미 넣은 음식은 추천하지 않는다", async (kind, title) => {
  await open();
  const { card, type, click } = inCard(title);
  type("피");
  expect(card.queryByRole("button", { name: "피자" })).toBeNull();
  type("두유");
  await click("두유 라떼");
  expect(mocks.add).toHaveBeenCalledWith(SB, kind, "두유 라떼");
});

test.each(LISTS)("%s 목록: 이미 있는 음식은 다시 저장하지 않는다", async (_kind, title) => {
  await open();
  const { type, click, list } = inCard(title);
  type("피자");
  await click("추가");
  expect(mocks.add).not.toHaveBeenCalled();
  expect(list().getAllByRole("listitem")).toHaveLength(1);
});

test.each(LISTS)("%s 목록: 삭제한다", async (kind, title) => {
  await open();
  const { card, click } = inCard(title);
  await click("피자 삭제");
  expect(mocks.remove).toHaveBeenCalledWith(SB, kind, "피자");
  expect(card.getByText("예외 음식이 없습니다.")).toBeInTheDocument();
});

test.each(LISTS)("%s 목록: 저장하지 못하면 알리고 목록과 입력을 그대로 둔다", async (_kind, title) => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.add.mockRejectedValue(new Error("x"));
  await open();
  const { card, type, click, list } = inCard(title);
  type("떡");
  await click("추가");
  expect(card.getByRole("alert")).toHaveTextContent("저장하지 못했습니다");
  expect(list().queryByText("떡")).toBeNull();
  expect(card.getByLabelText("음식 이름")).toHaveValue("떡");
});

test.each(LISTS)("%s 목록: 목록을 불러오지 못하면 입력 칸을 내지 않는다", async (_kind, title) => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.load.mockRejectedValue(new Error("x"));
  await open();
  const { card } = inCard(title);
  expect(card.getByRole("alert")).toHaveTextContent("예외 음식 목록을 불러오지 못했습니다");
  expect(card.queryByLabelText("음식 이름")).toBeNull();
});

test.each(LISTS)("%s 목록: 추천 이름을 불러오지 못해도 추가할 수 있다", async (kind, title) => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.names.mockRejectedValue(new Error("x"));
  await open();
  const { type, click } = inCard(title);
  type("떡");
  await click("추가");
  expect(mocks.add).toHaveBeenCalledWith(SB, kind, "떡");
});

test("두 카드는 순서대로 있고, 한쪽에 추가해도 다른 쪽은 바뀌지 않는다", async () => {
  mocks.load.mockImplementation(async (_sb, kind) => (kind === "high" ? ["피자"] : ["오이"]));
  await open();
  expect(screen.getAllByRole("region").map((r) => r.querySelector("h2")?.textContent)).toEqual(LISTS.map(([, title]) => title));
  const high = inCard(LISTS[0][1]), low = inCard(LISTS[1][1]);
  low.type("떡");
  await low.click("추가");
  expect(low.list().getAllByRole("listitem").map((l) => l.textContent)).toEqual(["떡✕", "오이✕"]);
  expect(high.list().getAllByRole("listitem").map((l) => l.textContent)).toEqual(["피자✕"]);
});

test("로그아웃 버튼은 화면 맨 아래에 있고, 이 기기에서만 로그아웃한다", async () => {
  await open();
  expect(screen.getAllByRole("button").at(-1)).toHaveAccessibleName("로그아웃");
  await click("로그아웃");
  expect(mocks.signOut).toHaveBeenCalledTimes(1);
  expect(mocks.signOut).toHaveBeenCalledWith({ scope: "local" });
  expect(mocks.goToLogin).toHaveBeenCalledTimes(1);
});

test("로그아웃 중에는 버튼을 잠근다", async () => {
  mocks.signOut.mockReturnValue(new Promise(() => {}));
  await open();
  await click("로그아웃");
  expect(screen.getByRole("button", { name: "로그아웃 중…" })).toBeDisabled();
  expect(mocks.goToLogin).not.toHaveBeenCalled();
});

test("서버에 알리지 못해도 이 기기의 세션은 지워졌으므로 로그인 화면으로 간다", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.signOut.mockResolvedValue({ error: new Error("Failed to fetch") });
  await open();
  await click("로그아웃");
  expect(mocks.goToLogin).toHaveBeenCalledTimes(1);
});

test("로그아웃하지 못하면 알리고 다시 누를 수 있다", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.signOut.mockRejectedValue(new Error("x"));
  await open();
  await click("로그아웃");
  expect(screen.getByRole("alert")).toHaveTextContent("로그아웃하지 못했습니다. 다시 시도하세요.");
  expect(screen.getByRole("button", { name: "로그아웃" })).toBeEnabled();
  expect(mocks.goToLogin).not.toHaveBeenCalled();
});
