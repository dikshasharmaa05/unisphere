# Email (Resend)

Two kinds of email:

| Kind | Sent by | Examples |
|---|---|---|
| **Account emails** | Supabase Auth (SMTP) | Confirm sign-up, reset password |
| **Journal notifications** | The app (`src/lib/email/`) via the Resend API | Submission received, reviewer invitation, decision, published, comment approved / reply, change-request outcome, editor alerts |

Every notification is written to `email_outbox` first, then delivered. Editors can see
all of them — with a preview — in the editorial desk under **Email log**. Until Resend is
configured, notifications are only recorded there (status *Recorded (not sent)*); once it
is, they're delivered and failures can be retried from the log.

## Notifications

| Event | To | Optional? |
|---|---|---|
| Submission / revision received | Submitting author | always sent |
| New submission / revision | Editors & admins | `notify_editorial` |
| Reviewer assigned (title only — never author names) | Reviewer | always sent |
| Review submitted | Editors & admins | `notify_editorial` |
| Decision (accept / revise / decline, with the editor's note) | Submitting author | always sent |
| Paper published | Submitting author | always sent |
| Comment approved / not published (with note) | Commenter | `notify_comments` |
| Reply to your comment (once approved) | Parent commenter | `notify_comments` |
| New change request | Editors & admins | `notify_editorial` |
| Change request approved / declined / withdrawn / correction published | Requester | always sent |

Users manage the optional ones on **Account → Email notifications**. Each email is sent at
most once (dedupe key per event). Test addresses (`*.invalid`, `*.test`, `example.*`) are
never delivered. Emails are triggered after the action responds (`next/server` `after()`),
so a mail failure never breaks the action.

## Setting up Resend

1. Create an account at resend.com.
2. **Domains → Add domain**, e.g. `mail.your-journal.org` (a subdomain keeps your main
   domain's mail reputation separate). Add the DNS records Resend shows (SPF, DKIM, and
   optionally DMARC) at your DNS provider and wait until the domain shows **Verified**.
3. **API Keys → Create API key** with *Sending access* (restrict it to that domain).
4. In **Vercel → Settings → Environment Variables** (Production + Preview):
   - `RESEND_API_KEY` = the `re_…` key — mark it **Sensitive**
   - `EMAIL_FROM` = `Unisphere <no-reply@mail.your-journal.org>`
   Redeploy. `GET /api/health` then reports `"email": "configured"`.
5. Account emails: run once (or ask Claude to):
   ```bash
   RESEND_API_KEY=re_… EMAIL_FROM="Unisphere <no-reply@mail.your-journal.org>" SUPABASE_ACCESS_TOKEN=sbp_… node scripts/setup-auth-email.mjs
   ```
   This points Supabase Auth at `smtp.resend.com` and applies the branded templates in
   `supabase/templates/` (their links work across devices). Supabase's built-in mailer
   limits (a few emails per hour, team addresses only) no longer apply.
6. Set the journal's reply-to address: `editorialEmail` in `src/config/journal.ts`
   (replies to notifications go there; omitted while it's still a placeholder).

`EMAIL_DISABLED=true` turns delivery off (everything is still recorded).
