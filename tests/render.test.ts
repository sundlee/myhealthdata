// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import type { MealIn } from "../lib/core/types";
import type { MealRise } from "../lib/core/insights";
import { redrawCharts, renderDashboard, renderRecords } from "../lib/dashboard/render";

const payload = JSON.parse(readFileSync(join(process.cwd(), "tests/fixtures/payload.golden.json"), "utf8"));
const meal = (id: string, t: string, bookmarked: boolean): MealIn => ({
  id, eatenAt: Date.parse(t + ":00Z"), kind: "meal", timePrecise: true, unknown: false, note: null, bookmarked,
  items: [{ name: id, amount: null }],
});

test("혈당 기록: 북마크한 식사의 세로선은 다른 색이고 툴팁에 북마크를 적는다", () => {
  document.documentElement.style.setProperty("--s2", "orange");
  document.documentElement.style.setProperty("--bm", "magenta");
  const root = document.createElement("div");
  document.body.append(root);
  renderDashboard(root, payload, {
    meals: [meal("보통", "2026-11-02T08:00", false), meal("특식", "2026-11-03T08:00", true)], weightByDate: {}, notes: {}, today: "2026-11-04", bloodPressures: [],
  });
  const trace = root.querySelector("#trace")!;
  expect(trace.querySelectorAll('line[stroke="orange"]')).toHaveLength(1);
  expect(trace.querySelectorAll('line[stroke="magenta"]')).toHaveLength(1);

  const [normal, marked] = trace.querySelectorAll('line[stroke="transparent"]');
  const tip = trace.querySelector(".tip")!;
  normal.dispatchEvent(new Event("pointerenter"));
  expect(tip.textContent).toContain("식사: 보통");
  expect(tip.textContent).not.toContain("북마크");
  marked.dispatchEvent(new Event("pointerenter"));
  expect(tip.textContent).toContain("북마크한 식사: 특식");
  expect(trace.previousElementSibling!.textContent).toContain("북마크한 식사");
});

test("혈당 기록: 식사 툴팁 맨 아래에 메모를 적고, 메모가 없으면 적지 않는다", () => {
  const root = document.createElement("div");
  document.body.append(root);
  renderDashboard(root, payload, {
    meals: [
      { ...meal("두유", "2026-11-02T08:00", false), note: "첫 줄\n<b>둘째</b>" },
      meal("오이", "2026-11-03T08:00", false),
      { ...meal("감자", "2026-11-03T12:00", false), note: "  " },
    ], weightByDate: {}, notes: {}, today: "2026-11-04", bloodPressures: [],
  });
  const hits = root.querySelectorAll('#trace line[stroke="transparent"]');
  const tip = root.querySelector("#trace .tip")!;
  hits[0].dispatchEvent(new Event("pointerenter"));
  expect(tip.lastElementChild!.textContent).toBe("메모: 첫 줄\n<b>둘째</b>");
  for (const i of [1, 2]) {
    hits[i].dispatchEvent(new Event("pointerenter"));
    expect(tip.textContent).toContain("식사:");
    expect(tip.textContent).not.toContain("메모");
  }
});

test("BMI: 체중을 잰 날만 점을 찍고, 툴팁에 이어 쓴 체중의 날짜를 적는다", () => {
  document.documentElement.style.setProperty("--bmi", "green");
  const root = document.createElement("div");
  document.body.append(root);
  renderDashboard(root, payload, { meals: [], weightByDate: { "2026-11-01": 90.25, "2026-11-03": 86.64 }, notes: {}, today: "2026-11-04", bloodPressures: [] });
  // "아침 혈당…" 섹션 바로 다음에 BMI 섹션이 따로 있다.
  const titles = [...root.querySelectorAll("h2")].map(h => h.textContent);
  expect(titles[titles.indexOf("아침 혈당, 일 평균, 수면 시간") + 1]).toBe("BMI");
  expect(root.querySelector("#bmi")!.closest(".card")).not.toBe(root.querySelector("#morning")!.closest(".card"));
  const bmi = root.querySelector("#bmi")!;
  expect(bmi.querySelectorAll('circle[fill="green"][cx]')).toHaveLength(2);
  const tipAt = (id: string, share: number) => {
    const svg = root.querySelector(`#${id} svg`)!;
    const [, , W, H] = svg.getAttribute("viewBox")!.split(" ").map(Number);
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: W, height: H }) as DOMRect;
    const hit = svg.querySelector('rect[fill="transparent"]')!;
    const x = Number(hit.getAttribute("x")) + Number(hit.getAttribute("width")) * share;
    hit.dispatchEvent(new MouseEvent("pointermove", { clientX: x }));
    return root.querySelector(`#${id} .tip`)!.textContent!;
  };
  // 4일(11/1~11/4) 구간: 날짜마다 폭의 1/4을 차지한다.
  expect(tipAt("bmi", 0.125)).toBe("2026-11-01BMI 25.0체중 90.3kg");
  expect(tipAt("bmi", 0.375)).toBe("2026-11-02BMI 25.0체중 90.3kg (2026-11-01 입력)");
  expect(tipAt("bmi", 0.875)).toBe("2026-11-04BMI 24.0체중 86.6kg (2026-11-03 입력)");
  expect(tipAt("morning", 0.125)).not.toContain("BMI");
});

