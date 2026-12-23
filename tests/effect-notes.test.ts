import { describe, expect, it } from "vitest";
import { EFFECT_NOTES, effectNotes } from "@/lib/effect-notes";
import { screenCopy } from "@/lib/compliance";

describe("effect notes", () => {
  it("make no claim the copy screen would stop", () => {
    for (const [k, n] of Object.entries(EFFECT_NOTES)) expect(screenCopy(`${n.feel} ${n.when}`), k).toEqual([]);
  });
  it("keep the product's order and skip effects without a note", () => {
    expect(effectNotes(["Relaxed", "mystery", "happy"]).map((n) => n.effect)).toEqual(["Relaxed", "happy"]);
  });
});
