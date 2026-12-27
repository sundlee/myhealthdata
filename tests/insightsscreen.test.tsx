// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Loaded } from "../lib/data/load";

const mocks = vi.hoisted(() => ({ sharedWindow: vi.fn() }));
vi.mock("../lib/supabase/client", () => ({ createBrowserSupabase: () => ({}) }));
vi.mock("../lib/supabase/auth-guard", () => ({ withAuth: (_sb: unknown, fn: () => unknown) => fn(), isSignedOutError: () => false }));
vi.mock("../lib/data/window-cache", () => ({ sharedWindow: mocks.sharedWindow }));
import InsightsScreen from "../components/insights/InsightsScreen";

const T0 = Date.parse("2026-12-01T00:00:00Z"), M = 60_000;
const EMPTY: Loaded = { readings: [], health: null, meals: [], weights: [], bloodPressures: [], notes: {}, dayTags: {} };
beforeEach(() => mocks.sharedWindow.mockReset());
afterEach(cleanup);
const show = (l: Partial<Loaded>) => { mocks.sharedWindow.mockResolvedValue({ at: T0, loaded: { ...EMPTY, ...l } }); render(<InsightsScreen />); };
const card = (title: string) => within(screen.getByRole("heading", { name: title }).closest<HTMLElement>(".card")!);

test("식사 태그와 날짜 태그를 비교해 보여준다", async () => {
  // 이틀치. 첫날은 100, 둘째 날은 140이고 둘째 날 정오부터 170이다.
  const readings = Array.from({ length: 576 }, (_, i) => ({ t: T0 + i * 5 * M, g: i < 288 ? 100 : i < 432 ? 140 : 170, tid: "A", tx: 10 * 86_400 + i * 300 }));
  show({
    readings, dayTags: { "2026-12-02": ["여행"] },
    meals: [{ id: "a", eatenAt: T0 + 35.5 * 60 * M, kind: "meal", timePrecise: true, unknown: false, note: null, bookmarked: false, tags: ["외식"], items: [{ name: "피자", amount: null }] }],
  });
  const mealCard = within((await screen.findByRole("heading", { name: "식사 태그별 상승폭" })).closest<HTMLElement>(".card")!);
  expect(mealCard.getByText("#외식").closest("li")).toHaveTextContent("+30");
  expect(mealCard.getByText(/모든 식사의 평균은 \+30 mg\/dL/)).toBeInTheDocument();
  expect(card("날짜 태그별 평균 혈당").getByText("#여행").closest("li")).toHaveTextContent("155 mg/dL");
  expect(card("날짜 태그별 평균 혈당").getByText("#여행").closest("li")).toHaveTextContent("다른 날보다 +55");
});

test("혈당 데이터나 태그가 없으면 안내를 보여준다", async () => {
  show({});
  expect(await screen.findByText(/비교할 식사 태그가 없습니다/)).toBeInTheDocument();
  expect(screen.getByText(/비교할 날짜 태그가 없습니다/)).toBeInTheDocument();
});
