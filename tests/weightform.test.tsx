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

test("메모를 여러 줄로 입력해 체중과 함께 저장한다", async () => {
  const save = vi.fn().mockResolvedValue("w1");
  render(<WeightForm save={save} lastKg={72.4} />);
  const memo = screen.getByLabelText("메모");
  expect(memo.tagName).toBe("TEXTAREA");
  fireEvent.change(memo, { target: { value: " 공복\n운동 후 " } });
  fireEvent.click(screen.getByRole("button", { name: "저장" }));
  await vi.waitFor(() => expect(save).toHaveBeenCalled());
  expect(save.mock.calls[0][0]).toMatchObject({ kg: 72.4, note: "공복\n운동 후" });
  await vi.waitFor(() => expect(memo).toHaveValue(""));
});

test("수정: 기존 메모를 보여주고, 비우면 null로 저장한다", async () => {
  const save = vi.fn().mockResolvedValue("w1");
  render(<WeightForm save={save} initial={{ id: "w1", weight: { date: "2026-12-13", time: "07:10", kg: 88.2, note: "공복" } }} />);
  const memo = screen.getByLabelText("메모");
  expect(memo).toHaveValue("공복");
  fireEvent.change(memo, { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "수정 저장" }));
  await vi.waitFor(() => expect(save).toHaveBeenCalled());
  expect(save.mock.calls[0][0].note).toBeNull();
});

const minus = () => screen.getByRole("button", { name: "0.1kg 줄이기" });
const plus = () => screen.getByRole("button", { name: "0.1kg 늘리기" });

test("+- 버튼은 체중을 0.1kg씩 바꾸고 소수 오차를 남기지 않는다", async () => {
  const save = vi.fn().mockResolvedValue("w1");
  render(<WeightForm save={save} lastKg={72.9} />);
  const kg = screen.getByLabelText("체중 (kg)");
  fireEvent.click(plus());
  expect(kg).toHaveValue("73.0");
  for (let i = 0; i < 7; i++) fireEvent.click(minus());
  expect(kg).toHaveValue("72.3");
  fireEvent.click(screen.getByRole("button", { name: "저장" }));
  await vi.waitFor(() => expect(save).toHaveBeenCalled());
  expect(save.mock.calls[0][0].kg).toBe(72.3);
});

test("+- 버튼으로 고친 값은 늦게 도착한 최근 체중이 덮어쓰지 않는다", () => {
  const { rerender } = render(<WeightForm save={vi.fn()} lastKg={72.4} />);
  fireEvent.click(plus());
  rerender(<WeightForm save={vi.fn()} lastKg={80} />);
  expect(screen.getByLabelText("체중 (kg)")).toHaveValue("72.5");
});

test("+- 버튼은 값이 없거나 20~300kg를 벗어나게 되면 비활성", () => {
  render(<WeightForm save={vi.fn()} />);
  const kg = screen.getByLabelText("체중 (kg)");
  expect(minus()).toBeDisabled();
  expect(plus()).toBeDisabled();
  fireEvent.change(kg, { target: { value: "20" } });
  expect(minus()).toBeDisabled();
  expect(plus()).toBeEnabled();
  fireEvent.change(kg, { target: { value: "300" } });
  expect(minus()).toBeEnabled();
  expect(plus()).toBeDisabled();
});
