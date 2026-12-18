// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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

test("기록 시작일 전 날짜는 안내를 보이고 저장을 막는다", () => {
  render(<WeightForm save={vi.fn()} lastKg={72.4} />);
  const input = screen.getByLabelText("날짜");
  expect(input).toHaveAttribute("min", "2026-11-13");
  fireEvent.change(input, { target: { value: "2026-11-12" } });
  expect(screen.getByRole("button", { name: "저장" })).toBeDisabled();
  expect(screen.getByRole("alert")).toHaveTextContent("2026년 11월 13일");
  fireEvent.change(input, { target: { value: "2026-11-13" } });
  expect(screen.getByRole("button", { name: "저장" })).toBeEnabled();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("화살표 키로는 시작일 전 날짜로 바뀌지 않는다", () => {
  render(<WeightForm save={vi.fn()} lastKg={72.4} />);
  const input = screen.getByLabelText("날짜");
  fireEvent.change(input, { target: { value: "2026-11-13" } });
  fireEvent.keyDown(input, { key: "ArrowDown" });
  fireEvent.change(input, { target: { value: "2026-11-12" } });
  expect(input).toHaveValue("2026-11-13");
});
