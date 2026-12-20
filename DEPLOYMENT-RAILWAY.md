# Atoll Commons Operations: Railway + Supabase

App address: **https://ops.atollcommons.org**.
Supabase project: **Atoll Commons Operations** (`ptltikcttzlpcesczcve`, Tokyo).
Repository: https://github.com/shareef301/Atoll-Commons-Operations.

Railway runs the Node application. Supabase provides Postgres, private evidence storage, and authentication. The application remains an operations pilot with the limits described in `README.md`.

## Configured in Supabase

- `ops_workspaces`, `ops_memberships`, and `ops_identities` tables, with RLS and no client/public table access.
- Server-only transaction functions for initialization, revisions, workspace switching, access assignments, identity binding, session checks, and backup/restore.
- Private `operations-evidence` bucket. The app accepts individual uploads up to 10 MB and generated review packages up to 30 MB.
- Site URL: `https://ops.atollcommons.org`.
- Exact callbacks: `https://ops.atollcommons.org/auth/callback` and `http://localhost:3000/auth/callback`.
- Migration SQL is versioned in `supabase/migrations/`; apply future migrations deliberately before the corresponding application release. App startup checks connectivity and does not silently migrate a production database.

Application memberships and scope checks are enforced by the server. Supabase dashboard collaborators are separate from app users. Adding an app membership does not send an invitation email or grant access to the Supabase dashboard.

## Application and infrastructure updates

The production service `Atoll-Commons-Operations` follows `main`. A GitHub push deploys the root `Dockerfile`. Railway checks `/api/health` for up to 120 seconds before routing traffic to the release. The service runs one replica in `us-west2` and retries failed starts up to five times. The custom domain routes to port 8080.

[.railway/railway.ts](.railway/railway.ts) describes the production project. Keep the service's Config File path empty. Railway stores all runtime variables separately, including Supabase credentials. The definition leaves them unmanaged.

