/**
 * Transactional email templates — pure functions (no I/O), unit-tested.
 * Every value from users (titles, names, notes) is HTML-escaped. Layout uses tables +
 * inline styles for email clients; colours follow the site tokens.
 */
import { journal } from "@/config/journal";

export type Email = { subject: string; html: string; text: string };

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
/** Subjects are plain text: strip line breaks, keep them short. */
const subj = (s: string) => clip(s.replace(/\s+/g, " ").trim(), 180);

type Block = { kind: "p"; text: string } | { kind: "quote"; label: string; text: string } | { kind: "meta"; rows: [string, string][] };
type Layout = { preheader: string; heading: string; blocks: Block[]; cta?: { label: string; url: string }; footer?: string; siteUrl: string };

function render({ preheader, heading, blocks, cta, footer, siteUrl }: Layout): { html: string; text: string } {
  const body = blocks
    .map((b) => {
      if (b.kind === "p") return `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#3B4442">${esc(b.text).replace(/\n/g, "<br>")}</p>`;
      if (b.kind === "quote")
        return `<div style="margin:0 0 16px;padding:14px 16px;border-radius:14px;background:#F3F5F2"><div style="font:600 11px/1.4 'JetBrains Mono',ui-monospace,monospace;letter-spacing:.06em;text-transform:uppercase;color:#56605D">${esc(b.label)}</div><div style="margin-top:6px;font-size:15px;line-height:1.6;color:#141A19">${esc(b.text).replace(/\n/g, "<br>")}</div></div>`;
      return `<table role="presentation" style="margin:0 0 16px;border-collapse:collapse;font-size:14px">${b.rows.map(([k, v]) => `<tr><td style="padding:3px 16px 3px 0;color:#56605D;vertical-align:top">${esc(k)}</td><td style="padding:3px 0;color:#141A19">${esc(v)}</td></tr>`).join("")}</table>`;
    })
    .join("");
  const button = cta
    ? `<table role="presentation" style="margin:8px 0 20px"><tr><td style="border-radius:999px;background:#141A19"><a href="${esc(cta.url)}" style="display:inline-block;padding:13px 22px;font-size:14px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:999px">${esc(cta.label)} &rarr;</a></td></tr></table>`
    : "";
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(heading)}</title></head>
<body style="margin:0;padding:0;background:#F3F5F2;font-family:Manrope,'Helvetica Neue',Arial,sans-serif;color:#141A19">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader)}</div>
<table role="presentation" width="100%" style="border-collapse:collapse;background:#F3F5F2"><tr><td align="center" style="padding:28px 14px">
<table role="presentation" width="100%" style="max-width:560px;border-collapse:collapse">
<tr><td style="padding:0 6px 16px"><a href="${esc(siteUrl)}" style="text-decoration:none;color:#141A19;font-size:18px;font-weight:800"><span style="display:inline-block;width:28px;height:28px;line-height:28px;border-radius:50%;background:#E9F5B8;text-align:center;font-size:14px;vertical-align:middle">&#9673;</span>&nbsp; ${esc(journal.name)}</a></td></tr>
<tr><td style="background:#FFFFFF;border-radius:28px;padding:32px 28px">
<h1 style="margin:0 0 18px;font-size:24px;line-height:1.2;font-weight:800;letter-spacing:-0.02em;color:#141A19">${esc(heading)}</h1>
${body}${button}
</td></tr>
<tr><td style="padding:18px 10px;font-size:12px;line-height:1.6;color:#56605D">${footer ? `${esc(footer)}<br>` : ""}${esc(journal.name)} · ${esc(journal.fullTitle)} · <a href="${esc(siteUrl)}" style="color:#0E6E62">${esc(siteUrl.replace(/^https?:\/\//, ""))}</a></td></tr>
</table></td></tr></table></body></html>`;
  const text = [
    heading,
    "",
    ...blocks.map((b) => (b.kind === "p" ? b.text : b.kind === "quote" ? `${b.label}:\n${b.text}` : b.rows.map(([k, v]) => `${k}: ${v}`).join("\n"))).flatMap((t) => [t, ""]),
    ...(cta ? [`${cta.label}: ${cta.url}`, ""] : []),
    ...(footer ? [footer, ""] : []),
    `— ${journal.name} · ${siteUrl}`,
  ].join("\n");
  return { html, text };
}

const prefsFooter = (siteUrl: string) => `You’re receiving this because of your notification settings. Change them at ${siteUrl}/account#notifications`;

// ── Authors ────────────────────────────────────────────────────────────────
export function submissionReceived(d: { name: string; title: string; ref: string; version: number; url: string; siteUrl: string }): Email {
  const resub = d.version > 1;
  return {
    subject: subj(`${resub ? "Revision received" : "Submission received"}: ${d.title}`),
    ...render({
      siteUrl: d.siteUrl,
      preheader: `We’ve received ${resub ? `version ${d.version} of ` : ""}your manuscript (${d.ref}).`,
      heading: resub ? "We’ve received your revision" : "We’ve received your submission",
      blocks: [
        { kind: "p", text: `Hi ${d.name}, thank you for submitting to ${journal.name}.` },
        { kind: "meta", rows: [["Title", d.title], ["Reference", d.ref], ...(resub ? ([["Version", String(d.version)]] as [string, string][]) : [])] },
        { kind: "p", text: "Our editors will check it first, then send it for peer review. You can follow every step on your dashboard — we’ll also email you when there’s a decision." },
      ],
      cta: { label: "Track your submission", url: d.url },
    }),
  };
}

export type Decision = "accept" | "revise" | "decline";
export function decisionMade(d: { name: string; title: string; ref: string; decision: Decision; note: string | null; hasReviews: boolean; url: string; siteUrl: string }): Email {
  const copy = {
    accept: { subject: "Accepted", heading: "Your manuscript has been accepted", line: "Congratulations — the editors have accepted your manuscript for publication. We’ll let you know as soon as it’s published." },
    revise: { subject: "Revision requested", heading: "The editors have requested a revision", line: "The editors would like you to revise your manuscript before they decide. Start the revision from your dashboard; your next version is reviewed as a new round." },
    decline: { subject: "Decision", heading: "A decision on your manuscript", line: "Thank you for submitting. After careful consideration, the editors have decided not to publish this manuscript." },
  }[d.decision];
  return {
    subject: subj(`${copy.subject}: ${d.title}`),
    ...render({
      siteUrl: d.siteUrl,
      preheader: `${copy.subject} — ${d.ref}`,
      heading: copy.heading,
      blocks: [
        { kind: "p", text: `Hi ${d.name},` },
        { kind: "p", text: copy.line },
        { kind: "meta", rows: [["Title", d.title], ["Reference", d.ref]] },
        ...(d.note ? [{ kind: "quote", label: "Note from the editors", text: d.note } as Block] : []),
        ...(d.hasReviews ? [{ kind: "p", text: "The reviewers’ comments are on your submission page (reviewers stay anonymous)." } as Block] : []),
      ],
      cta: { label: d.decision === "revise" ? "Start your revision" : "View your submission", url: d.url },
    }),
  };
}

export function articlePublished(d: { name: string; title: string; paperNo: number; doi: string | null; url: string; siteUrl: string }): Email {
  return {
    subject: subj(`Published: ${d.title}`),
    ...render({
      siteUrl: d.siteUrl,
      preheader: `Your paper is live as paper ${d.paperNo}.`,
      heading: "Your paper is published",
      blocks: [
        { kind: "p", text: `Hi ${d.name}, your paper is now live. Its abstract is open to everyone and the full text is available to signed-in readers.` },
        { kind: "meta", rows: [["Title", d.title], ["Paper No.", String(d.paperNo)], ...(d.doi ? ([["DOI", d.doi]] as [string, string][]) : [])] },
        { kind: "p", text: "Share the link — readers can cite it, like it and join the discussion. If you spot an error later, request a correction from the article page." },
      ],
      cta: { label: "View your paper", url: d.url },
    }),
  };
}

// ── Reviewers (never include author identities) ───────────────────────────
export function reviewerAssigned(d: { name: string; title: string; due: string | null; url: string; doubleBlind: boolean; siteUrl: string }): Email {
  return {
    subject: subj(`Review invitation: ${d.title}`),
    ...render({
      siteUrl: d.siteUrl,
      preheader: d.due ? `Please review by ${d.due}.` : "A manuscript is waiting for your review.",
      heading: "You’ve been asked to review a manuscript",
      blocks: [
        { kind: "p", text: `Hi ${d.name}, the editors would value your review of this manuscript.` },
        { kind: "meta", rows: [["Title", d.title], ...(d.due ? ([["Due", d.due]] as [string, string][]) : [])] },
        { kind: "p", text: d.doubleBlind ? "Review is double-blind: author identities are hidden from you, and yours from the authors." : "Review is single-blind: you can see the authors; they won’t see who reviewed." },
      ],
      cta: { label: "Open the manuscript", url: d.url },
    }),
  };
}

// ── Editors ────────────────────────────────────────────────────────────────
export function editorNewSubmission(d: { title: string; ref: string; version: number; discipline: string | null; url: string; siteUrl: string }): Email {
  return {
    subject: subj(`${d.version > 1 ? `Revision (v${d.version})` : "New submission"}: ${d.ref}`),
    ...render({
      siteUrl: d.siteUrl,
      preheader: d.title,
      heading: d.version > 1 ? "A revised manuscript is in" : "New submission",
      blocks: [{ kind: "meta", rows: [["Title", d.title], ["Reference", d.ref], ["Discipline", d.discipline ?? "—"], ["Version", String(d.version)]] }],
      cta: { label: "Open in the editorial desk", url: d.url },
      footer: prefsFooter(d.siteUrl),
    }),
  };
}

export function editorReviewSubmitted(d: { title: string; ref: string; recommendation: string; url: string; siteUrl: string }): Email {
  return {
    subject: subj(`Review submitted: ${d.ref}`),
    ...render({
      siteUrl: d.siteUrl,
      preheader: `Recommendation: ${d.recommendation}`,
      heading: "A review has been submitted",
      blocks: [{ kind: "meta", rows: [["Title", d.title], ["Reference", d.ref], ["Recommendation", d.recommendation]] }],
      cta: { label: "Read the review", url: d.url },
      footer: prefsFooter(d.siteUrl),
    }),
  };
}

export function editorChangeRequest(d: { title: string; paperNo: number; type: "correction" | "withdrawal"; reason: string; url: string; siteUrl: string }): Email {
  return {
    subject: subj(`${d.type === "withdrawal" ? "Withdrawal" : "Correction"} request: paper ${d.paperNo}`),
    ...render({
      siteUrl: d.siteUrl,
      preheader: d.title,
      heading: `New ${d.type} request`,
      blocks: [
        { kind: "meta", rows: [["Paper", `${d.paperNo} — ${d.title}`]] },
        { kind: "quote", label: "Reason", text: clip(d.reason, 1500) },
      ],
      cta: { label: "Review the request", url: d.url },
      footer: prefsFooter(d.siteUrl),
    }),
  };
}

// ── Change requests (requester) ───────────────────────────────────────────
export function changeRequestDecided(d: { name: string; title: string; type: "correction" | "withdrawal"; outcome: "approved" | "declined" | "withdrawn" | "corrected"; note: string | null; url: string; siteUrl: string }): Email {
  const copy = {
    approved: ["Correction approved", "The editors approved your correction and are preparing the corrected version. We’ll email you when it’s published."],
    corrected: ["Correction published", "The corrected version is now live. The earlier version stays readable in the paper’s version history."],
    withdrawn: ["Paper withdrawn", "Your paper has been withdrawn as requested. Its record stays online with the editors’ notice."],
    declined: ["Request declined", `The editors decided not to make this ${d.type}.`],
  }[d.outcome] as [string, string];
  return {
    subject: subj(`${copy[0]}: ${d.title}`),
    ...render({
      siteUrl: d.siteUrl,
      preheader: copy[1],
      heading: copy[0],
      blocks: [{ kind: "p", text: `Hi ${d.name}, ${copy[1].charAt(0).toLowerCase()}${copy[1].slice(1)}` }, { kind: "meta", rows: [["Paper", d.title]] }, ...(d.note ? [{ kind: "quote", label: "Note from the editors", text: d.note } as Block] : [])],
      cta: { label: "View the paper", url: d.url },
    }),
  };
}

// ── Discussion (optional; respects notify_comments) ───────────────────────
export function commentModerated(d: { name: string; title: string; approved: boolean; excerpt: string; note: string | null; url: string; siteUrl: string }): Email {
  return {
    subject: subj(d.approved ? `Your comment is live: ${d.title}` : `Your comment wasn’t published: ${d.title}`),
    ...render({
      siteUrl: d.siteUrl,
      preheader: d.approved ? "An editor approved your comment." : "An editor reviewed your comment.",
      heading: d.approved ? "Your comment is live" : "Your comment wasn’t published",
      blocks: [
        { kind: "p", text: d.approved ? `Hi ${d.name}, an editor approved your comment on “${d.title}”. It’s now visible to everyone.` : `Hi ${d.name}, an editor reviewed your comment on “${d.title}” and didn’t publish it.` },
        { kind: "quote", label: "Your comment", text: clip(d.excerpt, 400) },
        ...(d.note ? [{ kind: "quote", label: "Note from the editors", text: d.note } as Block] : []),
      ],
      cta: { label: "Go to the discussion", url: d.url },
      footer: prefsFooter(d.siteUrl),
    }),
  };
}

export function commentReply(d: { name: string; replier: string; title: string; excerpt: string; url: string; siteUrl: string }): Email {
  return {
    subject: subj(`${d.replier} replied to your comment`),
    ...render({
      siteUrl: d.siteUrl,
      preheader: clip(d.excerpt, 120),
      heading: `${d.replier} replied to you`,
      blocks: [{ kind: "p", text: `Hi ${d.name}, there’s a new reply to your comment on “${d.title}”.` }, { kind: "quote", label: "Reply", text: clip(d.excerpt, 600) }],
      cta: { label: "Read the reply", url: d.url },
      footer: prefsFooter(d.siteUrl),
    }),
  };
}
