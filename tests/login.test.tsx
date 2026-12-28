// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ signInWithOtp: vi.fn(), verifyOtp: vi.fn(), goHome: vi.fn() }));
vi.mock("../lib/supabase/client", () => ({ createBrowserSupabase: () => ({ auth: { signInWithOtp: mocks.signInWithOtp, verifyOtp: mocks.verifyOtp } }) }));
vi.mock("../lib/supabase/auth-guard", () => ({ goHome: mocks.goHome }));
import LoginPage from "../app/login/page";

const SENT = "메일로 로그인 코드를 보냈습니다. 메일의 숫자 코드를 입력하세요.";
const FAILED = "로그인 코드를 보내지 못했습니다. 인터넷 연결을 확인하고 다시 시도하세요.";

beforeEach(() => { Object.values(mocks).forEach((m) => m.mockReset()); window.history.replaceState(null, "", "/login"); });
afterEach(cleanup);

function submit() {
  render(<LoginPage />);
  fireEvent.change(screen.getByPlaceholderText("이메일"), { target: { value: "a@example.com" } });
  fireEvent.click(screen.getByRole("button", { name: "로그인 코드 받기" }));
}

test.each([
  ["성공", null, SENT],
  ["없는 계정은 드러내지 않는다", { status: 422, code: "otp_disabled", message: "Signups not allowed for otp" }, SENT],
  ["요청 제한", { status: 429, message: "email rate limit exceeded" }, "잠시 후 다시 시도하세요."],
  ["네트워크 오류", { status: 0, message: "Failed to fetch" }, FAILED],
  ["서버 오류", { status: 500, message: "Error sending email" }, FAILED],
  ["잘못된 API 키", { status: 401, message: "Invalid API key" }, FAILED],
])("로그인 요청 안내: %s", async (_name, error, text) => {
  mocks.signInWithOtp.mockResolvedValue({ error });
  submit();
  expect(await screen.findByText(text)).toBeInTheDocument();
});

test("로그인 요청이 예외를 던져도 실패를 알린다", async () => {
  mocks.signInWithOtp.mockRejectedValue(new Error("boom"));
  submit();
  expect(await screen.findByText(FAILED)).toBeInTheDocument();
});

test.each([
  ["used", "이미 사용된 링크이거나 만료된 링크입니다. 로그인 코드를 요청하세요."],
  ["1", "로그인 링크가 만료되었거나 다른 브라우저에서 열렸습니다. 로그인 코드를 요청하세요."],
])("로그인 실패 안내: error=%s", async (code, text) => {
  window.history.replaceState(null, "", `/login?error=${code}`);
  render(<LoginPage />);
  expect(await screen.findByText(text)).toBeInTheDocument();
  expect(screen.getAllByText(/로그인 코드를 요청하세요/)).toHaveLength(1);
});

async function submitCode(code: string) {
  mocks.signInWithOtp.mockResolvedValue({ error: null });
  submit();
  fireEvent.change(await screen.findByPlaceholderText("숫자 코드"), { target: { value: code } });
  fireEvent.click(screen.getByRole("button", { name: "로그인" }));
}

test("코드를 요청하기 전에는 코드 입력란이 없다", () => {
  render(<LoginPage />);
  expect(screen.queryByPlaceholderText("숫자 코드")).toBeNull();
});

test("코드가 맞으면 홈으로 이동한다. 코드의 공백은 지운다", async () => {
  mocks.verifyOtp.mockResolvedValue({ error: null });
  await submitCode(" 123 456 ");
  await vi.waitFor(() => expect(mocks.goHome).toHaveBeenCalledTimes(1));
  expect(mocks.verifyOtp).toHaveBeenCalledWith({ email: "a@example.com", token: "123456", type: "email" });
});

test("요청 후 이메일 입력을 바꿔도 코드를 받은 이메일로 확인한다", async () => {
  mocks.signInWithOtp.mockResolvedValue({ error: null });
  mocks.verifyOtp.mockResolvedValue({ error: null });
  submit();
  const code = await screen.findByPlaceholderText("숫자 코드");
  fireEvent.change(screen.getByPlaceholderText("이메일"), { target: { value: "b@example.com" } });
  fireEvent.change(code, { target: { value: "123456" } });
  fireEvent.click(screen.getByRole("button", { name: "로그인" }));
  await vi.waitFor(() => expect(mocks.verifyOtp).toHaveBeenCalledWith({ email: "a@example.com", token: "123456", type: "email" }));
});

test("확인 중에는 코드를 두 번 보내지 않는다", async () => {
  mocks.verifyOtp.mockReturnValue(new Promise(() => {}));
  await submitCode("123456");
  const button = screen.getByRole("button", { name: "로그인" });
  await vi.waitFor(() => expect(button).toBeDisabled());
  fireEvent.click(button);
  expect(mocks.verifyOtp).toHaveBeenCalledTimes(1);
});

const VERIFY_FAILED = "코드를 확인하지 못했습니다. 인터넷 연결을 확인하고 다시 시도하세요.";
test.each([
  ["틀리거나 만료된 코드", { status: 403, code: "otp_expired", message: "Token has expired or is invalid" }, "코드가 틀렸거나 만료되었습니다. 가장 최근 메일의 코드를 입력하세요."],
  ["요청 제한", { status: 429, message: "rate limit" }, "잠시 후 다시 시도하세요."],
  ["네트워크 오류", { status: 0, message: "Failed to fetch" }, VERIFY_FAILED],
])("코드 확인 실패 안내: %s", async (_name, error, text) => {
  mocks.verifyOtp.mockResolvedValue({ error });
  await submitCode("123456");
  expect(await screen.findByText(text)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "로그인" })).toBeEnabled();
  expect(mocks.goHome).not.toHaveBeenCalled();
});

test("코드 확인이 예외를 던져도 실패를 알린다", async () => {
  mocks.verifyOtp.mockRejectedValue(new Error("boom"));
  await submitCode("123456");
  expect(await screen.findByText(VERIFY_FAILED)).toBeInTheDocument();
});

test("코드 요청 버튼을 연달아 눌러도 메일은 한 번만 요청한다", async () => {
  let finish!: (v: { error: null }) => void;
  mocks.signInWithOtp.mockReturnValue(new Promise((r) => { finish = r; }));
  submit();
  const form = screen.getByPlaceholderText("이메일").closest("form")!;
  fireEvent.submit(form);
  expect(mocks.signInWithOtp).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: "보내는 중…" })).toBeDisabled();
  finish({ error: null });
  expect(await screen.findByText(SENT)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "로그인 코드 받기" })).toBeEnabled();
});
