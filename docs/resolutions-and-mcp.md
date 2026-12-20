# Board resolutions and the ChatGPT (MCP) connector

## Board resolutions

**Who can do what**

| Action | Who |
| --- | --- |
| Draft, edit, preview, send, void, resend; manage committees and letterheads | System owner, Compliance secretary, current ExCo seat holders |
| Read and sign | Each named signatory once the resolution is sent: workspace users from their own login, anyone else from the personal link emailed to them |
| See or reuse a saved signature | Only its owner |
| Download the sent/signed PDF | Managers, and the resolution's own signatories |
| Download signature images | Nobody (they are only used to stamp the PDF) |

**Flow**

1. *Letterheads* tab: upload a PDF letterhead (page 1 is drawn behind every page), or a PNG/JPEG used as a full page or a header band. Set the margins in mm.
2. *Committees* tab: create the Executive Committee (or any other committee) and add its members. *Import current officers* copies the officers from Governance → Committee, using the email from their login or member profile. Members can be workspace users or anyone with an email address.
3. *New resolution*:
   - Subject, the committee or body passing it, meeting or written resolution, WHEREAS recitals and RESOLVED clauses (one per line).
   - An optional details table ("Label: value" per line) and closing paragraphs, and an optional space for the official stamp.
   - Signatories: *Add everyone from a committee*, or pick or type people one by one, with an optional signing order. You can also start from a finalized meeting ("Prepare signed resolution") or a recorded ExCo decision.
4. *Preview PDF* renders a watermarked draft. *Send for signature* renders the final PDF, stores it privately, records its SHA-256 and locks the wording.
5. Signatories see it under *Resolutions → Awaiting my signature*, and are emailed a link when production email is configured. They draw or type a signature (or use their saved one) and confirm consent, or they decline with a reason.
   - **Outside signatories** (no workspace login) are emailed a personal link to `/sign/…`. It shows only that resolution and lets them sign or decline without an account.
   - The link works for 30 days from when their turn starts. *Resend link* replaces it, and the old link stops working. After signing, the same link lets them download the completed copy.
   - The link is an HMAC of the resolution, the signer and a random nonce. Only the nonce is stored, and it is never sent to any browser (managers included). The emailed payload is deleted from the outbox once the provider accepts it.
   - Sending to outside signatories requires email delivery (`MAIL_ENABLED`). In local development without email, the links are printed to the server console.
   - Set `SIGNING_LINK_SECRET` (32+ random characters). Without it, a key derived from `SUPABASE_SECRET_KEY` is used, and rotating that key invalidates links already sent.
6. After the last signature, the signatures are stamped onto the **exact sent PDF**, and a certificate of completion is appended. The certificate contains the sent-document hash, each signer's account, time, IP and device, the signature-image hashes and the event history. Both PDFs stay in the evidence store and are included in backups.

**Signing on someone's behalf.** From the profile menu → *Signing on my behalf*, anyone can let another workspace user sign resolutions for them, for a set period or with no end date, and end it at any time. While it is active the delegate sees the resolution under *Awaiting my signature*, signs with their own signature and consent, and the signer card and the certificate of completion both say "Signed on behalf of X by Y" with the delegation's dates. The delegate, the person who gave it and the System owner can end a delegation. Outside signatories (email links) cannot delegate.

**Limits:** the PDF uses standard Latin fonts, so Dhivehi (Thaana) text is rejected when you save a draft. Put Dhivehi wording on the letterhead or attach it. The certificate records an electronic signature process. It does not establish that a meeting, quorum or other procedure was valid, and it is not legal advice on electronic-signature validity.

## Connecting ChatGPT (MCP)

The app is an MCP server at `https://<APP_URL>/api/mcp` with its own OAuth 2.1 authorization server. It supports discovery (RFC 9728/8414), dynamic client registration, PKCE S256, rotating refresh tokens and revocation.

**Enable**

