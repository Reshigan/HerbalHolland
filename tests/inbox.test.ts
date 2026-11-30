import { describe, expect, it } from "vitest";
import { appearsAt, mayNudge, visibleTo, type InboxMsg } from "@/lib/inbox";

const joined = new Date("2026-11-20T10:00:00Z");
const who = { createdAt: joined, homeStoreId: "hilton", muted: [] as string[] };
const msg = (m: Partial<InboxMsg>): InboxMsg => ({ kind: "STORY", storeId: null, dayOffset: 3, publishAt: null, active: true, ...m });

describe("rewards inbox", () => {
  it("drips the story from the day the member joined", () => {
    expect(appearsAt(msg({ dayOffset: 3 }), joined)?.toISOString()).toBe("2026-11-23T10:00:00.000Z");
    expect(visibleTo(msg({ dayOffset: 3 }), who, new Date("2026-11-23T09:59:00Z"))).toBe(false);
    expect(visibleTo(msg({ dayOffset: 3 }), who, new Date("2026-11-23T10:00:00Z"))).toBe(true);
  });
  it("shows launches and events from publishAt, events only at the member's home store", () => {
    const at = new Date("2026-12-01T08:00:00Z");
    const after = new Date("2026-12-01T09:00:00Z");
    expect(visibleTo(msg({ kind: "LAUNCH", dayOffset: null, publishAt: at }), who, new Date("2026-11-30T00:00:00Z"))).toBe(false);
    expect(visibleTo(msg({ kind: "LAUNCH", dayOffset: null, publishAt: at }), who, after)).toBe(true);
    expect(visibleTo(msg({ kind: "EVENT", dayOffset: null, publishAt: at, storeId: "hillcrest" }), who, after)).toBe(false);
    expect(visibleTo(msg({ kind: "EVENT", dayOffset: null, publishAt: at, storeId: "hilton" }), who, after)).toBe(true);
    expect(visibleTo(msg({ kind: "EVENT", dayOffset: null, publishAt: at }), who, new Date("2026-11-30T00:00:00Z"))).toBe(false);
  });
  it("respects what the member turned off, but never hides the welcome", () => {
    const muted = { ...who, muted: ["STORY", "WELCOME"] };
    expect(visibleTo(msg({}), muted, new Date("2026-12-31T00:00:00Z"))).toBe(false);
    expect(visibleTo(msg({ kind: "WELCOME", dayOffset: 0 }), muted, joined)).toBe(true);
    expect(visibleTo(msg({ active: false }), who, new Date("2026-12-31T00:00:00Z"))).toBe(false);
  });
  it("nudges at most once a week", () => {
    const now = new Date("2026-12-08T10:00:00Z");
    expect(mayNudge(null, now)).toBe(true);
    expect(mayNudge(new Date("2026-12-02T10:00:00Z"), now)).toBe(false);
    expect(mayNudge(new Date("2026-12-01T10:00:00Z"), now)).toBe(true);
  });
});
