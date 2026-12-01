"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { unsubscribeAction } from "@/lib/automation/actions";

export function UnsubscribeForm({ kind, token }: { kind: string; token: string }) {
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  if (result)
    return (
      <div className="mt-6">
        <p role="status" className={result.ok ? "rounded-[16px] bg-aqua px-4 py-3 text-sm" : "rounded-[16px] bg-pink px-4 py-3 text-sm"}>{result.text}</p>
        <Link href="/account#notifications" className="mt-4 inline-block text-sm font-bold text-teal-deep underline underline-offset-2">Manage all email settings</Link>
      </div>
    );
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => start(async () => { const r = await unsubscribeAction(kind, token); setResult(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error }); })}
      className="mt-6 inline-flex h-12 items-center rounded-full bg-ink px-6 text-sm font-bold text-white disabled:opacity-60"
    >
      {pending ? "Unsubscribing…" : "Unsubscribe"}
    </button>
  );
}
