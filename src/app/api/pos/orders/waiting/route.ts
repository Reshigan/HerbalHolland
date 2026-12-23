// How many new online orders are waiting at this till's store: a number only, for the lock screen. Paired-device auth
// (no PIN), so it says nothing about who ordered, what, or for how much. The store is the device's own, never the caller's.
import { db } from "@/server/db";
import { json, withDevice } from "@/server/pos/http";

export const GET = withDevice(async (_req, device) => json({ waiting: await db.order.count({ where: { storeId: device.storeId, status: "PLACED" } }) }));
