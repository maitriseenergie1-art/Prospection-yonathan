import { cookies } from "next/headers";
import { json } from "@/lib/server";
export async function POST() {
  const jar = await cookies();
  for (const name of ["sb_access", "sb_refresh", "jordan_2fa", "jordan_pw", "jordan_gate"]) jar.delete(name);
  return json({ ok: true });
}