Application pushes do not apply infrastructure edits. For infrastructure changes, run `npm ci`, link the Railway CLI to **Atoll Commons Operations** in **production**, and run `railway config plan`. Review the intended changes, especially any resource removals. Use `railway config apply` to apply the reviewed configuration and run the plan again to check for differences. See [Railway Infrastructure as Code](https://docs.railway.com/infrastructure-as-code).

## Railway variables

Keep these runtime variables on the existing Railway service.

| Variable | Value |
| --- | --- |
| `APP_URL` | `https://ops.atollcommons.org` |
| `STORAGE_BACKEND` | `supabase` |
| `AUTH_MODE` | `supabase` |
| `SUPABASE_URL` | `https://ptltikcttzlpcesczcve.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | Project's publishable key |
| `SUPABASE_SECRET_KEY` | Project's server secret key |
| `OWNER_EMAIL` | Exact email of the initial administrator |
| `TELEGRAM_ENABLED`, `TELEGRAM_BOT_TOKEN` | Optional. Opt-in Telegram alerts; see [docs/telegram-alerts.md](docs/telegram-alerts.md) |

Keep the secret key in Railway runtime variables. Never put it in `NEXT_PUBLIC_*`, `VITE_*`, build arguments, Git, screenshots, or chat. A legacy `service_role` key is supported for compatibility; prefer the current `sb_secret_` key type for deployment.

The Docker image sets `NODE_ENV=production` and `HOST=0.0.0.0`; Railway provides `PORT`. No Railway volume or `DATA_DIR` is needed in Supabase mode. Keep the existing one-replica setting initially. `/api/health` checks both the database and the private evidence bucket.

## Sign-in and first administrator

Set `OWNER_EMAIL` before starting the app. The first successful sign-in for this address creates a clearly marked sample workspace. Use **Organization & settings → Workspace records → Open organization records** for real records. Configure the organization's actual registration details before relying on generated deadlines.

For a first visit, choose **Email link** or [Set or reset password](https://ops.atollcommons.org/account/password). Open the link in the same browser that requested it so Supabase can verify the PKCE challenge. Password setup requires email verification within the past ten minutes. Choose a unique password of at least 15 characters and up to 72 bytes. Supabase Auth manages the password. Email links remain available for sign-in and recovery.

Select **Keep me signed in on this device** on a trusted device to persist the session across browser restarts. Otherwise the app uses session cookies. Some browsers restore these when restoring tabs, so always sign out on shared devices. The app limits password attempts per email on each server instance. Keep Supabase Auth rate limits enabled.

Supabase's built-in SMTP is limited to project team members and a small rate limit. Configure **Authentication → Emails → SMTP Settings** with your mail provider before onboarding other app users. Your email service supplies SMTP credentials and a verified sender. See [Supabase SMTP setup](https://supabase.com/docs/guides/auth/auth-smtp).

For Microsoft sign-in, follow the [Atoll Commons Microsoft setup guide](docs/microsoft-sign-in.md). The sign-in page checks the Supabase Azure provider setting automatically. The Entra client secret belongs only in Supabase.

For Google sign-in, configure Google in Supabase **Authentication → Sign In / Providers**, register `https://ptltikcttzlpcesczcve.supabase.co/auth/v1/callback` with the Google OAuth web client, and set `SUPABASE_GOOGLE_ENABLED=true` in Railway. The app's callback is already allowlisted. The old direct-Google `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` variables are not used in Supabase mode.

No real administrator account, sign-in email, SMTP service, or Google OAuth client is created automatically. The initial administrator email and delivery credentials must be supplied by the organization.

## Domain and deployment

Add `ops.atollcommons.org` to Railway's service domains. Copy the exact CNAME target shown by Railway to the `ops` record at your DNS provider. Preserve the apex website and mail records. Add an ownership verification record only if Railway requests it.

Deploy, wait for `/api/health` to pass, and verify sign-in and a private evidence download over HTTPS. Updating Supabase's Site URL does not deploy the Railway application or change DNS.

## Backups and recovery

Keep an independent application backup before upgrades. Database backups alone do not include Storage object bytes. The application backup captures a consistent snapshot of all app records, each referenced evidence object across saved workspaces, and a checksum manifest. It excludes Supabase Auth credentials and sessions.

With the Supabase runtime variables loaded:

```sh
npm run backup -- /private/path/to/new-backup-directory
```

Keep this directory outside the running service in private storage. A Railway container's local filesystem is temporary. No paid Supabase upgrade or backup schedule has been enabled automatically.

To restore, stop the app and use **empty application tables in the same Supabase project**:

```sh
npm run restore -- /private/path/to/backup-directory
```

Restore verifies the project identity, manifest paths, checksums, and every evidence reference before writing. It refuses to overwrite populated application tables. Evidence is restored before the atomic record transaction; matching objects allow an interrupted restore to resume. Supabase Auth users are managed separately and must retain their original IDs because account bindings are pinned. After recovery, verify sign-in, record counts, and an evidence download before reopening access.

Original local pilot records remain in `.data/` and `.wrangler/`, outside Git. They have not been imported into the cloud. The earlier SQLite deployment and migration procedure is retained in [DEPLOYMENT-SQLITE.md](DEPLOYMENT-SQLITE.md).

## Local development and checks

The existing `.env.local` supports the offline SQLite preview. An ignored `.env.supabase.local` contains this project's connection for Supabase testing; fill `OWNER_EMAIL` before using it for your own login. To switch the local preview, preserve your current environment file and copy the Supabase settings into `.env.local`. Keep `APP_URL=http://localhost:3000` locally.

```sh
npm run check
npm test
npm run build
npm run test:railway
```

Opt-in integration tests create temporary, clearly named test users and sample records in the explicitly selected Supabase project, then remove only their own fixtures. They test actual Supabase Auth sessions without sending email:

```sh
SUPABASE_TEST_PROJECT_REF=ptltikcttzlpcesczcve \
  node --env-file=.env.supabase.local tests/supabase.integration.mjs
```

Real email delivery and the organization's chosen sign-in provider still need an actual user sign-in test.
