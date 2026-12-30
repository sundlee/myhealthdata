// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import type { MealIn } from "../lib/core/types";
import type { MealRise } from "../lib/core/insights";
import { redrawCharts, renderDashboard, renderRecords } from "../lib/dashboard/render";

const payload = JSON.parse(readFileSync(join(process.cwd(), "tests/fixtures/payload.golden.json"), "utf8"));
/** 센서 하나가 전체 기간(11/1~11/4)을 덮는 데이터 */
const oneSensor = { ...payload, views: [payload.views[0], { ...payload.views[0], key: "s1", label: "센서 1" }] };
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
  renderDashboard(root, oneSensor, { meals: [], weightByDate: { "2026-11-01": 90.25, "2026-11-03": 86.64 }, notes: {}, today: "2026-11-04", bloodPressures: [] });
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
  renderDashboard(root, oneSensor, { meals: [], weightByDate: {}, notes: {}, today: "2026-11-04", bloodPressures: [] });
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
  renderDashboard(root, oneSensor, { meals: [], weightByDate: {}, notes: {}, today: "2026-11-04", bloodPressures: [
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
  renderDashboard(root, oneSensor, { meals: [], weightByDate: {}, notes: {}, today: "2026-11-04", bloodPressures: [bp("2026-11-02", "06:00", 120, 80, null)] });
  expect([...root.querySelectorAll("#bpTiles .v")].map(e => e.textContent)).toEqual(["120/80mmHg", "–", "1회"]);
});

test("혈압: 구간 안에 기록이 없으면 안내를 보이고 그래프를 그리지 않는다", () => {
  const root = document.createElement("div");
  document.body.append(root);
  renderDashboard(root, oneSensor, { meals: [], weightByDate: {}, notes: {}, today: "2026-11-04", bloodPressures: [bp("2026-10-01", "07:00", 120, 80, null)] });
  expect(root.querySelector("#bp svg")).toBeNull();
  expect(root.querySelector<HTMLElement>("#bpCard")!.hidden).toBe(true);
  expect(root.querySelector("#bpDesc")!.textContent).toContain("혈압 기록이 없습니다");
});

/** 마지막 혈당 측정일(11/4) 뒤의 기록 */
const later = { meals: [], weightByDate: { "2026-11-10": 90 }, notes: {}, today: "2026-11-12", bloodPressures: [bp("2026-11-10", "07:00", 120, 80, null)] };
const mount = () => { const el = document.createElement("div"); document.body.append(el); return el; };
const hidden = (el: HTMLElement, id: string) => el.querySelector<HTMLElement>("#" + id)!.hidden;

test("가장 최근 센서 보기: 마지막 혈당 측정일 뒤의 혈압과 BMI도 오늘까지 보여준다", () => {
  const root = mount();
  renderDashboard(root, payload, later);
  expect(hidden(root, "bpCard")).toBe(false);
  expect(root.querySelector("#bpTiles .v")!.textContent).toBe("120/80mmHg");
  expect(hidden(root, "bmiCard")).toBe(false);
});

test("가장 최근 센서 보기: 마지막 혈당 측정일 뒤의 걸음 수도 보여준다", () => {
  const root = mount();
  const p = structuredClone(payload);
  p.healthFrom = "2026-11-02";
  p.health.steps = [["2026-11-03", 1000], ["2026-11-10", 3000]];
  renderDashboard(root, p, later);
  expect(root.querySelector("#stepsAvg")!.textContent).toBe("평균 2,000 걸음 · 2일 기록");
});

test("센서별 보기: 센서 기간 밖의 혈압은 보여주지 않는다", () => {
  const root = mount();
  renderDashboard(root, payload, later);
  pickView(root, 1);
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
const openDays = (today = "2026-11-04", data = payload) => {
  const root = mount();
  renderDashboard(root, data, {
    meals: dayMeals, rises: [{ mealId: "점심", status: "ok", rise: 42 }], weightByDate: {}, notes: {}, today, bloodPressures: [],
  });
  const select = () => root.querySelector<HTMLSelectElement>("#daySel")!;
  const choose = (v: string) => { select().value = v; select().dispatchEvent(new Event("change")); };
  const button = (name: string) => root.querySelector<HTMLButtonElement>(`#dayBar button[aria-label="${name}"]`)!;
  const markers = () => root.querySelectorAll('#trace line[stroke="transparent"]:not(.reading)').length;
  return { root, select, choose, button, markers };
};

test("하루 보기: 처음에는 오늘이고, 측정값이 있는 날짜를 최근 순서로 고를 수 있다", () => {
  const { root, select, button } = openDays("2026-11-04", oneSensor);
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
  const { select, choose, button } = openDays("2026-11-04", oneSensor);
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
  pickView(root, 1);
  root.querySelector<HTMLButtonElement>('#dailyTbl button[data-day="2026-11-02"]')!.click();
  expect(select().value).toBe("2026-11-02");
  redrawCharts();
  expect(markers()).toBe(1);
  root.querySelector<HTMLButtonElement>(`#viewSel button[data-key="${payload.views[2].key}"]`)!.click();
  expect(select().value).toBe("2026-11-03");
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
  const root = mount();
  const day = "2026-11-03", at = payload.trace.map((r: [string]) => r[0]).filter((t: string) => t.startsWith(day));
  const from = at[0], to = at[Math.floor(at.length / 2)];
  renderDashboard(root, oneSensor, {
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

test("하루 보기: 지난 센서 구간에서 오늘 버튼을 누르면 최근 센서로 바뀌고 오늘의 혈당을 보여준다", () => {
  const { root, select } = openDays();
  root.querySelector<HTMLButtonElement>(`#viewSel button[data-key="${payload.views[1].key}"]`)!.click();
  expect(select().value).toBe("2026-11-01");
  [...root.querySelectorAll<HTMLButtonElement>("#dayBar button")].at(-1)!.click();
  expect(select().value).toBe("2026-11-04");
  expect(root.querySelector("#daySum")!.textContent).toContain("평균");
  expect(root.querySelector("#trace path[stroke-width='2']")!.getAttribute("d")).not.toBe("");
  expect(viewKey(root)).toBe("s2");
});

const viewKey = (root: HTMLElement) => root.querySelector<HTMLElement>('#viewSel [aria-checked="true"]')!.dataset.key;
const pickView = (root: HTMLElement, i: number) => root.querySelector<HTMLButtonElement>(`#viewSel button[data-key="${payload.views[i].key}"]`)!.click();

test("하루 보기: 화살표로 센서의 첫날보다 앞이나 마지막 날보다 뒤로 가면 그 날짜의 센서로 보기 구간이 바뀐다", () => {
  const { root, select, button } = openDays();
  pickView(root, 2);
  expect(select().value).toBe("2026-11-03");
  expect(button("전날").disabled).toBe(false);
  button("전날").click();
  expect(select().value).toBe("2026-11-02");
  expect(viewKey(root)).toBe("s1");
  expect(document.activeElement).toBe(button("전날"));
  // 요약도 바뀐 센서의 것이다.
  expect([...root.querySelectorAll<HTMLElement>("#dailyTbl button[data-day]")].map(b => b.dataset.day)).not.toContain("2026-11-04");
  button("다음날").click();
  expect(select().value).toBe("2026-11-03");
  expect(viewKey(root)).toBe("s2");
  pickView(root, 1);
  expect(button("전날").disabled).toBe(true);
});

test("하루 보기: 두 센서에 걸친 날은 지나온 쪽에 가까운 센서로 옮기고, 혈당이 없는 오늘은 보기 구간을 유지한다", () => {
  const root = mount(), p = structuredClone(payload);
  // 센서 1이 11/3 오전까지, 센서 2가 11/3 오후부터다.
  p.views[1].to = "2026-11-03T11:55"; p.views[2].from = "2026-11-03T12:00";
  renderDashboard(root, p, { meals: [], weightByDate: {}, notes: {}, today: "2026-11-06", bloodPressures: [] });
  const at = () => [root.querySelector<HTMLSelectElement>("#daySel")!.value, viewKey(root)];
  const press = (name: string) => root.querySelector<HTMLButtonElement>(`#dayBar button[aria-label="${name}"]`)!.click();
  press("전날"); press("전날");
  expect(at()).toEqual(["2026-11-03", "s2"]);
  press("전날");
  expect(at()).toEqual(["2026-11-02", "s1"]);
  press("다음날");
  expect(at()).toEqual(["2026-11-03", "s1"]);
  press("다음날"); press("다음날");
  expect(at()).toEqual(["2026-11-06", "s2"]);
});

test("하루 보기: 오늘 혈당이 없어도 오늘 버튼과 날짜 선택 칸은 최근 센서로 바꾼다", () => {
  const { root, select, choose } = openDays("2026-11-06");
  const goes = [() => [...root.querySelectorAll<HTMLButtonElement>("#dayBar button")].at(-1)!.click(), () => choose("2026-11-06")];
  for (const go of goes) {
    pickView(root, 1);
    go();
    expect([select().value, viewKey(root)]).toEqual(["2026-11-06", "s2"]);
    expect(document.activeElement).toBe(select());
  }
});

test("하루 보기: 센서를 교체한 오늘을 이전 센서로 보고 있으면 오늘 버튼으로 최근 센서로 간다", () => {
  const root = mount(), p = structuredClone(payload);
  p.views[1].to = "2026-11-03T11:55"; p.views[2].from = "2026-11-03T12:00";
  p.trace = p.trace.filter((r: [string]) => r[0] < "2026-11-04");
  renderDashboard(root, p, { meals: [], weightByDate: {}, notes: {}, today: "2026-11-03", bloodPressures: [] });
  pickView(root, 1);
  root.querySelector<HTMLButtonElement>('#dayBar button[aria-label="다음날"]')!.click();
  root.querySelector<HTMLButtonElement>('#dayBar button[aria-label="다음날"]')!.click();
  expect(viewKey(root)).toBe("s1");
  const today = () => [...root.querySelectorAll<HTMLButtonElement>("#dayBar button")].at(-1)!;
  expect(today().disabled).toBe(false);
  today().click();
  expect(viewKey(root)).toBe("s2");
  expect(today().disabled).toBe(true);
});

test("보기 구간: 센서만 고를 수 있고, 처음에는 가장 최근 센서다", () => {
  localStorage.setItem("view", "all"); // 이전 버전이 저장한 값은 쓰지 않는다.
  const { root } = openDays();
  localStorage.removeItem("view");
  expect([...root.querySelectorAll<HTMLElement>("#viewSel button")].map(b => b.dataset.key)).toEqual(["s1", "s2"]);
  expect(viewKey(root)).toBe("s2");
});

test("보기 구간: 통계를 낼 센서가 아직 없으면 전체 구간 하나를 보여준다", () => {
  const { root, select } = openDays("2026-11-04", { ...payload, views: [payload.views[0]] });
  expect(viewKey(root)).toBe("all");
  expect(select().value).toBe("2026-11-04");
});

test("하루 보기: 교체 직후라 보기 구간이 없는 센서의 날짜도 화살표로 볼 수 있다", () => {
  // 센서 2는 통계에 쓸 값이 없어 보기 구간에 없다.
  const { root, select, button } = openDays("2026-11-04", { ...payload, views: payload.views.slice(0, 2) });
  button("전날").click();
  expect([select().value, viewKey(root)]).toEqual(["2026-11-03", "s1"]);
  expect(root.querySelector("#daySum")!.textContent).toBe("센서 교체 직후의 측정값만 있어 통계가 없습니다.");
  button("전날").click();
  expect(select().value).toBe("2026-11-02");
});

test("일별 혈당 추이: 수면 구간을 달리기와 다른 색의 띠로 표시하고, 이름표가 겹치면 줄을 나눈다", () => {
  document.documentElement.style.setProperty("--run", "navy");
  document.documentElement.style.setProperty("--sleep", "gold");
  const root = mount();
  renderDashboard(root, payload, {
    meals: [], weightByDate: {}, notes: {}, today: "2026-11-04", bloodPressures: [],
    runs: [{ from: "2026-11-04T21:30", to: "2026-11-04T22:10" }],
    sleeps: [{ from: "2026-11-03T22:22", to: "2026-11-04T05:04" }, { from: "2026-11-04T22:30", to: "2026-11-05T05:00" }],
  });
  expect(root.querySelectorAll('#trace rect[fill="gold"]')).toHaveLength(2);
  expect(root.querySelectorAll('#trace rect[fill="navy"]')).toHaveLength(1);
  const labels = [...root.querySelectorAll("#trace svg text")].filter(t => /^(수면|달리기)/.test(t.textContent!));
  expect(labels.map(t => t.textContent).sort()).toEqual(["달리기 21:30–22:10", "수면 22:22–05:04", "수면 22:30–05:00"]);
  const y = (name: string) => labels.find(t => t.textContent === name)!.getAttribute("y");
  expect(y("달리기 21:30–22:10")).not.toBe(y("수면 22:30–05:00"));
  expect(root.querySelector("#trace")!.previousElementSibling!.textContent).toContain("수면");

  const svg = root.querySelector("#trace svg")!;
  const [, , W, H] = svg.getAttribute("viewBox")!.split(" ").map(Number);
  svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: W, height: H }) as DOMRect;
  const hit = svg.querySelector('rect[fill="transparent"]')!;
  hit.dispatchEvent(new MouseEvent("pointermove", { clientX: Number(hit.getAttribute("x")) + Number(hit.getAttribute("width")) * 3 / 24 }));
  expect(root.querySelector("#trace .tip")!.textContent).toContain("수면 22:22–05:04");
});

test("섹션 순서: 일별 혈당 추이, 일별 요약, 아침 혈당 순서로 있다", () => {
  const { root } = openDays();
  expect([...root.querySelectorAll("h2")].map(h => h.textContent)).toEqual([
    "혈당 요약", "일별 혈당 추이", "일별 요약", "아침 혈당, 일 평균, 수면 시간", "BMI", "혈압", "하루 혈당 패턴 (AGP)", "활동",
  ]);
});

const pressure = (time: string | null, systolic: number, diastolic: number, more = {}) =>
  ({ date: "2026-11-01", time, systolic, diastolic, pulse: null, note: null, ...more });
const openPressure = (bloodPressures: ReturnType<typeof pressure>[], more = {}) => {
  document.documentElement.style.setProperty("--bp", "crimson");
  const root = mount();
  renderDashboard(root, payload, { meals: [], weightByDate: {}, notes: {}, today: "2026-11-01", bloodPressures, ...more });
  const box = root.querySelector<HTMLElement>("#dayBp")!;
  const labels = () => [...box.querySelectorAll("svg text")].map(t => t.textContent!).filter(t => t.includes("/"));
  return { root, box, labels, legend: root.querySelector<HTMLElement>("#dayBpLegend")! };
};

test("일별 혈당 추이의 혈압: 고른 날짜의 측정값을 혈당 그래프와 같은 시간축에 막대와 숫자로 그린다", () => {
  const { box, labels, legend, root } = openPressure(
    [pressure("08:00", 121, 79), pressure("20:00", 118, 76), pressure("08:00", 150, 90, { date: "2026-11-02" })],
    { meals: [meal("아침", "2026-11-01T08:00", false)] });
  expect(root.querySelector("#trace")!.nextElementSibling).toBe(box);
  expect([box.hidden, legend.hidden]).toEqual([false, false]);
  expect(labels().sort()).toEqual(["118/76", "121/79"]);
  const bars = [...box.querySelectorAll('line[stroke="crimson"]')];
  expect(bars).toHaveLength(2);
  expect(+bars[0].getAttribute("x1")!).toBeCloseTo(+root.querySelector('#trace line[stroke="transparent"]')!.getAttribute("x1")!, 1);
  expect(box.querySelector("svg")!.getAttribute("aria-label")).toContain("08:00 121/79");
});

test("일별 혈당 추이의 혈압: 숫자가 겹치면 마지막 값만 쓰고, 툴팁에는 이어서 잰 값을 모두 적는다", () => {
  const { box, labels } = openPressure([
    pressure("08:00", 131, 85), pressure("08:03", 121, 79, { pulse: 66, note: "<b>쉰 뒤</b>" }), pressure("20:00", 118, 76)]);
  expect(labels().sort()).toEqual(["118/76", "121/79"]);
  expect(box.querySelectorAll('line[stroke="crimson"]')).toHaveLength(3);
  const svg = box.querySelector("svg")!;
  const [, , W, H] = svg.getAttribute("viewBox")!.split(" ").map(Number);
  svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: W, height: H }) as DOMRect;
  const hit = svg.querySelector('rect[fill="transparent"]')!, tip = box.querySelector<HTMLElement>(".tip")!;
  hit.dispatchEvent(new MouseEvent("pointermove", { clientX: +hit.getAttribute("x")! + +hit.getAttribute("width")! / 3 }));
  expect(tip.style.display).toBe("block");
  for (const text of ["08:00", "131", "85", "08:03", "121", "79", "맥박 66 bpm", "메모: <b>쉰 뒤</b>"]) expect(tip.textContent).toContain(text);
  expect(tip.textContent).not.toContain("118");
  hit.dispatchEvent(new Event("pointerleave"));
  expect(tip.style.display).toBe("none");
});

test("일별 혈당 추이의 혈압: 기록이 없는 날은 칸과 범례를 숨기고, 시각이 없는 기록은 요약에 적는다", () => {
  const none = openPressure([pressure("08:00", 121, 79, { date: "2026-11-02" })]);
  expect([none.box.hidden, none.legend.hidden, none.box.innerHTML]).toEqual([true, true, ""]);
  expect(none.root.querySelector("#dayBpNote")!.textContent).toBe("");
  const untimed = openPressure([pressure(null, 121, 79), pressure(null, 125, 80)]);
  expect(untimed.box.hidden).toBe(true);
  expect(untimed.root.querySelector("#dayBpNote")!.textContent).toBe("혈압 121/79, 125/80 mmHg (시각 없음)");
});

test("일별 혈당 추이의 혈압: 오늘 혈당이 없어도 그리고, 날짜를 바꾸면 다시 그린다", () => {
  const { root, box, labels } = openPressure([pressure("08:00", 121, 79, { date: "2026-11-05" })], { today: "2026-11-05" });
  expect(labels()).toEqual(["121/79"]);
  root.querySelector<HTMLButtonElement>('#dayBar button[aria-label="전날"]')!.click();
  expect(box.hidden).toBe(true);
});

const openMorning = (today: string, data = payload, meals: MealIn[] = []) => {
  document.documentElement.style.setProperty("--s1", "teal");
  const root = mount();
  renderDashboard(root, data, { meals, weightByDate: {}, notes: {}, today, bloodPressures: [] });
  return {
    root, line: () => root.querySelector("#trace line.reading"), tip: root.querySelector<HTMLElement>("#trace .tip")!,
    legend: root.querySelector<HTMLElement>("#morningMarkLegend")!,
  };
};
/** 센서별 아침 혈당을 바꾼 데이터 */
const withMorning = (value: number, time: string) => ({
  ...payload, views: payload.views.map((v: { morning: { date: string }[] }) =>
    ({ ...v, morning: v.morning.map(m => m.date === "2026-11-01" ? { ...m, value, time } : m) })),
});

test("일별 혈당 추이의 아침 혈당: 05:30에 세로선을 긋고, 가리키면 아침 혈당과 일 평균의 차이를 보여준다", () => {
  const { root, line, tip, legend } = openMorning("2026-11-01");
  const plot = root.querySelector('#trace rect[fill="transparent"]')!;
  expect(+line()!.getAttribute("x1")!).toBeCloseTo(+plot.getAttribute("x")! + +plot.getAttribute("width")! * 5.5 / 24, 3);
  expect(legend.hidden).toBe(false);
  expect(legend.textContent).toBe("아침 혈당 (05:30)");
  line()!.dispatchEvent(new Event("pointerenter"));
  expect(tip.style.display).toBe("block");
  expect(tip.innerHTML).toBe("2026-11-01 05:30<br>아침 혈당 <b>114</b> mg/dL<br>일 평균 124 mg/dL보다 10 낮음");
  line()!.dispatchEvent(new Event("pointerleave"));
  expect(tip.style.display).toBe("none");
});

test("일별 혈당 추이의 아침 혈당: 다른 시각의 값이면 측정 시각을 적고, 평균과 같거나 높은 것도 적는다", () => {
  const high = openMorning("2026-11-01", withMorning(130, "05:26"));
  high.line()!.dispatchEvent(new Event("pointerenter"));
  expect(high.tip.innerHTML).toContain("보다 6 높음<br>측정 시각 05:26");
  const same = openMorning("2026-11-01", withMorning(124, "05:30"));
  same.line()!.dispatchEvent(new Event("pointerenter"));
  expect(same.tip.innerHTML).toContain("일 평균 124 mg/dL과 같음");
});

test("일별 혈당 추이의 아침 혈당: 아침 값이 없는 날에는 세로선과 범례를 숨긴다", () => {
  const { line, legend } = openMorning("2026-11-03"); // 센서 교체 직후의 값만 있다.
  expect([line(), legend.hidden]).toEqual([null, true]);
});

test("일별 혈당 추이의 아침 혈당: 식사선과 붙어 있으면 가리킨 곳에서 가까운 선의 내용을 보여준다", () => {
  const { root, line, tip } = openMorning("2026-11-01", payload, [meal("두유", "2026-11-01T05:40", false)]);
  const svg = root.querySelector("#trace svg")!;
  const [, , W, H] = svg.getAttribute("viewBox")!.split(" ").map(Number);
  svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: W, height: H }) as DOMRect;
  const food = +root.querySelector('#trace line[stroke="transparent"]:not(.reading)')!.getAttribute("x1")!, morning = +line()!.getAttribute("x1")!;
  line()!.dispatchEvent(new MouseEvent("pointermove", { clientX: food }));
  expect(tip.textContent).toContain("식사: 두유");
  line()!.dispatchEvent(new MouseEvent("pointermove", { clientX: morning }));
  expect(tip.textContent).toContain("아침 혈당");
});
