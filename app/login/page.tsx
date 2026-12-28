"use client";

import { useEffect, useState } from "react";
import { createBrowserSupabase } from "../../lib/supabase/client";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "sent" | "limited" | "error">("idle");
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => setFailed(new URLSearchParams(window.location.search).get("error")), []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      const supabase = createBrowserSupabase();
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: { shouldCreateUser: false, emailRedirectTo: `${window.location.origin}/auth/confirm` },
      });
      if (error && (error.status === 429 || /rate limit/i.test(error.message))) setStatus("limited");
      // 없는 이메일(400, 422)도 같은 안내를 보여 계정 존재 여부를 드러내지 않는다.
      else if (!error || error.status === 400 || error.status === 422) setStatus("sent");
      else setStatus("error");
    } catch {
      setStatus("error");
    }
  }

  return (
    <main style={{ maxWidth: 360, margin: "20vh auto", padding: 16 }}>
      <form onSubmit={submit}>
        <input
          type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
          placeholder="이메일" style={{ width: "100%", height: 44, marginBottom: 12 }}
        />
        <button type="submit" style={{ width: "100%", height: 44 }}>로그인 링크 받기</button>
      </form>
      <p>메일의 로그인 링크는 이 브라우저에서 여세요.</p>
      {status === "sent" && <p>메일로 로그인 링크를 보냈습니다.</p>}
      {status === "limited" && <p>잠시 후 다시 시도하세요.</p>}
      {status === "error" && <p>로그인 링크를 보내지 못했습니다. 인터넷 연결을 확인하고 다시 시도하세요.</p>}
      {failed && status === "idle" && (
        <p>
          {failed === "used"
            ? "이미 사용된 링크이거나 만료된 링크입니다. 로그인 링크를 다시 요청하세요."
            : "로그인 링크가 만료되었거나 다른 브라우저에서 열렸습니다. 다시 요청하세요."}
        </p>
      )}
    </main>
  );
}
