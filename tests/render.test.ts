// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import type { MealIn } from "../lib/core/types";
import { renderDashboard } from "../lib/dashboard/render";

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
    meals: [meal("보통", "2026-11-02T08:00", false), meal("특식", "2026-11-03T08:00", true)], weightByDate: {}, notes: {},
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
    ], weightByDate: {}, notes: {},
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
