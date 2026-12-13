/** 필요한 공개 환경 변수를 읽는다. 없으면 어떤 변수인지 알려 주는 오류를 던진다. */
export function supabaseEnv(): { url: string; key: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url) throw new Error("NEXT_PUBLIC_SUPABASE_URL 환경 변수가 없습니다.");
  if (!key) throw new Error("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY 환경 변수가 없습니다.");
  return { url, key };
}
