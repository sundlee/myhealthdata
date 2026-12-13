"use client";

import { useEffect, useState } from "react";
import { createBrowserSupabase } from "../../lib/supabase/client";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "sent" | "error">("idle");
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(new URLSearchParams(window.location.search).has("error")), []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const supabase = createBrowserSupabase();
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false, emailRedirectTo: `${window.location.origin}/auth/confirm` },
    });
    // 없는 이메일도 같은 안내를 보여 계정 존재 여부를 드러내지 않는다. 요청 제한만 따로 알린다.
    const limited = !!error && (error.status === 429 || /rate/i.test(error.message));
    setStatus(limited ? "error" : "sent");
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
      {status === "error" && <p>잠시 후 다시 시도하세요.</p>}
      {failed && status === "idle" && <p>로그인 링크가 만료되었거나 다른 브라우저에서 열렸습니다. 다시 요청하세요.</p>}
    </main>
  );
}
