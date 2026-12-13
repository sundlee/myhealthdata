import type { NextRequest } from "next/server";
import { updateSession } from "./lib/supabase/session";

export async function proxy(req: NextRequest) {
  return updateSession(req);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|json|txt)$).*)"],
};
