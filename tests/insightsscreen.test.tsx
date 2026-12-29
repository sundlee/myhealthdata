// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Loaded } from "../lib/data/load";

const mocks = vi.hoisted(() => ({ sharedWindow: vi.fn(), excluded: vi.fn() }));
vi.mock("../lib/supabase/client", () => ({ createBrowserSupabase: () => ({}) }));
vi.mock("../lib/supabase/auth-guard", () => ({ withAuth: (_sb: unknown, fn: () => unknown) => fn(), isSignedOutError: () => false }));
vi.mock("../lib/data/window-cache", () => ({ sharedWindow: mocks.sharedWindow }));
vi.mock("../lib/data/excluded-foods", () => ({ loadExcludedFoods: mocks.excluded }));
import InsightsScreen from "../components/insights/InsightsScreen";

const T0 = Date.parse("2026-12-01T00:00:00Z"), M = 60_000;
const EMPTY: Loaded = { readings: [], health: null, meals: [], weights: [], bloodPressures: [], notes: {}, dayTags: {} };
beforeEach(() => { mocks.sharedWindow.mockReset(); mocks.excluded.mockReset().mockResolvedValue([]); });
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

// 식전 100, 식후 170. 피자와 콜라를 함께 먹었다.
const highMeal = (): Partial<Loaded> => ({
  readings: Array.from({ length: 576 }, (_, i) => ({ t: T0 + i * 5 * M, g: i < 432 ? 100 : 170, tid: "A", tx: 10 * 86_400 + i * 300 })),
  meals: [{ id: "a", eatenAt: T0 + 35.5 * 60 * M, kind: "meal", timePrecise: true, unknown: false, note: null, bookmarked: false, tags: [],
    items: [{ name: "피자", amount: null }, { name: "콜라", amount: null }] }],
});

test("예외 음식은 많이 올린 음식 목록에서 빼고, 뺀 수를 알린다", async () => {
  mocks.excluded.mockImplementation(async (_sb, kind) => (kind === "high" ? ["피자", "먹은 적 없는 음식"] : ["콜라"]));
  show(highMeal());
  await screen.findByRole("heading", { name: "혈당을 많이 올린 음식" });
  const high = card("혈당을 많이 올린 음식");
  expect(high.queryByTitle("피자")).toBeNull();
  expect(high.getByTitle("콜라")).toBeInTheDocument();
  expect(high.getByText(/예외 음식 1개를 뺐습니다/)).toBeInTheDocument();
  expect(high.getByRole("link", { name: "설정" })).toHaveAttribute("href", "/settings");
});

test("모두 예외 음식이어도 계산할 식사가 없다고 하지 않는다", async () => {
  mocks.excluded.mockResolvedValue(["피자", "콜라"]);
  show(highMeal());
  await screen.findByRole("heading", { name: "혈당을 많이 올린 음식" });
  expect(card("혈당을 많이 올린 음식").getByText("없음")).toBeInTheDocument();
  expect(screen.queryByText("아직 계산할 수 있는 식사가 없습니다.")).toBeNull();
});

test("예외 음식을 불러오지 못하면 알리고 순위는 모두 보여준다", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.excluded.mockRejectedValue(new Error("x"));
  show(highMeal());
  await screen.findByRole("heading", { name: "혈당을 많이 올린 음식" });
  expect(card("혈당을 많이 올린 음식").getByRole("alert")).toHaveTextContent("예외 음식 목록을 불러오지 못했습니다");
  expect(card("혈당을 많이 올린 음식").getByTitle("피자")).toBeInTheDocument();
});

// 식후에도 혈당이 그대로다.
const lowMeal = (): Partial<Loaded> => ({
  ...highMeal(), readings: highMeal().readings!.map((r) => ({ ...r, g: 100 })),
});
const LOW = "혈당을 거의 올리지 않은 음식";

test("거의 올리지 않은 음식 목록에서도 그 목록의 예외 음식만 뺀다", async () => {
  mocks.excluded.mockImplementation(async (_sb, kind) => (kind === "low" ? ["피자"] : ["콜라"]));
  show(lowMeal());
  await screen.findByRole("heading", { name: LOW });
  expect(card(LOW).queryByTitle("피자")).toBeNull();
  expect(card(LOW).getByTitle("콜라")).toBeInTheDocument();
  expect(card(LOW).getByText(/예외 음식 1개를 뺐습니다/)).toBeInTheDocument();
});

test("한쪽 예외 목록만 불러오지 못하면 그 카드에만 알린다", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.excluded.mockImplementation(async (_sb, kind) => { if (kind === "low") throw new Error("x"); return []; });
  show(lowMeal());
  await screen.findByRole("heading", { name: LOW });
  expect(card(LOW).getByRole("alert")).toHaveTextContent("예외 음식 목록을 불러오지 못했습니다");
  expect(card(LOW).getByTitle("피자")).toBeInTheDocument();
  expect(screen.getAllByRole("alert")).toHaveLength(1);
});
