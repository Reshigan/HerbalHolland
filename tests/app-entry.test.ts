// /api/app marks the device as the installed app. The Play app's mark must not outlive the Play app's own launch:
// on Android it shares Chrome's cookies with the home-screen app, which sells.
import { expect, it } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/app/route";

const go = (q: string) => GET(new NextRequest(`https://shop.test/api/app?${q}`));

it("the Play app keeps its mark and says so to the page", () => {
  const r = go("src=play&next=%2Fclub");
  expect(r.headers.get("location")).toBe("/club#play");
  expect(r.headers.get("set-cookie")).toMatch(/hh_play=1/);
});

it("any other launch clears the Play mark, so the shop opens again", () => {
  const r = go("next=%2Fshop");
  expect(r.headers.get("location")).toBe("/shop");
  expect(r.headers.get("set-cookie")).toMatch(/hh_app=1/);
  expect(r.headers.get("set-cookie")).toMatch(/hh_play=;/);
});
