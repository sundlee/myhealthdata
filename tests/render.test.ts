// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import type { MealIn } from "../lib/core/types";
import type { MealRise } from "../lib/core/insights";
import { redrawCharts, renderDashboard, renderRecords } from "../lib/dashboard/render";

const payload = JSON.parse(readFileSync(join(process.cwd(), "tests/fixtures/payload.golden.json"), "utf8"));
const meal = (id: string, t: string, bookmarked: boolean): MealIn => ({
  id, eatenAt: Date.parse(t + ":00Z"), kind: "meal", timePrecise: true, unknown: false, note: null, bookmarked,
  items: [{ name: id, amount: null }],
});

test("일별 혈당 추이: 북마크한 식사의 세로선은 다른 색이고 툴팁에 북마크를 적는다", () => {
  document.documentElement.style.setProperty("--s2", "orange");
  document.documentElement.style.setProperty("--bm", "magenta");
  const root = document.createElement("div");
  document.body.append(root);
  renderDashboard(root, payload, {
    meals: [meal("보통", "2026-11-01T08:00", false), meal("특식", "2026-11-01T18:00", true)], weightByDate: {}, notes: {}, today: "2026-11-01", bloodPressures: [],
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

test("일별 혈당 추이: 식사 툴팁 맨 아래에 메모를 적고, 메모가 없으면 적지 않는다", () => {
  const root = document.createElement("div");
  document.body.append(root);
  renderDashboard(root, payload, {
    meals: [
      { ...meal("두유", "2026-11-01T08:00", false), note: "첫 줄\n<b>둘째</b>" },
      meal("오이", "2026-11-01T12:00", false),
      { ...meal("감자", "2026-11-01T18:00", false), note: "  " },
    ], weightByDate: {}, notes: {}, today: "2026-11-01", bloodPressures: [],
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

test("일별 혈당 추이: 식사 툴팁에 혈당 상승폭을 적는다", () => {
  const root = mount();
  const rises: MealRise[] = [{ mealId: "두유", status: "ok", rise: 42 }];
  renderDashboard(root, payload, {
    meals: [meal("두유", "2026-11-01T08:00", false), meal("오이", "2026-11-01T18:00", false)], rises, weightByDate: {}, notes: {}, today: "2026-11-01", bloodPressures: [],
  });
  const [a, b] = root.querySelectorAll('#trace line[stroke="transparent"]');
  const tip = root.querySelector("#trace .tip")!;
  a.dispatchEvent(new Event("pointerenter"));
  expect(tip.textContent).toContain("식후 2시간 +42 mg/dL");
  b.dispatchEvent(new Event("pointerenter"));
  expect(tip.textContent).not.toContain("식후 2시간");
});

const dayMeals: MealIn[] = [
  { ...meal("점심", "2026-11-03T12:00", false), items: [{ name: "두유", amount: "1개" }, { name: "오이", amount: null }], note: "<b>메모</b>" },
  { ...meal("약", "2026-11-03T09:00", false), kind: "supplement", items: [{ name: "유산균", amount: null }] },
  meal("전날", "2026-11-02T23:59", false), meal("다음날", "2026-11-04T00:00", false),
];
const openDays = (today = "2026-11-04") => {
  localStorage.removeItem("view");
  const root = mount();
  renderDashboard(root, payload, {
    meals: dayMeals, rises: [{ mealId: "점심", status: "ok", rise: 42 }], weightByDate: {}, notes: {}, today, bloodPressures: [],
  });
  const select = () => root.querySelector<HTMLSelectElement>("#daySel")!;
  const choose = (v: string) => { select().value = v; select().dispatchEvent(new Event("change")); };
  const button = (name: string) => root.querySelector<HTMLButtonElement>(`#dayBar button[aria-label="${name}"]`)!;
  const markers = () => root.querySelectorAll('#trace line[stroke="transparent"]').length;
  return { root, select, choose, button, markers };
};

test("하루 보기: 처음에는 오늘이고, 측정값이 있는 날짜를 최근 순서로 고를 수 있다", () => {
  const { root, select, button } = openDays();
  expect(root.querySelector("#traceTitle")!.textContent).toBe("일별 혈당 추이");
  expect(select().value).toBe("2026-11-04");
  const values = [...select().options].map(o => o.value);
  expect(values).toEqual([...new Set<string>(payload.trace.map((r: [string]) => r[0].slice(0, 10)))].sort().reverse());
  expect([...select().options].find(o => o.value === "2026-11-03")!.textContent).toBe("11/3 (화)");
  expect(button("전날").disabled).toBe(false);
  expect(button("다음날").disabled).toBe(true);
  expect(root.querySelector("#daySum")!.textContent).toContain("평균");
});

test("하루 보기: 0시부터 24시까지 그리고 그날의 식사만 표시한다", () => {
  const { root, choose, markers } = openDays();
  choose("2026-11-03");
  const labels = [...root.querySelectorAll("#trace svg text")].map(t => t.textContent);
  expect(labels).toEqual(expect.arrayContaining(["00:00", "12:00", "24:00"]));
  expect(markers()).toBe(1);
  const rows = [...root.querySelectorAll("#dayMeals li")].map(li => li.textContent);
  expect(rows).toHaveLength(2);
  expect(rows[0]).toContain("09:00");
  expect(rows[0]).toContain("유산균");
  expect(rows[1]).toContain("두유 1개, 오이");
  expect(rows[1]).toContain("식후 2시간 +42 mg/dL");
  expect(rows[1]).toContain("<b>메모</b>");
});

test("하루 보기: 그날의 혈당 요약을 보여준다", () => {
  const { root, choose } = openDays();
  const row = payload.views[0].daily.at(-1);
  choose(row.date);
  expect(root.querySelector("#daySum")!.textContent).toBe(`평균 ${row.mean} mg/dL · 목표 범위 ${row.tir}% · 최저 ${row.min} · 최고 ${row.max}`);
  choose("2026-11-03");
  expect(root.querySelector("#daySum")!.textContent).toBe("센서 교체 직후의 측정값만 있어 통계가 없습니다.");
});

test("하루 보기: 전날과 다음날로 옮기고 양 끝에서 멈춘다", () => {
  const { select, choose, button } = openDays();
  const days = [...select().options].map(o => o.value);
  choose(days[1]);
  button("다음날").click();
  expect(select().value).toBe(days[0]);
  expect(button("다음날").disabled).toBe(true);
  button("전날").click();
  expect(select().value).toBe(days[1]);
  choose(days.at(-1)!);
  expect(button("전날").disabled).toBe(true);
});

test("하루 보기: 일별 요약의 날짜를 누르면 열리고, 다시 그려도 유지하며, 보기 구간을 바꾸면 그 구간의 첫날로 옮긴다", () => {
  const { root, select, markers } = openDays();
  root.querySelector<HTMLButtonElement>('#dailyTbl button[data-day="2026-11-02"]')!.click();
  expect(select().value).toBe("2026-11-02");
  redrawCharts();
  expect(markers()).toBe(1);
  root.querySelector<HTMLButtonElement>(`#viewSel button[data-key="${payload.views[2].key}"]`)!.click();
  expect(select().value).toBe("2026-11-03");
  localStorage.removeItem("view");
});

test("보기 구간: 한 줄을 넘겨 가려진 선택 버튼을 보이는 곳으로 옮긴다", () => {
  const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    // 폭 300px 칸 안에서 선택한 버튼이 500~600px에 있다.
    return (this.id === "viewSel" ? { left: 0, width: 300 } : this.getAttribute("aria-checked") === "true" ? { left: 500, width: 100 } : { left: 0, width: 0 }) as DOMRect;
  });
  try {
    const { root } = openDays();
    expect(root.querySelector("#viewSel")!.scrollLeft).toBe(400);
  } finally { rect.mockRestore(); }
});

test("일별 혈당 추이: 고른 날짜의 달리기 구간을 띠와 시각으로 표시하고 툴팁에도 적는다", () => {
  document.documentElement.style.setProperty("--run", "navy");
  localStorage.removeItem("view");
  const root = mount();
  const day = "2026-11-03", at = payload.trace.map((r: [string]) => r[0]).filter((t: string) => t.startsWith(day));
  const from = at[0], to = at[Math.floor(at.length / 2)];
  renderDashboard(root, payload, {
    meals: [], weightByDate: {}, notes: {}, today: "2026-11-04", bloodPressures: [], runs: [{ from, to }, { from: "2026-11-02T23:30", to: "2026-11-03T00:20" }],
  });
  const choose = (v: string) => { const s = root.querySelector<HTMLSelectElement>("#daySel")!; s.value = v; s.dispatchEvent(new Event("change")); };
  const bands = () => root.querySelectorAll('#trace rect[fill="navy"]');
  const labels = () => [...root.querySelectorAll("#trace svg text")].map(t => t.textContent).filter(t => t!.startsWith("달리기"));
  choose("2026-11-01");
  expect(bands()).toHaveLength(0);
  // 자정을 넘긴 달리기는 두 날짜에 모두 나오고, 그래프 밖으로 나가지 않는다.
  choose("2026-11-02");
  expect(labels()).toEqual(["달리기 23:30–00:20"]);
  const hit = root.querySelector('#trace rect[fill="transparent"]')!;
  const right = (e: Element) => Number(e.getAttribute("x")) + Number(e.getAttribute("width"));
  expect(right(bands()[0])).toBeCloseTo(right(hit));
  choose(day);
  expect(bands()).toHaveLength(2);
  expect(labels()).toContain(`달리기 ${from.slice(11)}–${to.slice(11)}`);

  const svg = root.querySelector("#trace svg")!;
  const [, , W, H] = svg.getAttribute("viewBox")!.split(" ").map(Number);
  svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: W, height: H }) as DOMRect;
  const box = svg.querySelector('rect[fill="transparent"]')!;
  const tipAt = (t: string) => {
    const share = (Date.parse(t + ":00Z") - Date.parse(day + "T00:00:00Z")) / 86400000;
    box.dispatchEvent(new MouseEvent("pointermove", { clientX: Number(box.getAttribute("x")) + Number(box.getAttribute("width")) * share }));
    return root.querySelector("#trace .tip")!.textContent;
  };
  expect(tipAt(to)).toContain(`달리기 ${from.slice(11)}–${to.slice(11)}`);
  expect(tipAt(at.at(-1)!)).not.toContain("달리기");
  expect(root.querySelector("#trace")!.previousElementSibling!.textContent).toContain("달리기");
});

test("하루 보기: 오늘 버튼은 날짜 칸 오른쪽에 있고, 누르면 오늘로 옮긴다", () => {
  const { root, select, choose } = openDays();
  const today = () => [...root.querySelectorAll<HTMLButtonElement>("#dayBar button")].at(-1)!;
  expect(today().textContent).toBe("오늘");
  expect(select().compareDocumentPosition(today()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(today().disabled).toBe(true);
  choose("2026-11-02");
  expect(today().disabled).toBe(false);
  today().click();
  expect(select().value).toBe("2026-11-04");
  expect(document.activeElement).toBe(select());
});

test("하루 보기: 오늘 혈당이 아직 없어도 오늘을 보여주고, 그래프에 손을 대도 오류가 없다", () => {
  const { root, select, button } = openDays("2026-11-06");
  expect(select().value).toBe("2026-11-06");
  expect(root.querySelector("#daySum")!.textContent).toBe("이 날의 혈당 데이터가 아직 없습니다.");
  const errors = vi.fn();
  addEventListener("error", errors);
  root.querySelector('#trace rect[fill="transparent"]')!.dispatchEvent(new MouseEvent("pointermove", { clientX: 100 }));
  removeEventListener("error", errors);
  expect(errors).not.toHaveBeenCalled();
  expect(root.querySelector<HTMLElement>("#trace .tip")!.style.display).not.toBe("block");
  button("전날").click();
  expect(select().value).toBe("2026-11-04");
});

test("하루 보기: 지난 센서 구간에서도 오늘 버튼은 오늘의 혈당을 보여준다", () => {
  const { root, select } = openDays();
  root.querySelector<HTMLButtonElement>(`#viewSel button[data-key="${payload.views[1].key}"]`)!.click();
  expect(select().value).toBe("2026-11-01");
  [...root.querySelectorAll<HTMLButtonElement>("#dayBar button")].at(-1)!.click();
  expect(select().value).toBe("2026-11-04");
  expect(root.querySelector("#daySum")!.textContent).toContain("평균");
  expect(root.querySelector("#trace path[stroke-width='2']")!.getAttribute("d")).not.toBe("");
  localStorage.removeItem("view");
});
