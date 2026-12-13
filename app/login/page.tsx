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
    const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
    setStatus(error ? "error" : "sent");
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
      {status === "sent" && <p>메일로 로그인 링크를 보냈습니다.</p>}
      {status === "error" && <p>링크를 보내지 못했습니다.</p>}
      {failed && status === "idle" && <p>로그인에 실패했습니다. 다시 시도해 주세요.</p>}
    </main>
  );
}
