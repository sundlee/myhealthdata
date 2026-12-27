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

async function addItem(name: string) {
  fireEvent.change(screen.getByLabelText("이름"), { target: { value: name } });
  fireEvent.click(screen.getByRole("button", { name: "추가" }));
}

test("시각을 건드리지 않았으면 탭이 다시 보일 때와 저장 직전에 현재 시각을 쓴다", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(new Date("2026-12-13T08:00:00+09:00"));
    const save = vi.fn().mockResolvedValue("x");
    render(<MealForm kind="meal" save={save} names={[]} frequent={[]} />);
    expect(screen.getByLabelText("먹은 시각")).toHaveValue("2026-12-13T08:00");
    vi.setSystemTime(new Date("2026-12-13T12:00:00+09:00"));
    fireEvent(document, new Event("visibilitychange"));
    expect(screen.getByLabelText("먹은 시각")).toHaveValue("2026-12-13T12:00");
    await addItem("두유");
    vi.setSystemTime(new Date("2026-12-13T12:30:00+09:00"));
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await vi.waitFor(() => expect(save).toHaveBeenCalled());
    expect(save.mock.calls[0][0].eatenAt).toBe(Date.parse("2026-12-13T12:30:00Z"));
  } finally { vi.useRealTimers(); }
});

test("직접 고친 시각은 덮어쓰지 않는다", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(new Date("2026-12-13T08:00:00+09:00"));
    const save = vi.fn().mockResolvedValue("x");
    render(<MealForm kind="meal" save={save} names={[]} frequent={[]} />);
    fireEvent.change(screen.getByLabelText("먹은 시각"), { target: { value: "2026-12-13T07:15" } });
    vi.setSystemTime(new Date("2026-12-13T12:00:00+09:00"));
    fireEvent(document, new Event("visibilitychange"));
    fireEvent.focus(window);
    expect(screen.getByLabelText("먹은 시각")).toHaveValue("2026-12-13T07:15");
    await addItem("두유");
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await vi.waitFor(() => expect(save).toHaveBeenCalled());
    expect(save.mock.calls[0][0].eatenAt).toBe(Date.parse("2026-12-13T07:15:00Z"));
  } finally { vi.useRealTimers(); }
});

test("수정할 때 원래 시각을 prevEatenAt으로 넘긴다", async () => {
  const save = vi.fn().mockResolvedValue("m1");
  render(<MealForm kind="meal" save={save} names={[]} frequent={[]} initial={draftOf()} />);
  fireEvent.click(screen.getByRole("button", { name: "수정 저장" }));
  await vi.waitFor(() => expect(save).toHaveBeenCalled());
  expect(save.mock.calls[0][0].prevEatenAt).toBe(Date.parse("2026-12-13T11:42:00Z"));
});

test("로그인 화면으로 이동 중(sentinel)이면 오류 문구를 보이지 않는다", async () => {
  const user = userEvent.setup();
  const { SignedOutError } = await import("../lib/supabase/auth-guard");
  const save = vi.fn().mockRejectedValue(new SignedOutError());
  render(<MealForm kind="meal" save={save} names={[]} frequent={[]} />);
  await user.type(screen.getByLabelText("이름"), "두유");
  await user.type(screen.getByLabelText("양"), "1개");
  await user.click(screen.getByRole("button", { name: "추가" }));
  await user.click(screen.getByRole("button", { name: "저장" }));
  await vi.waitFor(() => expect(save).toHaveBeenCalled());
  expect(screen.queryByRole("alert")).toBeNull();
});

