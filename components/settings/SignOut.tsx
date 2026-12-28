"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useState } from "react";
import { goToLogin } from "../../lib/supabase/auth-guard";

/** 이 기기에서만 로그아웃한다. 다른 기기의 로그인은 그대로 둔다. */
export default function SignOut({ sb }: { sb: SupabaseClient }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const signOut = async () => {
    setBusy(true); setFailed(false);
    try {
      // local은 이 기기의 세션을 먼저 지운다. 오류는 서버에 알리지 못했다는 뜻이므로 그대로 진행한다.
      const { error } = await sb.auth.signOut({ scope: "local" });
      if (error) console.error(error);
      goToLogin();
    } catch (e) {
      console.error(e);
      setFailed(true);
      setBusy(false);
    }
  };

  return (
    <div className="signout">
      <button type="button" className="btn danger" disabled={busy} onClick={() => void signOut()}>
        {busy ? "로그아웃 중…" : "로그아웃"}
      </button>
      {failed && <div role="alert" className="lf-err">로그아웃하지 못했습니다. 다시 시도하세요.</div>}
    </div>
  );
}
