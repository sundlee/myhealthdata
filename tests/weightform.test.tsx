// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import WeightForm from "../components/log/WeightForm";

afterEach(cleanup);

test("새 기록: 최근 체중으로 채운다", () => {
  render(<WeightForm save={vi.fn()} lastKg={72.4} />);
  expect(screen.getByLabelText("체중 (kg)")).toHaveValue("72.4");
});

test("최근 체중이 늦게 도착해도 채운다", () => {
  const { rerender } = render(<WeightForm save={vi.fn()} lastKg={null} />);
  expect(screen.getByLabelText("체중 (kg)")).toHaveValue("");
  rerender(<WeightForm save={vi.fn()} lastKg={72.4} />);
  expect(screen.getByLabelText("체중 (kg)")).toHaveValue("72.4");
});

test("직접 고친 값은 덮어쓰지 않는다", async () => {
  const user = userEvent.setup();
  const { rerender } = render(<WeightForm save={vi.fn()} lastKg={null} />);
  await user.type(screen.getByLabelText("체중 (kg)"), "70");
  rerender(<WeightForm save={vi.fn()} lastKg={72.4} />);
  expect(screen.getByLabelText("체중 (kg)")).toHaveValue("70");
});

test("수정: 기존 기록 값을 쓴다", () => {
  render(<WeightForm save={vi.fn()} lastKg={72.4} initial={{ id: "w1", weight: { date: "2026-12-13", time: "07:10", kg: 88.2 } }} />);
  expect(screen.getByLabelText("체중 (kg)")).toHaveValue("88.2");
});