test("BMI: 체중 기록이 없으면 안내를 보이고 그래프를 그리지 않는다", () => {
  const root = document.createElement("div");
  document.body.append(root);
  renderDashboard(root, payload, { meals: [], weightByDate: {}, notes: {}, today: "2026-11-04", bloodPressures: [] });
  expect(root.querySelector("#bmi svg")).toBeNull();
  expect(root.querySelector("#bmiDesc")!.textContent).toContain("체중 기록이 없습니다");
  expect(root.querySelector("#morning .tip")).not.toBeNull();
});

const bp = (date: string, time: string | null, systolic: number, diastolic: number, pulse: number | null, note: string | null = null) =>
  ({ date, time, systolic, diastolic, pulse, note });

test("혈압: BMI 섹션 바로 아래에 구간 안의 측정값을 모두 그리고, 평균과 툴팁을 보여준다", () => {
  document.documentElement.style.setProperty("--s1", "blue");
  document.documentElement.style.setProperty("--s2", "orange");
  const root = document.createElement("div");
  document.body.append(root);
  renderDashboard(root, payload, { meals: [], weightByDate: {}, notes: {}, today: "2026-11-04", bloodPressures: [
    bp("2026-10-01", "07:00", 200, 150, 150),
    bp("2026-11-02", "06:00", 120, 80, 60, "<b>아침</b>"),
    bp("2026-11-02", "18:00", 131, 85, null),
    bp("2026-11-04", null, 124, 78, 71),
  ] });
  const titles = [...root.querySelectorAll("h2")].map(h => h.textContent);
  expect(titles[titles.indexOf("BMI") + 1]).toBe("혈압");
  const chart = root.querySelector("#bp")!;
  expect(chart.querySelectorAll('circle[fill="blue"][cx]')).toHaveLength(3);
  expect(chart.querySelectorAll('circle[fill="orange"][cx]')).toHaveLength(3);
  expect([...root.querySelectorAll("#bpTiles .v")].map(e => e.textContent)).toEqual(["125/81mmHg", "66bpm", "3회"]);

  const svg = chart.querySelector("svg")!;
  const [, , W, H] = svg.getAttribute("viewBox")!.split(" ").map(Number);
  svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: W, height: H }) as DOMRect;
  const hit = svg.querySelector('rect[fill="transparent"]')!;
  const tipAt = (share: number) => {
    const x = Number(hit.getAttribute("x")) + Number(hit.getAttribute("width")) * share;
    hit.dispatchEvent(new MouseEvent("pointermove", { clientX: x }));
    return chart.querySelector(".tip")!.textContent;
  };
  // 4일(11/1~11/4) 구간: 날짜마다 폭의 1/4이고, 그 안에서 시각 순서대로 놓인다.
  expect(tipAt(0.25 + 0.25 * 0.25)).toBe("2026-11-02 06:00수축기 120 mmHg이완기 80 mmHg맥박 60 bpm메모: <b>아침</b>");
  expect(tipAt(0.25 + 0.25 * 0.75)).toBe("2026-11-02 18:00수축기 131 mmHg이완기 85 mmHg");
  expect(tipAt(0.75 + 0.25 * 0.5)).toBe("2026-11-04수축기 124 mmHg이완기 78 mmHg맥박 71 bpm");
});

