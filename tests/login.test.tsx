// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ signInWithOtp: vi.fn() }));
vi.mock("../lib/supabase/client", () => ({ createBrowserSupabase: () => ({ auth: { signInWithOtp: mocks.signInWithOtp } }) }));
import LoginPage from "../app/login/page";

const SENT = "메일로 로그인 링크를 보냈습니다.";
const FAILED = "로그인 링크를 보내지 못했습니다. 인터넷 연결을 확인하고 다시 시도하세요.";

beforeEach(() => { mocks.signInWithOtp.mockReset(); window.history.replaceState(null, "", "/login"); });
afterEach(cleanup);

function submit() {
  render(<LoginPage />);
  fireEvent.change(screen.getByPlaceholderText("이메일"), { target: { value: "a@example.com" } });
  fireEvent.click(screen.getByRole("button", { name: "로그인 링크 받기" }));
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
  ["used", "이미 사용된 링크이거나 만료된 링크입니다. 로그인 링크를 다시 요청하세요."],
  ["1", "로그인 링크가 만료되었거나 다른 브라우저에서 열렸습니다. 다시 요청하세요."],
])("로그인 실패 안내: error=%s", async (code, text) => {
  window.history.replaceState(null, "", `/login?error=${code}`);
  render(<LoginPage />);
  expect(await screen.findByText(text)).toBeInTheDocument();
  expect(screen.getAllByText(/다시 요청하세요/)).toHaveLength(1);
});
