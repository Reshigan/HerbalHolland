// The menu board shows the THC menu only to the store's own screen, which carries the board key in its address.
import { describe, expect, it } from "vitest";
import { boardKey, boardKeyOk } from "@/server/menu-board";

describe("menu board key", () => {
  it("accepts the store's own key and nothing else", () => {
    const k = boardKey("hillcrest");
    expect(boardKeyOk("hillcrest", k)).toBe(true);
    expect(boardKeyOk("bluff", k)).toBe(false);
    expect(boardKeyOk("hillcrest", "")).toBe(false);
    expect(boardKeyOk("hillcrest", null)).toBe(false);
    expect(boardKeyOk("hillcrest", k.slice(0, -1) + (k.endsWith("A") ? "B" : "A"))).toBe(false);
  });
});