test("혈압: 맥박 기록이 없으면 평균 맥박을 비운다", () => {
  const root = document.createElement("div");
  document.body.append(root);
  renderDashboard(root, payload, { meals: [], weightByDate: {}, notes: {}, today: "2026-11-04", bloodPressures: [bp("2026-11-02", "06:00", 120, 80, null)] });
  expect([...root.querySelectorAll("#bpTiles .v")].map(e => e.textContent)).toEqual(["120/80mmHg", "–", "1회"]);
});

test("혈압: 구간 안에 기록이 없으면 안내를 보이고 그래프를 그리지 않는다", () => {
  const root = document.createElement("div");
  document.body.append(root);
  renderDashboard(root, payload, { meals: [], weightByDate: {}, notes: {}, today: "2026-11-04", bloodPressures: [bp("2026-10-01", "07:00", 120, 80, null)] });
  expect(root.querySelector("#bp svg")).toBeNull();
  expect(root.querySelector<HTMLElement>("#bpCard")!.hidden).toBe(true);
  expect(root.querySelector("#bpDesc")!.textContent).toContain("혈압 기록이 없습니다");
});

/** 마지막 혈당 측정일(11/4) 뒤의 기록 */
const later = { meals: [], weightByDate: { "2026-11-10": 90 }, notes: {}, today: "2026-11-12", bloodPressures: [bp("2026-11-10", "07:00", 120, 80, null)] };
const mount = () => { const el = document.createElement("div"); document.body.append(el); return el; };
const hidden = (el: HTMLElement, id: string) => el.querySelector<HTMLElement>("#" + id)!.hidden;

test("최근 90일 보기: 마지막 혈당 측정일 뒤의 혈압과 BMI도 오늘까지 보여준다", () => {
  localStorage.removeItem("view");
  const root = mount();
  renderDashboard(root, payload, later);
  expect(hidden(root, "bpCard")).toBe(false);
  expect(root.querySelector("#bpTiles .v")!.textContent).toBe("120/80mmHg");
  expect(hidden(root, "bmiCard")).toBe(false);
});

test("최근 90일 보기: 마지막 혈당 측정일 뒤의 걸음 수도 보여준다", () => {
  localStorage.removeItem("view");
  const root = mount();
  const p = structuredClone(payload);
  p.healthFrom = "2026-11-02";
  p.health.steps = [["2026-11-03", 1000], ["2026-11-10", 3000]];
  renderDashboard(root, p, later);
  expect(root.querySelector("#stepsAvg")!.textContent).toBe("평균 2,000 걸음 · 2일 기록");
});

test("센서별 보기: 센서 기간 밖의 혈압은 보여주지 않는다", () => {
  const root = mount();
  localStorage.setItem("view", payload.views[1].key);
  try { renderDashboard(root, payload, later); } finally { localStorage.removeItem("view"); }
  expect(hidden(root, "bpCard")).toBe(true);
});

test("혈당 데이터가 없어도 최근 90일의 혈압과 BMI를 그리고, 다시 그려도 유지한다", () => {
  const root = mount();
  renderRecords(root, { ...later, bloodPressures: [bp("2026-07-01", "07:00", 180, 100, null), ...later.bloodPressures] });
  redrawCharts();
  expect(root.querySelector("#bpTiles .v")!.textContent).toBe("120/80mmHg");
  expect(root.querySelector("#bp svg")).not.toBeNull();
  expect(root.querySelector("#bmi svg")).not.toBeNull();
  expect(root.querySelector("#trace")).toBeNull();
});

test("혈당 기록: 식사 툴팁에 혈당 상승폭을 적는다", () => {
  const root = mount();
  const rises: MealRise[] = [{ mealId: "두유", status: "ok", rise: 42 }];
  renderDashboard(root, payload, {
    meals: [meal("두유", "2026-11-02T08:00", false), meal("오이", "2026-11-03T08:00", false)], rises, weightByDate: {}, notes: {}, today: "2026-11-04", bloodPressures: [],
  });
  const [a, b] = root.querySelectorAll('#trace line[stroke="transparent"]');
  const tip = root.querySelector("#trace .tip")!;
  a.dispatchEvent(new Event("pointerenter"));
  expect(tip.textContent).toContain("식후 2시간 +42 mg/dL");
  b.dispatchEvent(new Event("pointerenter"));
  expect(tip.textContent).not.toContain("식후 2시간");
});
