import "server-only";
import { unstable_cache } from "next/cache";
import { DEFAULT_LIMITS, type UploadLimits } from "@/lib/submissions/labels";
import { createPublicClient } from "@/lib/supabase/server";

export type JournalFacts = {
  reviewModel: "double_blind" | "single_blind";
  limits: UploadLimits;
  disciplines: { slug: string; name: string }[];
  currentIssue: { volume: number; issue: number } | null;
  issues: { volume: number; issue: number }[];
};

/** Live journal settings for public pages (cached 5 min; editorial actions refresh the "home" tag). */
export const getJournalFacts = unstable_cache(
  async (): Promise<JournalFacts> => {
    try {
      const db = createPublicClient();
      const [{ data: settings }, { data: disc }, { data: iss }] = await Promise.all([
        db.from("site_settings").select("key, value").in("key", ["review_model", "upload_limits"]),
        db.from("disciplines").select("slug, name").eq("active", true).order("sort"),
        db.rpc("archive_issues"),
      ]);
      const get = (k: string) => (settings ?? []).find((s) => s.key === k)?.value;
      const issues = ((iss ?? []) as { volume: number; issue: number; is_current: boolean }[]).map((i) => ({ volume: i.volume, issue: i.issue, current: i.is_current }));
      const current = issues.find((i) => i.current) ?? issues[0] ?? null;
      return {
        reviewModel: get("review_model") === "single_blind" ? "single_blind" : "double_blind",
        limits: { ...DEFAULT_LIMITS, ...((get("upload_limits") as UploadLimits | undefined) ?? {}) },
        disciplines: disc ?? [],
        currentIssue: current ? { volume: current.volume, issue: current.issue } : null,
        issues: issues.map(({ volume, issue }) => ({ volume, issue })),
      };
    } catch {
      return { reviewModel: "double_blind", limits: DEFAULT_LIMITS, disciplines: [], currentIssue: null, issues: [] };
    }
  },
  ["journal-facts-v1"],
  { revalidate: 300, tags: ["home"] },
);
