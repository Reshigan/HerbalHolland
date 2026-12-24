"use server";
import { revalidatePath } from "next/cache";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { DENIED, done, fail, guard, type ActionState } from "@/server/hq/guard";
import { getSettings, saveSetting } from "@/server/settings";
import { BOTS, isBot, REORDER_SEND } from "@/lib/bots";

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