1. Apply `supabase/migrations/20261219120000_mcp_oauth.sql`. SQLite development applies `drizzle/0002_mcp_oauth.sql` automatically.
2. Set `MCP_ENABLED=true`. Optionally set `MCP_ALLOWED_REDIRECT_HOSTS` (default `chatgpt.com,chat.openai.com`). Registration rejects every other redirect host, which prevents look-alike "connectors" phishing for consent.
3. In ChatGPT, open *Settings → Apps & Connectors → Advanced* and enable developer mode. Then create a connector with URL `https://ops.atollcommons.org/api/mcp` and authentication *OAuth*.
4. Each person connects with **their own** sign-in and approves the consent screen.

**Access guarantees**

- Every MCP request rebuilds the person's normal session. It then returns only the output of the same `projectWorkspace` permission projection the web app uses, so a token can never see more than its owner sees in the app.
- Access is rechecked on every request. Disabling someone, removing their membership, deleting or banning their Supabase user, or re-creating the account under the same email cuts the connection off immediately.
- Read-only by default. The optional "act for you" consent (`ops.write`) allows every action the person's own role allows in the app: drafting and revising, sending for signature, voiding, reminding or replacing a signatory, signing or declining, and every other workspace action (`workspace_action`). Each one runs through the same rules as the app, so a role that cannot do something in the app cannot do it here either. The audit log and resolution history show them as "… (via ChatGPT)".
- Signing needs the person's own turn to sign and an explicit `confirm: true` from the conversation. It uses their saved signature or their typed name. The certificate records the channel as "connected app authorized by this signed-in account".
- A fully signed resolution is never voided or deleted. `supersede_resolution` (and *Mark superseded* in the app) marks it Superseded with a reason and, optionally, the resolution that replaces it. The signed PDF and certificate stay unchanged.
- `notify_people` sends a "please take a look" request about one record to named workspace users: an email update (when update emails are on) and a Telegram alert for people who turned Telegram on. It carries only the type of record and a link, never free text, titles or amounts. It reaches only people who can already see the record, skips General members, disabled accounts and outside signatories, and will not ask the same person about the same record twice in six hours.
- The system owner can also add users and change roles (`manage_user_access`, the same rules as Users & access) and switch between sample and organization records (`switch_workspace`, with confirmation). `list_users` shows logins to full-access roles. `describe_action` explains the fields for each `workspace_action` type. Files cannot be uploaded through the connector; actions can use files already in the app.
- A writing connection always lists every tool, because ChatGPT keeps a copy of the list from when the connector was added or refreshed. Whether the person's role allows a tool, and whether it is their turn to sign, is checked on every call. `whoami` reports the deployed version (`server.version`, the first 7 characters of the commit) and `actionsAllowedForYourRole`. After a deploy that adds tools, refresh the connector in ChatGPT (*Settings → Apps & Connectors → the connector → Refresh*), or remove and add it again, then start a new chat.
- Tokens are stored only as SHA-256 hashes. Access tokens last 30 minutes. Refresh tokens last 30 days, rotate on use, and replaying an old one revokes the whole grant.
- People can see and disconnect their apps at `/account/connections`.

**Tools:** `whoami`, `workspace_overview`, `search`, `fetch`, `list_records`, `get_record`, `list_signatories`, `draft_board_resolution`, `create_project_proposal`, `send_resolution_for_signature`, `void_resolution`, `supersede_resolution`, `sign_resolution`, `decline_resolution`, `remind_signatory`, `replace_signatory`, `notify_people`, `workspace_action`, `describe_action`, `list_users`, `manage_user_access`, `switch_workspace`, `log_expense`, `submit_expense_claim`, `review_expense_claim`, `send_telegram_message`. Through `workspace_action`: `dues_plan_create`, `dues_plan_change`, `dues_plan_end`, `signing_delegation_create`, `signing_delegation_end`, `meeting_schedule`, `meeting_update`, `meeting_cancel`, `meeting_rsvp`. `sign_resolution` takes an optional `signerId` to sign for someone who delegated to you.

OAuth tables are not part of `npm run backup`. After a restore, people simply reconnect.
