"use client";

import { useEffect, useRef, useState } from "react";
import { goHome } from "../../lib/supabase/auth-guard";
import { createBrowserSupabase } from "../../lib/supabase/client";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "sent" | "limited" | "error" | "badCode" | "verifyError">("idle");
  // 연달아 누르면 메일이 여러 개 발송된다. ref로 즉시 막고, state로 버튼에 표시한다.
  const sendingRef = useRef(false);
  const [sending, setSending] = useState(false);
  // 코드를 받은 이메일. 값이 있으면 코드 입력란을 보여 준다.
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => setFailed(new URLSearchParams(window.location.search).get("error")), []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    try {
      const supabase = createBrowserSupabase();
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: { shouldCreateUser: false, emailRedirectTo: `${window.location.origin}/auth/confirm` },
      });
      if (error && (error.status === 429 || /rate limit/i.test(error.message))) setStatus("limited");
      // 없는 이메일(400, 422)도 같은 안내를 보여 계정 존재 여부를 드러내지 않는다.
      else if (!error || error.status === 400 || error.status === 422) {
        setSentTo(email);
        setCode("");
        setStatus("sent");
      }
      else setStatus("error");
    } catch {
      setStatus("error");
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    if (!sentTo || verifying) return;
    setVerifying(true);
    try {
      const { error } = await createBrowserSupabase().auth.verifyOtp({ email: sentTo, token: code, type: "email" });
      if (!error) {
        // 이동이 끝날 때까지 버튼을 잠가 둔다. 코드는 한 번만 쓸 수 있다.
        goHome();
        return;
      }
      if (error.status === 429) setStatus("limited");
      else if (error.status === 400 || error.status === 403 || error.status === 422) setStatus("badCode");
      else setStatus("verifyError");
    } catch {
      setStatus("verifyError");
    }
    setVerifying(false);
  }

  return (
    <main style={{ maxWidth: 360, margin: "20vh auto", padding: 16 }}>
      <form onSubmit={submit}>
        <input
          type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
          placeholder="이메일" style={{ width: "100%", height: 44, marginBottom: 12 }}
        />
        <button type="submit" disabled={sending} style={{ width: "100%", height: 44 }}>
          {sending ? "보내는 중…" : "로그인 코드 받기"}
        </button>
      </form>
      {sentTo && (
        <form onSubmit={verify} style={{ marginTop: 24 }}>
          <input
            type="text" inputMode="numeric" autoComplete="one-time-code" required pattern="[0-9]{6,10}"
            title="메일로 받은 숫자 코드" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            placeholder="숫자 코드" aria-label="숫자 코드" style={{ width: "100%", height: 44, marginBottom: 12 }}
          />
          <button type="submit" disabled={verifying} style={{ width: "100%", height: 44 }}>로그인</button>
        </form>
      )}
      {status === "sent" && <p>메일로 로그인 코드를 보냈습니다. 메일의 숫자 코드를 입력하세요.</p>}
      {status === "limited" && <p>잠시 후 다시 시도하세요.</p>}
      {status === "error" && <p>로그인 코드를 보내지 못했습니다. 인터넷 연결을 확인하고 다시 시도하세요.</p>}
      {status === "badCode" && <p>코드가 틀렸거나 만료되었습니다. 가장 최근 메일의 코드를 입력하세요.</p>}
      {status === "verifyError" && <p>코드를 확인하지 못했습니다. 인터넷 연결을 확인하고 다시 시도하세요.</p>}
      {failed && status === "idle" && (
        <p>
          {failed === "used"
            ? "이미 사용된 링크이거나 만료된 링크입니다. 로그인 코드를 요청하세요."
            : "로그인 링크가 만료되었거나 다른 브라우저에서 열렸습니다. 로그인 코드를 요청하세요."}
        </p>
      )}
    </main>
  );
}
