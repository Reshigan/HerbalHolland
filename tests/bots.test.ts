import { describe, expect, it } from "vitest";
import { briefResult, stepState } from "@/lib/bots";

const now = new Date("2026-06-02T08:00:00Z");
const ago = (h: number) => new Date(now.getTime() - h * 3_600_000);
const run = (o: object) => ({ job: "morning", okAt: ago(3), failedAt: null, result: { bots: { reorder: { drafted: 1 } } }, ...o });

describe("bots", () => {
  it("never shows an old, missing or failed run as well", () => {
    expect(stepState(run({}), "bots.reorder", now).state).toBe("ok");
    expect(stepState(run({ okAt: ago(30) }), "bots.reorder", now).state).toBe("late");
    expect(stepState(run({ result: null }), "bots.reorder", now).state).toBe("never");
    expect(stepState(undefined, "bots.reorder", now).state).toBe("never");
    expect(stepState(run({ okAt: ago(30), failedAt: ago(3), result: { bots: { reorder: { error: "x" } } } }), "bots.reorder", now)).toEqual({ state: "failed", at: ago(3) });
    expect(stepState(run({ result: { bills: { booked: 2, failed: 1 } } }), "bills", now).state).toBe("failed");
    expect(stepState(run({ result: { bills: { booked: 2, failed: 0 } } }), "bills", now).state).toBe("ok");
  });
  it("keeps counts and short lines, not lists or personal details", () => {
    expect(briefResult({ a: 1, b: [1, 2], c: { error: "mail to jo@x.co failed" }, d: undefined })).toEqual({ a: 1, b: 2, c: { error: "mail to [email] failed" }, d: null });
  });
});
