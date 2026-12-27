import { beforeEach, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ loadWindow: vi.fn() }));
vi.mock("../lib/data/load", () => ({ loadWindow: mocks.loadWindow }));
import { invalidateWindow, sharedWindow } from "../lib/data/window-cache";

const sb = {} as never;
const T = Date.parse("2026-12-13T10:00:00Z"), MIN = 60_000;
beforeEach(() => { invalidateWindow(); mocks.loadWindow.mockReset().mockImplementation(async (_sb, now) => ({ now })); });

test("5분 안에는 같은 데이터를 함께 쓰고, 읽은 시각을 알려준다", async () => {
  const [a, b] = await Promise.all([sharedWindow(sb, T), sharedWindow(sb, T + MIN)]);
  expect(mocks.loadWindow).toHaveBeenCalledTimes(1);
  expect(b).toBe(a);
  expect(a.at).toBe(T);
  expect((await sharedWindow(sb, T + 5 * MIN + 1)).at).toBe(T + 5 * MIN + 1);
});

test("날짜가 바뀌면 5분이 안 지나도 다시 읽는다", async () => {
  const late = Date.parse("2026-12-13T23:59:00Z");
  await sharedWindow(sb, late);
  await sharedWindow(sb, late + 2 * MIN);
  expect(mocks.loadWindow).toHaveBeenCalledTimes(2);
});

test("무효로 하거나 실패하면 다시 읽는다", async () => {
  await sharedWindow(sb, T);
  invalidateWindow();
  mocks.loadWindow.mockRejectedValueOnce(new Error("boom"));
  await expect(sharedWindow(sb, T)).rejects.toThrow("boom");
  await sharedWindow(sb, T);
  expect(mocks.loadWindow).toHaveBeenCalledTimes(3);
});

test("먼저 시작한 요청이 늦게 실패해도 새로 읽은 데이터를 버리지 않는다", async () => {
  let fail!: (e: Error) => void;
  mocks.loadWindow.mockReturnValueOnce(new Promise((_, r) => { fail = r; }));
  const old = sharedWindow(sb, T);
  invalidateWindow();
  const fresh = await sharedWindow(sb, T);
  fail(new Error("boom"));
  await expect(old).rejects.toThrow("boom");
  expect(await sharedWindow(sb, T)).toBe(fresh);
});
