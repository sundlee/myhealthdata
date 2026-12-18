// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, expect, test } from "vitest";
import DayList from "../components/log/DayList";
import TagInput from "../components/log/TagInput";

afterEach(cleanup);

function Host({ initial = [] as string[] }) {
  const [tags, setTags] = useState(initial);
  const [text, setText] = useState("");
  return <TagInput tags={tags} onTags={setTags} text={text} onText={setText} />;
}
const input = () => screen.getByLabelText("태그");
const shown = () => screen.queryAllByRole("listitem").map((li) => li.querySelector(".nm")!.textContent);

test("쉼표, 스페이스바, Enter로 태그를 나눈다", async () => {
  const user = userEvent.setup();
  render(<Host />);
  await user.type(input(), "외식,야식 과식{Enter}");
  expect(shown()).toEqual(["외식", "야식", "과식"]);
  expect(input()).toHaveValue("");
});

test("✕ 버튼으로 그 태그만 삭제한다", async () => {
  const user = userEvent.setup();
  render(<Host initial={["외식", "야식"]} />);
  await user.click(screen.getByRole("button", { name: "외식 태그 삭제" }));
  expect(shown()).toEqual(["야식"]);
});

test("빈 칸에서 Backspace는 마지막 태그를 삭제하고, 글자가 있으면 글자만 지운다", async () => {
  const user = userEvent.setup();
  render(<Host initial={["외식", "야식"]} />);
  await user.type(input(), "가{Backspace}");
  expect(shown()).toEqual(["외식", "야식"]);
  await user.type(input(), "{Backspace}");
  expect(shown()).toEqual(["외식"]);
});

test("Backspace를 길게 눌러도 태그까지 이어서 지우지 않는다", () => {
  render(<Host initial={["외식"]} />);
  fireEvent.keyDown(input(), { key: "Backspace", repeat: true });
  expect(shown()).toEqual(["외식"]);
});

test("한글 조합 중 Enter는 조합이 끝난 뒤 온전한 글자로 한 번만 넣는다", () => {
  render(<Host />);
  fireEvent.compositionStart(input());
  fireEvent.change(input(), { target: { value: "외시" } });
  fireEvent.keyDown(input(), { key: "Enter", isComposing: true, keyCode: 229 });
  expect(shown()).toEqual([]);
  fireEvent.change(input(), { target: { value: "외식" } });
  fireEvent.compositionEnd(input());
  expect(shown()).toEqual(["외식"]);
  fireEvent.keyDown(input(), { key: "Enter" });
  expect(shown()).toEqual(["외식"]);
});

test("목록에 태그를 하나씩 나눠 #으로 표시한다", () => {
  render(<DayList onSelect={() => {}} entries={[{
    type: "meal", id: "m1", time: "12:00", text: "두유",
    meal: { eatenAt: 0, kind: "meal", note: null, items: [], tags: ["외식", "야식"] },
  }]} />);
  expect(screen.getByText("#외식")).toBeInTheDocument();
  expect(screen.getByText("#야식")).toBeInTheDocument();
  expect(screen.getByRole("button")).toHaveTextContent("두유 #외식 #야식");
});
