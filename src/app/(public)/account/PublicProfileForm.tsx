"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { updatePublicProfileAction } from "@/lib/auth/actions";

/** Bio + public author page switch. The page appears once you have a published paper (or a board seat). */
export function PublicProfileForm({ bio: initialBio, publicProfile, handle }: { bio: string; publicProfile: boolean; handle: string | null }) {
  const [bio, setBio] = useState(initialBio);
  const [on, setOn] = useState(publicProfile);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await updatePublicProfileAction({ bio, publicProfile: on });
          setMsg({ ok: r.ok, text: r.message });
        });
      }}
    >
      <label htmlFor="bio" className="text-[13px] font-bold">
        Short bio
      </label>
      <textarea
        id="bio"
        rows={4}
        maxLength={1500}
        value={bio}
        onChange={(e) => setBio(e.target.value)}
        placeholder="Your research interests, position and institution — shown on your author page and under your papers."
        className="w-full resize-y rounded-[16px] bg-bg px-4 py-3 text-sm outline-none focus:outline-2 focus:outline-teal-deep"
      />
      <span className="text-xs text-muted">{bio.length}/1500</span>
      <label className="flex min-h-11 cursor-pointer items-start gap-3 text-[13px]">
        <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} className="mt-0.5 size-[18px] shrink-0 accent-teal-deep" />
        <span>
          <span className="block font-bold">Show my public author page</span>
          <span className="text-muted">Lists your name, affiliation, ORCID iD, bio and published papers. It appears once you have a published paper. Your email is never shown.</span>
        </span>
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className="h-11 rounded-full bg-ink px-5 text-sm font-bold text-white disabled:opacity-60">
          {pending ? "Saving…" : "Save"}
        </button>
        {handle && on && (
          <Link href={`/authors/${handle}`} className="text-sm font-bold text-teal-deep underline underline-offset-2">
            View my page
          </Link>
        )}
        {msg && (
          <span role="status" className={msg.ok ? "text-xs text-teal-deep" : "text-xs text-[#a3123a]"}>
            {msg.text}
          </span>
        )}
      </div>
    </form>
  );
}
