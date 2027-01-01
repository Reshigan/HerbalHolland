"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { guard, DENIED, fail, done, type ActionState } from "@/server/hq/guard";
import { str, parseLocal, parseInt10 } from "@/server/hq/form";
import { screenCopy } from "@/lib/compliance";
import { INBOX_KINDS, type InboxKind } from "@/lib/inbox";

export async function createInboxMessage(_: ActionState, fd: FormData): Promise<ActionState> {
  const g = await guard("network");
  if (!g) return DENIED;
  const fields: Record<string, string> = {};
  const kind = str(fd, "kind") as InboxKind;
  const title = str(fd, "title");
  const body = str(fd, "body");
  const url = str(fd, "url") || null;
  const storeId = str(fd, "storeId") || null;
  const relative = kind === "WELCOME" || kind === "STORY";
  const dayOffset = relative ? parseInt10(str(fd, "dayOffset")) : null;
  const publishAt = relative ? null : parseLocal(str(fd, "publishAt"));
  if (!INBOX_KINDS.includes(kind)) fields.kind = "Choose a type";
  if (title.length < 4) fields.title = "Give it a clear title";
  if (body.length < 10) fields.body = "Write a sentence or two";
  if (url && !/^\/(?![/\\])/.test(url)) fields.url = "Use a link inside the app, starting with /";
  if (relative && (dayOffset == null || dayOffset < 0)) fields.dayOffset = "Days after joining (0 = straight away)";
  if (!relative && !publishAt) fields.publishAt = "Pick when it appears";
  if (publishAt && publishAt.getTime() < Date.now() - 24 * 3600_000) fields.publishAt = "That date has passed. Check it";
  if (kind === "EVENT" && !storeId) fields.storeId = "Choose the store it's at";
  if (storeId && !(await db.store.count({ where: { id: storeId } }))) fields.storeId = "Choose a store";
  const flags = screenCopy(`${title} ${body}`);
  if (flags.length) fields.body = `Copy needs changes: ${flags.map((f) => `"${f.term}": ${f.reason}`).join("; ")}`;
  if (Object.keys(fields).length) return fail("Check the highlighted fields.", fields);
  const m = await db.inboxMessage.create({ data: { kind, title, body, url, storeId, dayOffset, publishAt } });
  await audit(db, g.actor, "inbox.create", { entity: "InboxMessage", entityId: m.id, data: { kind, title, storeId } });
  revalidatePath("/hq/inbox");
  return done(kind === "LAUNCH" || kind === "EVENT" ? "Saved. It appears at the time you picked, with one push to members who allow it." : "Saved.");
}

export async function toggleInboxMessage(id: string) {
  const g = await guard("network");
  if (!g) return;
  const m = await db.inboxMessage.findUnique({ where: { id } });
  if (!m) return;
  await db.inboxMessage.update({ where: { id }, data: { active: !m.active } });
  await audit(db, g.actor, m.active ? "inbox.hide" : "inbox.show", { entity: "InboxMessage", entityId: id });
  revalidatePath("/hq/inbox");
}
