// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import MealForm from "../components/log/MealForm";

afterEach(cleanup);

test("저장 실패 시 오류를 보여주고 항목을 지우지 않는다", async () => {
  const user = userEvent.setup();
  const save = vi.fn().mockRejectedValue(new Error("JWT expired"));
  render(<MealForm kind="meal" save={save} names={[]} frequent={[]} />);
  await user.type(screen.getByLabelText("이름"), "두유");
  await user.type(screen.getByLabelText("양"), "1개");
  await user.click(screen.getByRole("button", { name: "추가" }));
  await user.click(screen.getByRole("button", { name: "저장" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("저장하지 못했습니다");
  expect(screen.getByText("두유")).toBeInTheDocument();
});

test("자주 먹은 것을 누르면 마지막 양과 함께 추가", async () => {
  const user = userEvent.setup();
  render(<MealForm kind="meal" save={vi.fn()} names={[]} frequent={[{ name: "두유", amount: "1개" }]} />);
  await user.click(screen.getByRole("button", { name: "두유" }));
  expect(screen.getByDisplayValue("1개")).toBeInTheDocument();
});

test("항목이 없으면 저장 버튼이 비활성", () => {
  render(<MealForm kind="meal" save={vi.fn()} names={[]} frequent={[]} />);
  expect(screen.getByRole("button", { name: "저장" })).toBeDisabled();
});

const draftOf = (): { id: string; draft: import("../lib/data/log").MealDraft } => ({
  id: "m1", draft: { eatenAt: Date.parse("2026-12-13T11:42:00Z"), kind: "meal", note: null, items: [{ name: "두유", amount: "1개" }] },
});

test("삭제는 확인 후 onDelete만 호출하고 onSaved는 부르지 않는다", async () => {
  const user = userEvent.setup();
  const onDelete = vi.fn().mockResolvedValue(undefined);
  const onSaved = vi.fn();
  render(<MealForm kind="meal" save={vi.fn()} names={[]} frequent={[]} initial={draftOf()} onDelete={onDelete} onSaved={onSaved} />);
  await user.click(screen.getByRole("button", { name: "삭제" }));
  expect(onDelete).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "삭제 확인" }));
  expect(onDelete).toHaveBeenCalledTimes(1);
  expect(onDelete).toHaveBeenCalledWith("m1");
  expect(onSaved).not.toHaveBeenCalled();
});

test("삭제 실패 시 삭제 실패 문구를 보여준다", async () => {
  const user = userEvent.setup();
  vi.spyOn(console, "error").mockImplementation(() => {});
  const onDelete = vi.fn().mockRejectedValue(new Error("x"));
  render(<MealForm kind="meal" save={vi.fn()} names={[]} frequent={[]} initial={draftOf()} onDelete={onDelete} />);
  await user.click(screen.getByRole("button", { name: "삭제" }));
  await user.click(screen.getByRole("button", { name: "삭제 확인" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("삭제하지 못했습니다");
});

test("저장 시 eatenAt은 입력값을 그대로 해석한다", async () => {
  const user = userEvent.setup();
  const save = vi.fn().mockResolvedValue("id");
  render(<MealForm kind="meal" save={save} names={[]} frequent={[{ name: "두유", amount: "1개" }]} />);
  await user.click(screen.getByRole("button", { name: "두유" }));
  const input = screen.getByLabelText("먹은 시각") as HTMLInputElement;
  fireEvent.change(input, { target: { value: "2026-12-13T11:42" } });
  const value = input.value;
  await user.click(screen.getByRole("button", { name: "저장" }));
  expect(save.mock.calls[0][0].eatenAt).toBe(Date.parse(value + ":00Z"));
});

test("시각이 비어 있으면 저장 버튼이 비활성", async () => {
  const user = userEvent.setup();
  render(<MealForm kind="meal" save={vi.fn()} names={[]} frequent={[{ name: "두유", amount: "1개" }]} />);
  await user.click(screen.getByRole("button", { name: "두유" }));
  fireEvent.change(screen.getByLabelText("먹은 시각"), { target: { value: "" } });
  expect(screen.getByRole("button", { name: "저장" })).toBeDisabled();
});
