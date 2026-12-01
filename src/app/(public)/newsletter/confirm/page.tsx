import type { Metadata } from "next";
import Link from "next/link";
import { confirmSubscription } from "@/lib/automation/subscriptions";
import { journal } from "@/config/journal";

export const metadata: Metadata = { title: "Confirm subscription", robots: { index: false } };

export default async function ConfirmPage({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  const { t } = await searchParams;
  const ok = await confirmSubscription(t ?? null);
  return (
    <section className="container-page pt-6">
      <div className="mx-auto max-w-[560px] rounded-[32px] bg-surface p-[clamp(24px,5vw,48px)] text-center">
        <h1 className="text-[clamp(28px,4vw,40px)] font-extrabold tracking-[-0.035em]">{ok ? "You’re subscribed" : "This link didn’t work"}</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-muted">
          {ok ? `Thanks — new papers from ${journal.name} will arrive in your inbox. Every email has a one-click unsubscribe link.` : "It may have expired or been copied incompletely. Subscribe again from the bottom of any page."}
        </p>
        <Link href="/archive" className="mt-6 inline-flex h-12 items-center rounded-full bg-ink px-6 text-sm font-bold text-white">Browse the latest papers</Link>
      </div>
    </section>
  );
}
