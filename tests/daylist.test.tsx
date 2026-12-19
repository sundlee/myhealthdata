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
