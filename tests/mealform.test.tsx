// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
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
