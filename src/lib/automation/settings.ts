import { z } from "zod";

const days = z.array(z.coerce.number().int().min(1).max(365)).max(5);
export const automationSchema = z.object({
  reviewer_reminders: z.boolean(),
  reviewer_days_before: z.coerce.number().int().min(0).max(30),
  reviewer_overdue_every: z.coerce.number().int().min(1).max(60),
  revision_reminders: z.boolean(),
  revision_days: days,
  draft_reminders: z.boolean(),
  draft_days: days,
  editor_digest: z.boolean(),
  editor_digest_weekday: z.coerce.number().int().min(0).max(6),
  newsletter: z.boolean(),
  weekly_digest_weekday: z.coerce.number().int().min(0).max(6),
  monthly_digest_day: z.coerce.number().int().min(1).max(28),
  welcome: z.boolean(),
});
export type AutomationSettings = z.infer<typeof automationSchema>;

export const DEFAULT_AUTOMATION: AutomationSettings = {
  reviewer_reminders: true,
  reviewer_days_before: 3,
  reviewer_overdue_every: 7,
  revision_reminders: true,
  revision_days: [7, 21],
  draft_reminders: true,
  draft_days: [7, 21],
  editor_digest: true,
  editor_digest_weekday: 1,
  newsletter: true,
  weekly_digest_weekday: 1,
  monthly_digest_day: 1,
  welcome: true,
};

/** Merge stored settings over defaults; ignore anything invalid. */
export function parseAutomation(raw: unknown): AutomationSettings {
  const merged = { ...DEFAULT_AUTOMATION, ...(raw && typeof raw === "object" ? (raw as object) : {}) };
  const p = automationSchema.safeParse(merged);
  return p.success ? p.data : DEFAULT_AUTOMATION;
}

const DAY = 86_400_000;
export const daysBetween = (from: Date, to: Date) => Math.floor((to.getTime() - from.getTime()) / DAY);

/** The largest threshold reached (e.g. [7, 21] at day 25 → 21), or null. */
export const thresholdReached = (ageDays: number, thresholds: number[]) => [...thresholds].sort((a, b) => b - a).find((t) => ageDays >= t) ?? null;

/** Reviewer reminder due now? Returns a dedupe suffix, or null. */
export function reviewerReminderKey(due: Date, now: Date, s: Pick<AutomationSettings, "reviewer_days_before" | "reviewer_overdue_every">): string | null {
  const msLeft = due.getTime() - now.getTime();
  if (msLeft >= 0) return msLeft <= s.reviewer_days_before * DAY ? "before" : null;
  const overdueDays = Math.floor(-msLeft / DAY);
  return `overdue-${Math.floor(overdueDays / s.reviewer_overdue_every)}`;
}

/** ISO week key "2026-W48" (UTC). */
export function isoWeek(d: Date): string {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = t.getUTCFullYear();
  const week = Math.ceil(((t.getTime() - Date.UTC(y, 0, 1)) / DAY + 1) / 7);
  return `${y}-W${String(week).padStart(2, "0")}`;
}
