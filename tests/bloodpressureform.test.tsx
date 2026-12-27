// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import BloodPressureForm from "../components/log/BloodPressureForm";

afterEach(cleanup);

const SYS = "수축기 혈압 (mmHg)", DIA = "이완기 혈압 (mmHg)", PULSE = "맥박 (bpm)";
const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const saveButton = () => screen.getByRole("button", { name: "저장" });

test("수축기·이완기·맥박·메모를 저장하고 칸을 비운다", async () => {
  const save = vi.fn().mockResolvedValue("b1");
  render(<BloodPressureForm save={save} day="2026-12-13" />);
  fill(SYS, "120"); fill(DIA, "80"); fill(PULSE, "65"); fill("메모", " 아침\n약 먹기 전 ");
  fireEvent.click(saveButton());
  await vi.waitFor(() => expect(save).toHaveBeenCalled());
  expect(save.mock.calls[0][0]).toMatchObject({ date: "2026-12-13", systolic: 120, diastolic: 80, pulse: 65, note: "아침\n약 먹기 전" });
  for (const label of [SYS, DIA, PULSE, "메모"]) await vi.waitFor(() => expect(screen.getByLabelText(label)).toHaveValue(""));
});

test("맥박은 비워도 저장한다", async () => {
  const save = vi.fn().mockResolvedValue("b1");
  render(<BloodPressureForm save={save} />);
  fill(SYS, "120"); fill(DIA, "80");
  fireEvent.click(saveButton());
  await vi.waitFor(() => expect(save).toHaveBeenCalled());
  expect(save.mock.calls[0][0]).toMatchObject({ pulse: null, note: null });
});

test.each([
  ["", "80", ""], ["120", "", ""], ["49", "30", ""], ["301", "80", ""], ["120", "19", ""], ["250", "201", ""],
  ["120.5", "80", ""], ["120", "80", "19"], ["120", "80", "251"], ["120", "80", "abc"],
])("잘못된 값이면 저장을 막는다: %s/%s 맥박 %s", (s, d, p) => {
  render(<BloodPressureForm save={vi.fn()} />);
  fill(SYS, s); fill(DIA, d); fill(PULSE, p);
  expect(saveButton()).toBeDisabled();
});

test("수축기가 이완기보다 높지 않으면 안내를 보이고 저장을 막는다", () => {
  render(<BloodPressureForm save={vi.fn()} />);
  fill(SYS, "80"); fill(DIA, "120");
  expect(screen.getByRole("alert")).toHaveTextContent("수축기 혈압은 이완기 혈압보다 높아야 합니다.");
  expect(saveButton()).toBeDisabled();
});

test("기록 시작일 전 날짜는 저장을 막는다", () => {
  render(<BloodPressureForm save={vi.fn()} />);
  fill(SYS, "120"); fill(DIA, "80"); fill("측정 시각", "2026-11-12T23:59");
  expect(saveButton()).toBeDisabled();
  expect(screen.getByRole("alert")).toHaveTextContent("2026년 11월 13일");
});

test("수정: 기존 값을 보여주고 id와 함께 저장한다", async () => {
  const save = vi.fn().mockResolvedValue("b1");
  const bloodPressure = { date: "2026-12-13", time: "07:10", systolic: 130, diastolic: 85, pulse: 70, note: "아침" };
  render(<BloodPressureForm save={save} initial={{ id: "b1", bloodPressure }} />);
  expect(screen.getByLabelText(SYS)).toHaveValue("130");
  expect(screen.getByLabelText("측정 시각")).toHaveValue("2026-12-13T07:10");
  fill(DIA, "82");
  fireEvent.click(screen.getByRole("button", { name: "수정 저장" }));
  await vi.waitFor(() => expect(save).toHaveBeenCalledWith({ ...bloodPressure, diastolic: 82 }, "b1"));
});

test("삭제는 한 번 더 확인한다", async () => {
  const onDelete = vi.fn().mockResolvedValue(undefined);
  render(<BloodPressureForm save={vi.fn()} onDelete={onDelete}
    initial={{ id: "b1", bloodPressure: { date: "2026-12-13", time: "07:10", systolic: 130, diastolic: 85, pulse: null } }} />);
  fireEvent.click(screen.getByRole("button", { name: "삭제" }));
  expect(onDelete).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "삭제 확인" }));
  await vi.waitFor(() => expect(onDelete).toHaveBeenCalledWith("b1"));
});

test("저장에 실패하면 오류를 보이고 입력을 남긴다", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  render(<BloodPressureForm save={vi.fn().mockRejectedValue(new Error("boom"))} />);
  fill(SYS, "120"); fill(DIA, "80");
  fireEvent.click(saveButton());
  expect(await screen.findByRole("alert")).toHaveTextContent("저장하지 못했습니다");
  expect(screen.getByLabelText(SYS)).toHaveValue("120");
});
