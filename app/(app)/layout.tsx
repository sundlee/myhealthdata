import { redirect } from "next/navigation";
import BottomNav from "../../components/BottomNav";
import { createServerSupabase } from "../../lib/supabase/server";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createServerSupabase();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  return <><BottomNav />{children}</>;
}
