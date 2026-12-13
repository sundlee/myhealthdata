import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseEnv } from "./env";

export function createBrowserSupabase(): SupabaseClient {
  const env = supabaseEnv();
  return createBrowserClient(
    env.url,
    env.key,
  );
}
