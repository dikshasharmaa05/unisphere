import { describe, expect, it } from "vitest";
import * as T from "./templates";

const site = "https://journal.example";

describe("email templates", () => {
  it("escapes user content in html (title, name, notes)", () => {
    const e = T.decisionMade({ name: "<b>Eve</b>", title: `A "study" <script>alert(1)</script>`, ref: "U-1", decision: "revise", note: "Fix <i>this</i> & that", hasReviews: true, url: `${site}/x?a=1&b=2`, siteUrl: site });
    expect(e.html).not.toContain("<script>");
    expect(e.html).not.toContain("<b>Eve</b>");
    expect(e.html).toContain("&lt;script&gt;");
    expect(e.html).toContain("Fix &lt;i&gt;this&lt;/i&gt; &amp; that");
    expect(e.html).toContain('href="https://journal.example/x?a=1&amp;b=2"');
    expect(e.text).toContain("Fix <i>this</i> & that"); // plain text keeps it readable
  });
  it("subjects are single-line and bounded", () => {
    const e = T.submissionReceived({ name: "A", title: `Line one\nline two ${"x".repeat(400)}`, ref: "U-2", version: 1, url: site, siteUrl: site });
    expect(e.subject).not.toMatch(/\n/);
    expect(e.subject.length).toBeLessThanOrEqual(180);
    expect(e.subject.startsWith("Submission received: Line one line two")).toBe(true);
  });
  it("revision wording for v2+", () => {
    expect(T.submissionReceived({ name: "A", title: "T", ref: "U-3", version: 2, url: site, siteUrl: site }).subject).toBe("Revision received: T");
    expect(T.editorNewSubmission({ title: "T", ref: "U-3", version: 2, discipline: null, url: site, siteUrl: site }).subject).toBe("Revision (v2): U-3");
  });
  it("decision copy per outcome", () => {
    const base = { name: "A", title: "T", ref: "U", note: null, hasReviews: false, url: site, siteUrl: site };
    expect(T.decisionMade({ ...base, decision: "accept" }).subject).toBe("Accepted: T");
    expect(T.decisionMade({ ...base, decision: "decline" }).html).not.toContain("Note from the editors");
    expect(T.decisionMade({ ...base, decision: "revise" }).text).toContain("Start your revision: https://journal.example");
  });
  it("reviewer email never mentions authors and states the review model", () => {
    const e = T.reviewerAssigned({ name: "Rob", title: "T", due: "1 Jan 2027", url: site, doubleBlind: true, siteUrl: site });
    expect(e.text).toContain("double-blind");
    expect(e.text.toLowerCase()).not.toContain("author:");
  });
  it("optional emails link to notification settings", () => {
    const e = T.commentReply({ name: "A", replier: "B", title: "T", excerpt: "hi", url: site, siteUrl: site });
    expect(e.text).toContain(`${site}/account#notifications`);
  });
  it("change-request outcomes", () => {
    const base = { name: "A", title: "T", type: "correction" as const, note: "n", url: site, siteUrl: site };
    expect(T.changeRequestDecided({ ...base, outcome: "corrected" }).subject).toBe("Correction published: T");
    expect(T.changeRequestDecided({ ...base, type: "withdrawal", outcome: "withdrawn" }).subject).toBe("Paper withdrawn: T");
    expect(T.changeRequestDecided({ ...base, outcome: "declined" }).text).toContain("decided not to make this correction");
  });
});

describe("automation templates", () => {
  const unsub = { url: `${site}/unsubscribe?t=abc`, label: "Unsubscribe from the newsletter" };
  it("bulk emails carry a visible unsubscribe link (html + text)", () => {
    const e = T.campaignEmail({ subject: "Call for papers", body: "Para one.\n\nPara <b>two</b>.", cta: { label: "Submit", url: `${site}/submit` }, siteUrl: site, unsubscribe: unsub });
    expect(e.html).toContain(`href="${site}/unsubscribe?t=abc"`);
    expect(e.text).toContain(`Unsubscribe from the newsletter: ${site}/unsubscribe?t=abc`);
    expect(e.html).toContain("Para &lt;b&gt;two&lt;/b&gt;.");
    expect((e.html.match(/<p /g) ?? []).length).toBeGreaterThanOrEqual(2);
  });
  it("digest counts and lists papers", () => {
    const paper = { title: "T1", url: `${site}/articles/t1`, authors: "A. B", discipline: "Engineering", abstract: "x" };
    const e = T.digest({ period: "weekly", papers: [paper, { ...paper, title: "T2" }], siteUrl: site, unsubscribe: unsub });
    expect(e.subject).toBe("This week in Unisphere: 2 new papers");
    expect(e.text).toContain("T2");
  });
  it("reviewer reminder wording before vs overdue", () => {
    const base = { name: "Rex", title: "T", due: "2027-01-10T00:00:00Z", url: site, siteUrl: site };
    expect(T.reviewerReminder({ ...base, overdue: false }).subject).toBe("Review due 10 January 2027: T");
    expect(T.reviewerReminder({ ...base, overdue: true }).subject).toBe("Overdue review: T");
  });
  it("confirmation email has no unsubscribe (not subscribed yet)", () => {
    const e = T.newsletterConfirm({ confirmUrl: `${site}/newsletter/confirm?t=x`, siteUrl: site });
    expect(e.text).toContain("Confirm subscription: https://journal.example/newsletter/confirm?t=x");
    expect(e.text).not.toContain("Unsubscribe");
  });
});
