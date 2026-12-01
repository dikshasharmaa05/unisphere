import { NextResponse, type NextRequest } from "next/server";
import { unsubscribe } from "@/lib/automation/subscriptions";

export const runtime = "nodejs";

/** RFC 8058 one-click unsubscribe (mail clients POST here from the List-Unsubscribe header). */
export async function POST(req: NextRequest) {
  const done = await unsubscribe(req.nextUrl.searchParams.get("k"), req.nextUrl.searchParams.get("t"));
  return new NextResponse(done ? "Unsubscribed" : "Invalid link", { status: done ? 200 : 400, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
