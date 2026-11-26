import { gateValid, json } from "@/lib/server";

export async function GET() { return json({ authenticated: await gateValid() }); }
