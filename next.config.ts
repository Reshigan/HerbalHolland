import type { NextConfig } from "next";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";
import { staticCsp } from "./src/lib/csp";
import DROP from "./scripts/trace-drop.json";

// `next dev` gets the local Cloudflare bindings (D1, R2, Browser) through wrangler's platform proxy.
void initOpenNextCloudflareForDev();

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(self), geolocation=(self), payment=(self), microphone=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

// Pages get a per-request nonce policy from src/proxy.ts (src/lib/csp.ts). This nonce-less one is for what the proxy
// leaves alone: the build-time /brand page. Production only (dev needs eval and the HMR socket).
const staticPages = [{ key: "Content-Security-Policy", value: staticCsp() }];

// The commit on CI. A build on a laptop gets its own id, kept in the environment so every build worker agrees on it;
// without one, open apps would never notice that deploy. The dev server is always "dev", so never stale.
if (process.env.NODE_ENV === "production") process.env.HH_BUILD_ID ??= process.env.GITHUB_SHA ?? `local-${Date.now().toString(36)}`;
const buildId = process.env.HH_BUILD_ID ?? "dev";

const config: NextConfig = {
  poweredByHeader: false,
  // The checks type-check on their own (npm run typecheck), so their builds and the deploy's don't do it a second time.
  typescript: { ignoreBuildErrors: process.env.SKIP_BUILD_TYPECHECK === "1" },
  // Keeps what the Worker never runs out of the file traces as they are written (scripts/trace-drop.json; scripts/prune-trace.mjs covers the rest).
  outputFileTracingExcludes: process.env.HH_TRACE_ALL ? undefined : { "*": DROP.map((p) => `node_modules/${p}/**`) },
  // Which deploy this is: open apps compare it with /api/version to know they're stale.
  env: { NEXT_PUBLIC_BUILD_ID: buildId },
  // Banking slips (photos or PDFs up to 10 MB) and members' photos (up to three of 5 MB with a review or a return) are
  // posted through server actions.
  // (experimental.inlineCss was tried and rejected: Next also copies the 130 KB stylesheet into the RSC payload, so the
  // HTML more than doubled; the external, cached stylesheet is cheaper.)
  experimental: { serverActions: { bodySizeLimit: "100mb" } }, // a social video (90 MB at most) is posted through a server action
  async headers() {
    return [
      { source: "/(.*)", headers: securityHeaders },
      ...(process.env.NODE_ENV === "production" ? [{ source: "/brand", headers: staticPages }] : []),
    ];
  },
};

export default config;
