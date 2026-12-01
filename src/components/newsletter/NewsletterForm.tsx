"use client";

import { useId, useState, useTransition } from "react";
import { subscribeAction } from "@/lib/automation/actions";

/** Footer sign-up: email + how often. Double opt-in (we email a confirmation link). */
export function NewsletterForm() {
  const id = useId();
  const [email, setEmail] = useState("");
  const [frequency, setFrequency] = useState<"immediate" | "weekly" | "monthly">("weekly");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="w-full max-w-[420px]"
      onSubmit={(e) => {
        e.preventDefault();
        const website = (e.currentTarget.elements.namedItem("website") as HTMLInputElement | null)?.value ?? "";
        start(async () => {
          const r = await subscribeAction({ email, frequency, website });
          setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
          if (r.ok) setEmail("");
        });
      }}
    >
      <p className="text-sm font-extrabold">New papers in your inbox</p>
      <div className="mt-2.5 flex flex-wrap gap-2">
        <label htmlFor={`${id}-e`} className="sr-only">Email address</label>
        <input id={`${id}-e`} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@university.edu" autoComplete="email" className="h-11 min-w-0 flex-[1_1_200px] rounded-full bg-surface px-4 text-sm outline-none focus:outline-2 focus:outline-teal-deep" />
        <label htmlFor={`${id}-f`} className="sr-only">How often</label>
        <select id={`${id}-f`} value={frequency} onChange={(e) => setFrequency(e.target.value as typeof frequency)} className="h-11 rounded-full bg-surface px-3 text-sm">
          <option value="immediate">Each new paper</option>
          <option value="weekly">Weekly digest</option>
          <option value="monthly">Monthly digest</option>
        </select>
        {/* honeypot — hidden from people, bots fill it */}
        <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 opacity-0" />
        <button type="submit" disabled={pending} className="h-11 rounded-full bg-ink px-5 text-sm font-bold text-white disabled:opacity-60">{pending ? "…" : "Subscribe"}</button>
      </div>
      {msg ? (
        <p role="status" className={msg.ok ? "mt-2 text-xs text-teal-deep" : "mt-2 text-xs text-[#a3123a]"}>{msg.text}</p>
      ) : (
        <p className="mt-2 text-xs text-muted">Unsubscribe anytime with one click.</p>
      )}
    </form>
  );
}
