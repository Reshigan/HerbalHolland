// PIN sign-in on a staff phone (the Team app): the till's PINs, lockouts and audit, on the phone's own pairing.
import { z } from "zod";
import { getPhone } from "@/server/auth";
import { fail, json, open, readBody } from "@/server/pos/http";
import { pinSignIn } from "@/server/pos/session";

const Pin = z.object({ userId: z.string().min(1), pin: z.string().regex(/^\d{4,6}$/, "PINs are 4 digits") });

export const POST = open(async (req) => {
  const phone = await getPhone();
  if (!phone) return fail(401, "This phone isn't paired to a store", "UNPAIRED");
  const { userId, pin } = await readBody(req, Pin);
  await pinSignIn(phone, userId, pin);
  return json({ ok: true });
});
