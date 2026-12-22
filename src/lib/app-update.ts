// When an open app should pick up a new deploy. Every build carries its id (next.config.ts) and /api/version says which
// build is live, so a stale page can tell and reload itself. Kept apart from the component so it can be tested.

/** Reload when the live build differs, unless this tab already reloaded for that build (a reload that didn't take must not loop). */
export const needsReload = (client: string, server: string | null | undefined, tried: string | null) => !!server && server !== client && server !== tried;

/** Screens nobody is typing on (TV menu boards, the customer display): safe to reload the moment they're stale. */
export const isUnattended = (pathname: string) => pathname.startsWith("/menu/") || pathname === "/pos/display";

/** Coming back to the app is a good moment to reload, except at checkout, where a payment may be under way. */
export const reloadsOnResume = (pathname: string) => !pathname.startsWith("/checkout");

/** Idle long enough that nobody is mid-task: an app left open on screen picks up a new build without anyone leaving it. */
export const IDLE_MS = 2 * 60_000;
export const idleEnough = (lastInputAt: number, now: number) => now - lastInputAt >= IDLE_MS;
