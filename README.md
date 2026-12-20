# Atoll Commons Operations

A private, server-backed operations workspace based on the supplied Atoll Commons screen-flow baseline and navy/teal project-workspace reference.

## Working features

- Dashboard, tasks, projects, activities, governance, finance, obligations, calendar, reports, submissions, rules, access and audit views.
- Sample and organization workspaces saved separately in Supabase Postgres (or local SQLite for offline development). Switching preserves both sets of records.
- Supabase sign-in with an owner/member allowlist, server-side role and project/report scope checks, separately recorded governance authority.
- Small milestones with Active and Completed views. Reviewer-only acceptance, structured or uploaded evidence, immutable acceptance cycles, original deadlines and distinct submission/review timestamps.
- Evidence stored in a private Supabase Storage bucket with SHA-256 checksums and authorized downloads.
- Project budget threshold and committee-event deadline calculations. Rule versions and explicit deadline decisions retain prior values.
- Meetings and quorum checks; approved minutes and resolutions lock on finalization.
- Financial registers, linked funding entries, evidence-gated reconciliation, member and asset lifecycle records.
- Expense log with who paid (organization funds or a named person) and whether they are owed a reimbursement. Reimbursements are recorded with date and payment reference and settle the amount owed without counting a second expense.
- Expense claims: anyone with a login can claim back money they spent, with a receipt, or submit a claim on behalf of a colleague or member who paid (they are the one repaid; the submitter is recorded and cannot review it). Receipts and other images and PDFs open in an in-app preview. The Treasurer approves (possibly a lower amount, with a note) or declines with a reason, never for their own claim. Approval records the owed expense in Finance; the claimant follows it until repaid.
- Direct Telegram messages: write a message and send it to workspace users who connected Telegram (profile menu → Message people on Telegram, or Users & access). Delivered messages are kept in the audit log.
- Dues plans: set what is charged, in MVR or USD, monthly, quarterly or yearly, to all members, ExCo seat holders only or named members, from an effective month, with the decision reference. Changing a plan starts a new version and keeps the old amount for earlier months; balances are always worked out from the plans and recorded payments.
- Signing on someone's behalf: a person can let another user sign resolutions for them for a period or with no end date. Every signature made this way is shown as signed on their behalf, on the record and on the certificate.
- Meetings and calendar: schedule meetings with required and optional attendees, an agenda, a place and/or an online link; attendees reply Yes, Maybe or No, in the app or straight from the Telegram invitation when the organiser chooses to send it there, with Telegram reminders at chosen times. The Calendar page shows meetings with task, project, compliance, report and dues deadlines in a month grid and agenda. Each person can subscribe from Apple Calendar, Google Calendar or Outlook with a private link that shows only what they can see in the app, and can revoke it.
- Report validation, approval gates, locked source snapshots, retained ZIP review packages, manual submission proof and authority-response history.
- ZIP packages include printable HTML, CSV finance schedules, JSON source snapshots, supporting evidence and a checksum manifest. Public membership summaries omit personal identifiers.
- Optimistic concurrency checks and bounded operation-id deduplication prevent stale overwrites and repeated normal record actions.
- Responsive interface and `dir="auto"` text entry for mixed English/Dhivehi content.
- Board resolutions drafted on an uploaded letterhead, sent as a locked SHA-256-fingerprinted PDF, signed in-app (drawn or typed, sequential or parallel) by authenticated signatories, and completed with the signatures stamped onto the sent PDF plus a certificate of completion. See [docs/resolutions-and-mcp.md](docs/resolutions-and-mcp.md).
- Optional MCP server for ChatGPT at `/api/mcp` with built-in OAuth 2.1. Each person connects with their own sign-in and sees only what their role allows in the app.

## Railway deployment

Prepared for **https://ops.atollcommons.org**. Follow [DEPLOYMENT-RAILWAY.md](DEPLOYMENT-RAILWAY.md) for the Supabase connection, administrator account, sign-in delivery, DNS, deployment, and recovery steps.

Pushes to `main` deploy the root Dockerfile as a standalone Node server. Railway supplies the port and checks `/api/health`. Startup validates configuration, Supabase tables and the private evidence bucket. The [Railway infrastructure definition](.railway/railway.ts) is applied separately from application deployments. Supabase mode requires no Railway data volume. Apply database migrations from `supabase/migrations/` separately from app startup. The [SQLite adapter](DEPLOYMENT-SQLITE.md) remains available for local development.

