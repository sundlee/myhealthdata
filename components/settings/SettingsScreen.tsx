"use client";

import { useMemo } from "react";
import { createBrowserSupabase } from "../../lib/supabase/client";
import ExcludedFoods from "./ExcludedFoods";
import SignOut from "./SignOut";

export default function SettingsScreen() {
  const sb = useMemo(() => createBrowserSupabase(), []);
  return (
    <main className="logscreen">
      <h1>설정</h1>
      <ExcludedFoods sb={sb} />
      <SignOut sb={sb} />
    </main>
  );
}