test("기록 시작일 전 시각은 안내를 보이고 저장을 막는다", () => {
  render(<MealForm kind="meal" save={vi.fn()} names={[]} frequent={[]} initial={draftOf()} />);
  const input = screen.getByLabelText("먹은 시각");
  expect(input).toHaveAttribute("min", "2026-11-13T00:00");
  fireEvent.change(input, { target: { value: "2026-11-12T23:59" } });
  expect(screen.getByRole("button", { name: "수정 저장" })).toBeDisabled();
  expect(screen.getByRole("alert")).toHaveTextContent("2026년 11월 13일");
  fireEvent.change(input, { target: { value: "2026-11-13T00:00" } });
  expect(screen.getByRole("button", { name: "수정 저장" })).toBeEnabled();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("화살표 키로는 시작일 전 시각으로 바뀌지 않는다", () => {
  render(<MealForm kind="meal" save={vi.fn()} names={[]} frequent={[]} />);
  const input = screen.getByLabelText("먹은 시각");
  fireEvent.change(input, { target: { value: "2026-11-13T08:00" } });
  fireEvent.keyDown(input, { key: "ArrowDown" });
  fireEvent.change(input, { target: { value: "2026-11-12T08:00" } });
  expect(input).toHaveValue("2026-11-13T08:00");
});

test("화살표 키로 시각이 비워지지 않는다", () => {
  // Chrome은 min이 있는 연도 칸에서 아래 화살표를 누르면 최대 연도로 돌며 값을 비운다.
  render(<MealForm kind="meal" save={vi.fn()} names={[]} frequent={[]} />);
  const input = screen.getByLabelText("먹은 시각");
  fireEvent.change(input, { target: { value: "2026-11-13T08:00" } });
  fireEvent.keyDown(input, { key: "ArrowDown" });
  fireEvent.change(input, { target: { value: "" } });
  expect(input).toHaveValue("2026-11-13T08:00");
});

test("메모는 여러 줄로 입력하고 줄바꿈을 그대로 저장한다", async () => {
  const save = vi.fn().mockResolvedValue("m1");
  render(<MealForm kind="meal" save={save} names={[]} frequent={[]} initial={draftOf()} />);
  const memo = screen.getByLabelText("메모");
  expect(memo.tagName).toBe("TEXTAREA");
  fireEvent.change(memo, { target: { value: "첫 줄\n둘째 줄" } });
  fireEvent.click(screen.getByRole("button", { name: "수정 저장" }));
  await vi.waitFor(() => expect(save).toHaveBeenCalled());
  expect(save.mock.calls[0][0].note).toBe("첫 줄\n둘째 줄");
});

test("식사: 확정한 태그와 아직 입력 중인 태그를 함께 저장하고 칸을 비운다", async () => {
  const user = userEvent.setup();
  const save = vi.fn().mockResolvedValue("x");
  render(<MealForm kind="meal" save={save} names={[]} frequent={[{ name: "두유", amount: "1개" }]} />);
  await user.click(screen.getByRole("button", { name: "두유" }));
  await user.type(screen.getByLabelText("태그"), "외식 야식");
  await user.click(screen.getByRole("button", { name: "저장" }));
  expect(save.mock.calls[0][0].tags).toEqual(["외식", "야식"]);
  await vi.waitFor(() => expect(screen.getByLabelText("태그")).toHaveValue(""));
  expect(screen.queryByText("외식")).toBeNull();
});

test("식사 수정: 저장된 태그를 보여주고 삭제할 수 있다", async () => {
  const user = userEvent.setup();
  const save = vi.fn().mockResolvedValue("m1");
  const { id, draft } = draftOf();
  render(<MealForm kind="meal" save={save} names={[]} frequent={[]} initial={{ id, draft: { ...draft, tags: ["외식", "야식"] } }} />);
  await user.click(screen.getByRole("button", { name: "외식 태그 삭제" }));
  await user.click(screen.getByRole("button", { name: "수정 저장" }));
  expect(save.mock.calls[0][0].tags).toEqual(["야식"]);
});

test("약·영양제에는 태그 칸이 없고 태그를 보내지 않는다", async () => {
  const user = userEvent.setup();
  const save = vi.fn().mockResolvedValue("x");
  render(<MealForm kind="supplement" save={save} names={[]} frequent={[{ name: "유산균", amount: null }]} />);
  expect(screen.queryByLabelText("태그")).toBeNull();
  await user.click(screen.getByRole("button", { name: "유산균" }));
  await user.click(screen.getByRole("button", { name: "저장" }));
  expect(save.mock.calls[0][0]).not.toHaveProperty("tags");
});

test("식사 북마크: 켜서 저장하고, 저장한 뒤에는 꺼진다", async () => {
  const user = userEvent.setup();
  const save = vi.fn().mockResolvedValue("x");
  render(<MealForm kind="meal" save={save} names={[]} frequent={[{ name: "두유", amount: "1개" }]} />);
  const bookmark = screen.getByRole("button", { name: "북마크" });
  expect(bookmark).toHaveAttribute("aria-pressed", "false");
  await user.click(bookmark);
  expect(bookmark).toHaveAttribute("aria-pressed", "true");
  await user.click(screen.getByRole("button", { name: "두유" }));
  await user.click(screen.getByRole("button", { name: "저장" }));
  expect(save.mock.calls[0][0].bookmarked).toBe(true);
  await vi.waitFor(() => expect(bookmark).toHaveAttribute("aria-pressed", "false"));
});

test("식사 수정: 저장된 북마크를 보여주고 해제할 수 있다", async () => {
  const user = userEvent.setup();
  const save = vi.fn().mockResolvedValue("m1");
  const { id, draft } = draftOf();
  render(<MealForm kind="meal" save={save} names={[]} frequent={[]} initial={{ id, draft: { ...draft, bookmarked: true } }} />);
  const bookmark = screen.getByRole("button", { name: "북마크" });
  expect(bookmark).toHaveAttribute("aria-pressed", "true");
  await user.click(bookmark);
  await user.click(screen.getByRole("button", { name: "수정 저장" }));
  expect(save.mock.calls[0][0].bookmarked).toBe(false);
});

test("약·영양제에는 북마크 버튼이 없고 값을 보내지 않는다", async () => {
  const user = userEvent.setup();
  const save = vi.fn().mockResolvedValue("x");
  render(<MealForm kind="supplement" save={save} names={[]} frequent={[{ name: "유산균", amount: null }]} />);
  expect(screen.queryByRole("button", { name: "북마크" })).toBeNull();
  await user.click(screen.getByRole("button", { name: "유산균" }));
  await user.click(screen.getByRole("button", { name: "저장" }));
  expect(save.mock.calls[0][0]).not.toHaveProperty("bookmarked");
});

test("북마크 버튼은 먹은 시각 바로 아래에 있다", () => {
  render(<MealForm kind="meal" save={vi.fn()} names={[]} frequent={[]} />);
  expect(screen.getByLabelText("먹은 시각").closest("label")!.nextElementSibling).toBe(screen.getByRole("button", { name: "북마크" }));
});

test("시각이 부정확한 식사는 시각을 바꾸지 않고 정확하다고 저장할 수 있다", async () => {
  const user = userEvent.setup();
  const save = vi.fn().mockResolvedValue("m1");
  const { id, draft } = draftOf();
  render(<MealForm kind="meal" save={save} names={[]} frequent={[]} initial={{ id, draft: { ...draft, timePrecise: false } }} />);
  const button = screen.getByRole("button", { name: "이 시각이 정확함" });
  expect(button).toHaveAttribute("aria-pressed", "false");
  await user.click(button);
  expect(button).toHaveAttribute("aria-pressed", "true");
  await user.click(screen.getByRole("button", { name: "수정 저장" }));
  expect(save.mock.calls[0][0]).toMatchObject({ timePrecise: true, eatenAt: draft.eatenAt });
});

test("시각이 정확한 식사와 새 식사에는 시각 확인 버튼이 없다", () => {
  const { id, draft } = draftOf();
  render(<MealForm kind="meal" save={vi.fn()} names={[]} frequent={[]} initial={{ id, draft: { ...draft, timePrecise: true } }} />);
  render(<MealForm kind="meal" save={vi.fn()} names={[]} frequent={[]} />);
  expect(screen.queryByRole("button", { name: "이 시각이 정확함" })).toBeNull();
});

test("수정: 식사를 약·영양제로 바꿔 저장한다. 저장된 태그와 북마크는 건드리지 않는다", async () => {
  const user = userEvent.setup();
  const save = vi.fn().mockResolvedValue("m1");
  const { id, draft } = draftOf();
  render(<MealForm kind="meal" save={save} names={[]} frequent={[]} initial={{ id, draft: { ...draft, tags: ["외식"], timePrecise: false } }} />);
  expect(screen.getByRole("radio", { name: "식사" })).toBeChecked();
  await user.click(screen.getByRole("radio", { name: "약·영양제" }));
  expect(screen.getByRole("radio", { name: "약·영양제" })).toBeChecked();
  expect(screen.queryByLabelText("태그")).toBeNull();
  expect(screen.queryByRole("button", { name: "이 시각이 정확함" })).toBeNull();
  await user.click(screen.getByRole("button", { name: "수정 저장" }));
  const sent = save.mock.calls[0][0];
  expect(sent.kind).toBe("supplement");
  expect(sent).not.toHaveProperty("tags");
  expect(sent).not.toHaveProperty("bookmarked");
});

test("수정: 약·영양제를 식사로 바꾸면 태그를 붙일 수 있다", async () => {
  const user = userEvent.setup();
  const save = vi.fn().mockResolvedValue("m1");
  const { id, draft } = draftOf();
  render(<MealForm kind="supplement" save={save} names={[]} frequent={[]} initial={{ id, draft: { ...draft, kind: "supplement" } }} />);
  await user.click(screen.getByRole("radio", { name: "식사" }));
  await user.type(screen.getByLabelText("태그"), "외식");
  await user.click(screen.getByRole("button", { name: "수정 저장" }));
  expect(save.mock.calls[0][0]).toMatchObject({ kind: "meal", tags: ["외식"] });
});

test("새 기록에는 종류를 바꾸는 버튼이 없다", () => {
  render(<MealForm kind="meal" save={vi.fn()} names={[]} frequent={[]} />);
  expect(screen.queryByRole("radio")).toBeNull();
});
