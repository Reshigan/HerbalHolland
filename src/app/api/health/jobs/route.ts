// For an uptime monitor: 200 while every scheduled job has finished cleanly within its window (frequent in the last 30
// minutes, daily in the last 26 hours…, JOB_WINDOWS in @/lib/jobs), otherwise 503. Anyone gets { ok } and the status;
// the late jobs with their times are named only to a caller with `Authorization: Bearer $CRON_SECRET`. A dead scheduler, a wrong CRON_SECRET or a job that keeps failing shows here. /api/health stays the
// container's liveness check: a stale scheduler is no reason to restart the app.
import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { sha256 } from "@/server/crypto";
import { db } from "@/server/db";
import { lateJobs } from "@/lib/jobs";

export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

/** The scheduler's bearer, checked as /api/cron/[job] does. */
function hasCronSecret(req: Request) {
  const secret = process.env.CRON_SECRET;
  return !!secret && timingSafeEqual(Buffer.from(sha256(req.headers.get("authorization") ?? "")), Buffer.from(sha256(`Bearer ${secret}`)));
}

export async function GET(req: Request) {
  try {
    const late = lateJobs(await db.jobRun.findMany({ select: { job: true, startedAt: true, okAt: true, failedAt: true } }), new Date());
    return NextResponse.json(late.length ? { ok: false, ...(hasCronSecret(req) && { late }) } : { ok: true }, { status: late.length ? 503 : 200, headers: NO_STORE });
  } catch {
    return NextResponse.json({ ok: false, ...(hasCronSecret(req) && { db: "down" }) }, { status: 503, headers: NO_STORE });
  }
}
