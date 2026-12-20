// Mobile app sign-in, step 1: text a code to the member's number.
import { NextResponse } from "next/server";
import { CustomerError, requestOtp } from "@/server/customers";
import { clientIpFrom } from "@/lib/client-ip";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  try {
    await requestOtp(String(body?.phone ?? ""), { ip: clientIpFrom(req.headers) });
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof CustomerError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
}
