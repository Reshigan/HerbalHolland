// Mobile app sign-in, step 2: trade the code for a bearer token. Not-yet-members register on the web first.
import { NextResponse } from "next/server";
import { CustomerError, verifyOtp } from "@/server/customers";
import { startBearerSession } from "@/server/auth";
import { audit } from "@/server/audit";
import { db } from "@/server/db";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const code = String(body?.code ?? "").replace(/\D/g, "");
  if (code.length !== 6) return NextResponse.json({ error: "Enter the 6-digit code we sent you" }, { status: 400 });
  try {
    const r = await verifyOtp(String(body?.phone ?? ""), code);
    if (!r.customer) return NextResponse.json({ error: "No member with this number yet. Join at shop.herbalholland.com/club first" }, { status: 404 });
    const token = await startBearerSession(r.customer.id);
    await db.customer.update({ where: { id: r.customer.id }, data: { lastSeenAt: new Date() } });
    await audit(db, { type: "CUSTOMER", id: r.customer.id, name: r.customer.firstName }, "customer.sign_in", { entity: "Customer", entityId: r.customer.id, data: { by: "app" } });
    return NextResponse.json({ token });
  } catch (e) {
    if (e instanceof CustomerError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
}
