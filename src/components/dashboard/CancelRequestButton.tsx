"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { cancelChangeRequestAction } from "@/lib/changes/actions";

export function CancelRequestButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await cancelChangeRequestAction(id);
            setMsg(r.ok ? null : r.error);
            if (r.ok) router.refresh();
          })
        }
        className="min-h-11 rounded-full px-3 text-xs font-bold text-teal-deep underline underline-offset-2 disabled:opacity-60"
      >
        {pending ? "Cancelling…" : "Cancel request"}
      </button>
      {msg && (
        <span role="alert" className="text-xs text-[#a3123a]">
          {msg}
        </span>
      )}
    </span>
  );
}
