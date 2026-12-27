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

test("기록 시작일 전 시각은 안내를 보이고 저장을 막는다", () => {
  render(<WeightForm save={vi.fn()} lastKg={72.4} />);
  const input = screen.getByLabelText("측정 시각");
  expect(input).toHaveAttribute("type", "datetime-local");
  expect(input).toHaveAttribute("min", "2026-11-13T00:00");
  fireEvent.change(input, { target: { value: "2026-11-12T23:59" } });
  expect(screen.getByRole("button", { name: "저장" })).toBeDisabled();
  expect(screen.getByRole("alert")).toHaveTextContent("2026년 11월 13일");
  fireEvent.change(input, { target: { value: "2026-11-13T00:00" } });
  expect(screen.getByRole("button", { name: "저장" })).toBeEnabled();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("화살표 키로는 시작일 전 시각으로 바뀌지 않는다", () => {
  render(<WeightForm save={vi.fn()} lastKg={72.4} />);
  const input = screen.getByLabelText("측정 시각");
  fireEvent.change(input, { target: { value: "2026-11-13T08:00" } });
  fireEvent.keyDown(input, { key: "ArrowDown" });
  fireEvent.change(input, { target: { value: "2026-11-12T08:00" } });
  expect(input).toHaveValue("2026-11-13T08:00");
});

test("시각이 비어 있으면 저장을 막는다", () => {
  render(<WeightForm save={vi.fn()} lastKg={72.4} />);
  fireEvent.change(screen.getByLabelText("측정 시각"), { target: { value: "" } });
  expect(screen.getByRole("button", { name: "저장" })).toBeDisabled();
});

test("고친 측정 시각을 날짜와 시각으로 나눠 저장한다", async () => {
  const save = vi.fn().mockResolvedValue("w1");
  render(<WeightForm save={save} lastKg={72.4} />);
  fireEvent.change(screen.getByLabelText("측정 시각"), { target: { value: "2026-12-10T06:05" } });
  fireEvent.click(screen.getByRole("button", { name: "저장" }));
  await vi.waitFor(() => expect(save).toHaveBeenCalled());
  expect(save.mock.calls[0][0]).toMatchObject({ date: "2026-12-10", time: "06:05" });
});

test.each([
  ["시각을 그대로 두면 null을 유지한다", null, { date: "2026-12-03", time: null }],
  ["시각을 바꾸면 그 시각을 저장한다", "2026-12-03T07:20", { date: "2026-12-03", time: "07:20" }],
])("시각 없는 지난 기록 수정: %s", async (_name, change, expected) => {
  const save = vi.fn().mockResolvedValue("w1");
  render(<WeightForm save={save} initial={{ id: "w1", weight: { date: "2026-12-03", time: null, kg: 89.4 } }} />);
  const input = screen.getByLabelText("측정 시각");
  expect(input).toHaveValue("2026-12-03T00:00");
  expect(screen.getByText(/시각이 없는 기록입니다/)).toBeInTheDocument();
  if (change) fireEvent.change(input, { target: { value: change } });
  fireEvent.click(screen.getByRole("button", { name: "수정 저장" }));
  await vi.waitFor(() => expect(save).toHaveBeenCalled());
  expect(save.mock.calls[0][0]).toMatchObject(expected);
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
