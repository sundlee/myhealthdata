// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import DayList from "../components/log/DayList";
import type { DayEntry } from "../lib/data/log";

afterEach(cleanup);

test("북마크한 식사에만 북마크 표시를 붙인다", () => {
  const entry = (id: string, text: string, bookmarked: boolean): DayEntry => ({
    type: "meal", id, time: "12:00", text, meal: { eatenAt: 0, kind: "meal", note: null, items: [], bookmarked },
  });
  render(<DayList entries={[entry("a", "두유", true), entry("b", "오이", false)]} onSelect={vi.fn()} />);
  expect(screen.getAllByLabelText("북마크")).toHaveLength(1);
  expect(screen.getByRole("button", { name: /두유/ })).toContainElement(screen.getByLabelText("북마크"));
});

test("식사에 혈당 상승폭이나 계산하지 않은 이유를 붙인다", () => {
  const entry = (id: string, text: string): DayEntry => ({
    type: "meal", id, time: "12:00", text, meal: { eatenAt: 0, kind: "meal", note: null, items: [] },
  });
  render(<DayList entries={[entry("a", "두유"), entry("b", "오이")]} onSelect={vi.fn()}
    rises={{ a: { mealId: "a", status: "ok", rise: 42 }, b: { mealId: "b", status: "imprecise", rise: null } }} />);
  expect(screen.getByRole("button", { name: /두유/ })).toHaveTextContent("식후 2시간 +42 mg/dL");
  expect(screen.getByRole("button", { name: /오이/ })).toHaveTextContent("시각 부정확");
});
