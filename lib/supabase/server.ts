import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { supabaseEnv } from "./env";

export async function createServerSupabase(): Promise<SupabaseClient> {
  const cookieStore = await cookies();
  const env = supabaseEnv();
  return createServerClient(
    env.url,
    env.key,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll(list) {
          try {
            list.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
          } catch {
            // Server Component에서는 쿠키를 쓸 수 없다. proxy가 세션을 갱신한다.
          }
        },
      },
    },
  );
}
