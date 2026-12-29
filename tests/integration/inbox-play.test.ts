// The Google Play build is Rewards only: a message about specials never shows in it, nor counts as unread there.
import { expect, it } from "vitest";
import { db } from "@/server/db";
import { memberInbox, unreadCount } from "@/server/inbox";

it("a specials message shows in the member app, not in the Play build", async () => {
  await db.inboxMessage.create({ data: { id: "t-specials", kind: "LAUNCH", title: "Specials", body: "5g for R120", url: "/specials", publishAt: new Date(Date.now() - 1000) } });
  const c = { id: "x", createdAt: new Date(), homeStoreId: null, inboxMuted: [], inboxSeenAt: null };
  const has = async (play: boolean) => (await memberInbox(c, new Date(), play)).some((m) => m.id === "t-specials");
  expect(await has(false)).toBe(true);
  expect(await has(true)).toBe(false);
  expect((await unreadCount(c)) - (await unreadCount(c, new Date(), true))).toBe(1);
});
