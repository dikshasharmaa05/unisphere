import type { Metadata } from "next";
import { UnsubscribeForm } from "@/components/newsletter/UnsubscribeForm";

export const metadata: Metadata = { title: "Unsubscribe", robots: { index: false } };

const LABEL: Record<string, string> = { sub: "the newsletter", user: "announcement emails", rem: "reminder emails" };

export default async function UnsubscribePage({ searchParams }: { searchParams: Promise<{ k?: string; t?: string }> }) {
  const { k = "", t = "" } = await searchParams;
  return (
    <section className="container-page pt-6">
      <div className="mx-auto max-w-[560px] rounded-[32px] bg-surface p-[clamp(24px,5vw,48px)] text-center">
        <h1 className="text-[clamp(28px,4vw,40px)] font-extrabold tracking-[-0.035em]">Unsubscribe</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-muted">Stop receiving {LABEL[k] ?? "these emails"}? Emails about your own submissions and reviews still arrive.</p>
        {/* A button (not the link itself) unsubscribes — so mail scanners that open links don't unsubscribe people. */}
        <UnsubscribeForm kind={k} token={t} />
      </div>
    </section>
  );
}
