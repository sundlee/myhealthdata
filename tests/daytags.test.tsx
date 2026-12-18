// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import DayTags from "../components/log/DayTags";

afterEach(cleanup);

const open = async (over: Partial<Parameters<typeof DayTags>[0]> = {}) => {
  const p = { load: vi.fn().mockResolvedValue(["여행"]), save: vi.fn().mockResolvedValue(undefined), onSaveError: vi.fn(), ...over };
  await act(async () => { render(<DayTags {...p} />); });
  return p;
};
const type = (value: string) => act(async () => { fireEvent.change(screen.getByLabelText("날짜 태그"), { target: { value } }); });

test("추가와 삭제를 바로 저장한다", async () => {
  const p = await open();
  await type("회식,");
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "여행 날짜 태그 삭제" })); });
  expect(vi.mocked(p.save).mock.calls).toEqual([[["여행", "회식"]], [["회식"]]]);
});

test("칸을 벗어나면 입력 중이던 글자도 저장한다", async () => {
  const p = await open();
  await type("회식");
  expect(p.save).not.toHaveBeenCalled();
  await act(async () => { fireEvent.blur(screen.getByLabelText("날짜 태그")); });
  expect(p.save).toHaveBeenCalledWith(["여행", "회식"]);
});

test("이미 있는 태그만 입력하면 저장하지 않는다", async () => {
  const p = await open();
  await type("여행 ");
  expect(p.save).not.toHaveBeenCalled();
});

test("저장하지 못하면 알리고 저장된 태그로 되돌린다", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const p = await open({ save: vi.fn().mockRejectedValue(new Error("x")) });
  await type("회식 ");
  expect(p.onSaveError).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("회식")).toBeNull();
  expect(screen.getByText("여행")).toBeInTheDocument();
});

test("불러오지 못하면 기존 태그를 덮어쓰지 않도록 입력 칸을 내지 않는다", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  await open({ load: vi.fn().mockRejectedValue(new Error("x")) });
  expect(screen.queryByLabelText("날짜 태그")).toBeNull();
  expect(screen.getByRole("alert")).toHaveTextContent("날짜 태그를 불러오지 못했습니다");
});