## Authentication and access

Supabase Auth validates sign-in; server cookies are HttpOnly, SameSite=Lax and Secure on HTTPS. The app verifies the user, signed claims, active Supabase session, current email allowlist, and pinned account identity. Deleted users, revoked sessions, removed memberships, anonymous users, and self-edited profile claims cannot grant app access. The auth proxy refreshes cookies; authenticated responses are not cached. Mutation endpoints check the configured origin and request size.

App tables have RLS enabled and no public/client grants. Only the server credential can access complete snapshots and transaction functions. API routes enforce roles and project/report scopes before returning records or downloading evidence. Keep `SUPABASE_SECRET_KEY` server-only. A publishable key or ordinary authenticated Supabase user cannot read these tables or storage objects directly.

Only the configured initial owner may create a workspace. Membership assignments let colleagues sign in with their assigned email; assigning access does not send an email. Formal governance authority is recorded separately. Sample mode lets the system owner explicitly simulate named reviewers.

Members can sign in with a password or an email link. Use **Set or reset password** to verify the account by email and save a password with Supabase Auth. The form supports password managers such as Apple Passwords. Select **Keep me signed in on this device** only on trusted devices. Leave it unchecked for browser session cookies and always sign out on shared devices.

Email links use PKCE and exact callback URLs. Open the link in the browser that requested it. Supabase's default email delivery is limited to project team members. Configure custom SMTP before onboarding colleagues. Google through Supabase can be enabled after configuring its OAuth provider.

## Release scope

This is a working pilot, not completion of all first-release acceptance criteria in the source specification. These capabilities remain unimplemented or unactivated:

- Automated checkpoint scheduling, delivery/retry queues, email reminders, policy-driven reassignment, takeover access changes, successor confirmation and full outage/recovery handling.
- App-specific MFA enrollment/recovery and time-limited auditor access. Account security is provided by the configured Supabase sign-in provider.
- Official bilingual Registrar/MIRA DOCX/PDF/XLSX templates, signature collection, and validated filing-ready document layouts. Current packages support review, printing and data export.
- Bulk opening-record imports, complete multi-step onboarding, and formal project change/budget notification packages.
- Independent approval of rule proposals and automatic recalculation of all affected obligations. Rule review creates a version; existing deadlines require explicit decisions.

Proposed continuity defaults remain inactive. Live project launch is blocked until its formally approved continuity configuration is implemented. This prevents the pilot from claiming the unapproved policy is operational. Government and MIRA filing is always manual.

Legal thresholds and sample dates are configurations from the user-supplied baseline, not independently validated legal advice. The UI marks initial source reviews as pending. Annual sample deadlines require confirmation.

## Development and validation

- `npm ci`
- Create `.env.local` using the local-development example in `.env.example`.
- `npm run dev` — interactive local preview; development sign-in cannot run in production.
- `npm run db:generate` — generate a local SQLite migration after editing `db/schema.ts`; cloud migrations are in `supabase/migrations/`.
- `npm run check` — type checks.
- `npm test` — domain, export, storage and deployment configuration tests.
- `npm run build` — standalone Node artifact at `dist/standalone`.
- `npm run test:railway` — production-artifact checks in disposable SQLite storage.
- `npm run test:supabase` — opt-in checks against the explicitly configured Supabase project with temporary test users/records and cleanup.
- `npm start` — production startup; requires the selected backend’s deployment variables.

See the deployment guide for backup, restore, and non-destructive import of original pilot records. Local data, backups and secrets are excluded from source and container build context.

Milestone popup browser checks passed for active/completed records, evidence expansion, nested review-form cancellation, close-button and Escape behavior. The Railway adapter is tested separately through its built server. Real member email delivery, optional Google sign-in, and Railway/DNS deployment require their final service configuration.

The remote MCP connector (`MCP_ENABLED=true`) is documented in [docs/resolutions-and-mcp.md](docs/resolutions-and-mcp.md). Apply `supabase/migrations/20261219120000_mcp_oauth.sql` before enabling it.

The WebMCP surface exposes `list_projects`, `open_milestone`, and `create_project` through the same application state and authenticated server actions. Registration is feature-detected; this integration is not claimed independently verified.
