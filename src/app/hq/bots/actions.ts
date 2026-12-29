"use server";
import { revalidatePath } from "next/cache";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { DENIED, done, fail, guard, type ActionState } from "@/server/hq/guard";
import { getSettings, saveSetting } from "@/server/settings";
import { BOTS, isBot, REORDER_SEND } from "@/lib/bots";
import { sendMembershipDigest } from "@/server/membership-digest";

/** Switches one bot on or off (HQ admins only). The checks on the "Always on" list have no switch. */
export async function setBot(key: string, on: boolean): Promise<ActionState> {
  const g = await guard("admin");
  if (!g) return DENIED;
  if ((!isBot(key) && key !== REORDER_SEND) || typeof on !== "boolean") return fail("That bot doesn't exist.");
  const before = (await getSettings()).bots;
  await saveSetting("bots", { ...before, [key]: on });
  const name = key === REORDER_SEND ? "Auto replenishment" : BOTS.find((b) => b.key === key)!.name;
  const was = key === REORDER_SEND ? before[key] === true : before[key] !== false;
  await audit(db, g.actor, "settings.bots", { entity: "Setting", entityId: "bots", data: { bot: name, from: was ? "On" : "Off", to: on ? "On" : "Off" } });
  revalidatePath("/hq/bots");
  return done(key === REORDER_SEND ? `Auto replenishment is ${on ? "on" : "off"}` : `${name} bot is ${on ? "on" : "off"}`);
}

/** Sends the daily report email now to everyone on its list, whether or not this morning's went (HQ admins only). */
export async function sendDailyReportNow(_: ActionState, __: FormData): Promise<ActionState> {
  const g = await guard("admin");
  if (!g) return DENIED;
  const out = await sendMembershipDigest(new Date(), { again: true }).catch((e) => (console.error("[daily report] send now failed", e), null));
  if (!out) return fail("The report couldn't be sent. Nothing went out; try again in a minute.");
  if (!out.sent) return fail("Nobody is on the daily report's list (MEMBERSHIP_DIGEST_TO).");
  await audit(db, g.actor, "report.daily_send", { entity: "Setting", entityId: "daily-report", data: { sent: out.sent, pdf: "pdf" in out && out.pdf } });
  return done(`Sent to ${out.sent} ${out.sent === 1 ? "address" : "addresses"}${"pdf" in out && out.pdf ? ", with the PDF attached" : ". The PDF could not be made, so it went without one"}.`);
}
