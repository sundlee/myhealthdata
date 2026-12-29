"use client";

import { useEffect, useMemo, useState } from "react";
import { loadItemNames } from "../../lib/data/log";
import { isSignedOutError, withAuth } from "../../lib/supabase/auth-guard";
import { createBrowserSupabase } from "../../lib/supabase/client";
import ExcludedFoods from "./ExcludedFoods";
import SignOut from "./SignOut";

export default function SettingsScreen() {
  const sb = useMemo(() => createBrowserSupabase(), []);
  const [names, setNames] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    // 추천은 없어도 직접 입력할 수 있으므로 화면에 알리지 않는다.
    withAuth(sb, () => loadItemNames(sb)).then(
      (n) => { if (live) setNames(n); },
      (e) => { if (!isSignedOutError(e)) console.error(e); },
    );
    return () => { live = false; };
  }, [sb]);
  return (
    <main className="logscreen">
      <h1>설정</h1>
      <ExcludedFoods sb={sb} list="high" names={names} />
      <ExcludedFoods sb={sb} list="low" names={names} />
      <SignOut sb={sb} />
    </main>
  );
}
