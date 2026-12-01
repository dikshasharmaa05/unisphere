import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { runAutomation } from "@/lib/automation/run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Daily automation run. Vercel Cron calls this with `Authorization: Bearer $CRON_SECRET`
 * (set CRON_SECRET in the project's environment variables). Without the secret: 401.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ ok: false, error: "CRON_SECRET is not set" }, { status: 503 });
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  if (given.length !== want.length || !timingSafeEqual(given, want)) return NextResponse.json({ ok: false }, { status: 401 });
  const summary = await runAutomation();
  return NextResponse.json({ ok: true, summary }, { headers: { "Cache-Control": "no-store" } });
}
