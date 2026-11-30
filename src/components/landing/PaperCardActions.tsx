"use client";

import { useState, useTransition } from "react";
import { Icon } from "@/components/ui/Icon";
import { IconButton, IconLink } from "@/components/ui/IconButton";
import { Popover } from "@/components/ui/Popover";
import { useAuthModal } from "@/components/auth/AuthModal";
import { toggleLikeAction } from "@/lib/articles/actions";
import { cn } from "@/lib/cn";

/**
 * Like · Share · Open. Signed out → Like opens the sign-in pop-up. Signed in → likes the paper
 * (real papers only; sample cards shown before anything is published have no like button).
 */
export function PaperCardActions({ href, title, articleId, liked: initialLiked = false, signedIn = false }: { href: string; title: string; articleId?: string; liked?: boolean; signedIn?: boolean }) {
  const { openAuth } = useAuthModal();
  const [liked, setLiked] = useState(initialLiked);
  const [pending, start] = useTransition();
  const real = href.startsWith("/articles/");
  return (
    <div className="flex gap-1.5">
      {!signedIn ? (
        <IconButton icon="heart" label={`Like “${title}”`} tone="soft" onClick={() => openAuth("signin", real ? href : undefined)} />
      ) : articleId ? (
        <IconButton
          icon="heart"
          label={liked ? `Unlike “${title}”` : `Like “${title}”`}
          aria-pressed={liked}
          tone="soft"
          disabled={pending}
          className={cn(liked && "bg-pink text-[#a3123a] hover:bg-pink [&_svg]:fill-current")}
          onClick={() => {
            const next = !liked;
            setLiked(next);
            start(async () => {
              const r = await toggleLikeAction(articleId, href.replace("/articles/", ""));
              if (!r.ok) setLiked(!next);
            });
          }}
        />
      ) : null}
      <SharePopover href={href} title={title} />
      <IconLink href={href} icon="arrowUpRight" label={`Open “${title}”`} tone="ink" />
    </div>
  );
}

export function SharePopover({ href, title, wide = false }: { href: string; title: string; wide?: boolean }) {
  const [copied, setCopied] = useState(false);
  const absolute = () => (typeof window === "undefined" ? href : new URL(href, window.location.origin).toString());

  return (
    <Popover
      triggerLabel={`Share “${title}”`}
      triggerClassName={
        wide
          ? "flex min-h-12 w-full items-center gap-2.5 rounded-full bg-bg px-4 text-sm font-bold text-ink transition-colors hover:bg-line aria-expanded:bg-line"
          : "inline-flex size-11 items-center justify-center rounded-full bg-bg text-ink transition-colors hover:bg-line aria-expanded:bg-line"
      }
      trigger={
        wide ? (
          <>
            <Icon name="share" size={16} />
            <span aria-hidden="true">Share</span>
          </>
        ) : (
          <Icon name="share" />
        )
      }
      side={wide ? "bottom" : "top"}
    >
      {(close) => (
        <div className="flex flex-col gap-1">
          <p className="px-2 pb-1 pt-0.5 text-[13px] font-bold">Share this paper</p>
          <button
            type="button"
            className="flex min-h-11 items-center gap-3 rounded-2xl px-3 text-left text-sm font-semibold hover:bg-bg"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(absolute());
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              } catch {
                /* clipboard blocked — user can still use the links below */
              }
            }}
          >
            <Icon name={copied ? "check" : "link"} />
            <span aria-live="polite">{copied ? "Link copied" : "Copy link"}</span>
          </button>
          <a
            className="flex min-h-11 items-center gap-3 rounded-2xl px-3 text-sm font-semibold hover:bg-bg"
            href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(absolute())}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={close}
          >
            <Icon name="arrowUpRight" /> LinkedIn
          </a>
          <a
            className="flex min-h-11 items-center gap-3 rounded-2xl px-3 text-sm font-semibold hover:bg-bg"
            href={`https://x.com/intent/post?url=${encodeURIComponent(absolute())}&text=${encodeURIComponent(title)}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={close}
          >
            <Icon name="arrowUpRight" /> X
          </a>
          <a
            className="flex min-h-11 items-center gap-3 rounded-2xl px-3 text-sm font-semibold hover:bg-bg"
            href={`mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(absolute())}`}
            onClick={close}
          >
            <Icon name="arrowUpRight" /> Email
          </a>
        </div>
      )}
    </Popover>
  );
}
