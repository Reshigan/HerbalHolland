// A shift opened on the till while it was offline: sent once it reconnects, under the till's own id.
import { randomUUID } from "node:crypto";
import { beforeAll, expect, it } from "vitest";
import { db } from "@/server/db";
import { openShift } from "@/server/pos/shift";
import { buildWorld, resetDb } from "./world";

let w: Awaited<ReturnType<typeof buildWorld>>;
beforeAll(async () => {
  await resetDb();
  w = await buildWorld();
  await db.shift.deleteMany({ where: { deviceId: w.device.id } });
});

it("opens once under the till's id and time, for whoever opened it, and refuses a second shift", async () => {
  const pos = { user: { ...w.manager, storeId: w.store.id }, device: { ...w.device, storeId: w.store.id } } as never;
  const id = randomUUID();
  const sent = { id, openedAt: new Date(Date.now() - 2 * 86_400_000).toISOString(), staffId: w.budtender.id };
  const a = await openShift(pos, 50_000, undefined, sent);
  const b = await openShift(pos, 50_000, undefined, sent); // the till sends it again
  expect(b.id).toBe(a.id);
  expect(a).toMatchObject({ id, openingFloatCents: 50_000, openedById: w.budtender.id });
  expect(a.openedAt.toISOString()).toBe(sent.openedAt);
  await expect(openShift(pos, 50_000, undefined, { id: randomUUID() })).rejects.toThrow("already open");
  await db.shift.update({ where: { id }, data: { closedAt: new Date() } });
  await expect(openShift(pos, 50_000, undefined, sent)).rejects.toThrow("already closed");
  const late = await openShift(pos, 1_000, undefined, { id: randomUUID(), openedAt: "2099-01-01T00:00:00.000Z" });
  expect(late.openedAt.getTime()).toBeLessThanOrEqual(Date.now());
});

it("keeps one open shift when Open is tapped twice at once", async () => {
  await db.shift.updateMany({ where: { deviceId: w.device.id }, data: { closedAt: new Date() } });
  const pos = { user: { ...w.manager, storeId: w.store.id }, device: { ...w.device, storeId: w.store.id } } as never;
  const taps = await Promise.all([openShift(pos, 50_000), openShift(pos, 50_000), openShift(pos, 50_000)].map((p) => p.catch(() => null)));
  const open = await db.shift.findMany({ where: { deviceId: w.device.id, closedAt: null } });
  expect(open).toHaveLength(1);
  expect(taps.some((t) => t?.id === open[0].id)).toBe(true);
});

it("gives back the same shift when the till sends its id again after a lost answer, not marked offline", async () => {
  await db.shift.updateMany({ where: { deviceId: w.device.id }, data: { closedAt: new Date() } });
  const pos = { user: { ...w.manager, storeId: w.store.id }, device: { ...w.device, storeId: w.store.id } } as never;
  const id = randomUUID();
  const first = await openShift(pos, 50_000, undefined, { id });
  const again = await openShift(pos, 50_000, undefined, { id, openedAt: new Date().toISOString(), staffId: w.manager.id });
  expect([first.id, again.id]).toEqual([id, id]);
  const log = await db.auditLog.findMany({ where: { action: "shift.open", entityId: id } });
  expect(log).toHaveLength(1);
  expect(log[0].data).not.toHaveProperty("offline");
});
