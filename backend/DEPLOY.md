# Deploying HeavyOps for real clients

Written for the first beta, then for growth. Nothing in this file has been deployed yet. [What has and has not been tested](#what-has-and-has-not-been-tested) lists the gaps.

## 1. Lock down a beta preview

Do not put a password in the web app's JavaScript. Anyone can read it there. Use a gate the browser cannot skip.

**Making this repository private may take the public demo offline.** On GitHub Free, a repository that becomes private has its Pages site unpublished automatically. Pages from a private repository needs GitHub Pro, Team, or Enterprise. Even then, the site itself stays public. Restricting who can open a Pages site is a GitHub Enterprise Cloud feature. ([About Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages), [Pages visibility](https://docs.github.com/en/enterprise-cloud@latest/pages/getting-started-with-github-pages/changing-the-visibility-of-your-github-pages-site))

| Option | Protects | Good for |
|---|---|---|
| **Cloudflare Access in front of a private host (recommended)** | App and API. Testers sign in by email code | A small invited beta |
| The backend's own sign-in | All client data. The empty app shell can still be loaded | Normal use after beta |
| Basic auth on a reverse proxy | App and API, with one shared password | A quick demo for a day |
| Private repository only | Source code, not the site | Never enough by itself |

Recommended setup:

1. Leave the public demo where it is. It holds sample data only.
2. Move the backend, and later the app source, to a private repository (section 2).
3. Host the beta app at `beta.example.com` and the API at `api.example.com`. Put both behind one Access policy listing the testers' emails.
4. Keep the backend's sign-in on. Access decides who reaches the door. The backend decides which company and role they are.

With Access in front of the API, turn on its option to let CORS preflight (`OPTIONS`) requests through, or the browser blocks every call. Also make sure the API's own address accepts traffic only from Cloudflare.

If the source should have been private from the start, remember that making a repository private does not recall copies or forks people already made.

## 2. Lift the backend out

`backend/` needs nothing outside its folder. The rules it shares with the web app are copied into `src/shared/`.

```bash
git subtree split --prefix backend -b backend-only
git push git@github.com:YOUR-ORG/heavyops-backend.git backend-only:main
```

Copy `.github/workflows/backend-ci.yml` across too. In the new repository remove `working-directory: backend`, the `backend/` path prefixes, and the `sync:check` step. When a shared rule changes in the app, run `npm run sync:shared` and copy `src/shared/` over.

Use a separate cloud account or project for beta, with its own database, bucket, keys, and spending alerts. Never copy production data into it.

## 3. What to run

```
browser ── TLS + WAF ── load balancer ── API (2+ containers) ── Postgres (private network)
   └────────── signed links ──────────── private bucket    └─ ClamAV (private network)
scheduler ── briefings every 5 minutes, retention daily
```

**The app and API must share a registrable domain**, for example `beta.example.com` and `api.example.com`. The refresh cookie is `SameSite=Strict`, so an app on `github.io` cannot stay signed in to an API elsewhere. This is on purpose.

Build the app for the beta. Host the `dist` folder from that build, and do not commit it to the public site:

```bash
cd app-src && VITE_API_BASE_URL=https://api.example.com npm run build
```

Minimum production settings are below. `.env.example` lists the rest. The server refuses to start with a weak secret, an administrator database login, a plain `http` origin, or no virus scanner.

| Setting | Value |
|---|---|
| `NODE_ENV` | `production` |
| `DATABASE_URL` | the `heavyops_app` login, with `?sslmode=verify-full` |
| `JWT_SECRET` | `openssl rand -hex 32` |
| `CORS_ORIGINS` | the app's exact address |
| `TRUST_PROXY` | number of proxies in front, or their addresses |
| `S3_BUCKET`, `S3_REGION` | the evidence bucket |
| `CLAMAV_HOST` | the scanner's private address |

## 4. Postgres

Use a managed Postgres 16 or 17 with encryption at rest, on a private network, with point-in-time recovery on.

There are two logins. Keep them apart:

- **Owner** (`MIGRATE_DATABASE_URL`): owns the tables. Used by migrations and admin commands only. It needs `CREATEROLE` for the first migration.
- **`heavyops_app`** (`DATABASE_URL`): what the API uses. It owns nothing and cannot bypass row-level security.

```bash
MIGRATE_DATABASE_URL=... APP_DB_PASSWORD=... node dist/migrate.js
DATABASE_URL=...                             node dist/verify-rls.js   # must pass before launch, and after every migration
```

Every query runs in a transaction that sets the company from the verified token. With PgBouncer, use transaction mode. Allow `DB_POOL_MAX` (10) connections per container, and keep the total below the server's limit.

Create a client, then set a password for each person their Admin adds in the app:

```bash
MIGRATE_DATABASE_URL=... node dist/tenant.js desert-civil "Desert Civil" America/Phoenix sam@desertcivil.example "Sam Example"
MIGRATE_DATABASE_URL=... node dist/password.js desert-civil pat@desertcivil.example
```

Both read the password from the keyboard or a pipe, never from the command line. There is no invitation email or self-service reset yet.

## 5. Files

One private bucket. Paths start with the company ID, and the API signs a link only after the database confirms the file belongs to the caller's company.

- Block all public access, turn on default encryption and versioning, and require TLS in the bucket policy.
- Give the API's role only `s3:GetObject`, `s3:PutObject`, and `s3:DeleteObject` on that bucket. Use a workload role, not a stored key.
- Bucket CORS: allow `PUT` and `GET` from the app's address, with headers `content-type`, `x-amz-checksum-sha256`, and `if-none-match`.
- Expire old versions after your retention period, so a deleted photo is truly gone.
- Consider Object Lock for clients who use photos as claim evidence. It conflicts with deletion requests, so ask counsel first.

## 6. TLS, WAF, and limits

- TLS 1.2 or newer at the edge. Redirect HTTP and turn on HSTS once every subdomain supports it.
- WAF: the provider's managed rules, and a rate limit on `/v1/auth/*`. Allow bodies up to the audio upload limit on `/v1/speech/transcribe`.
- The API's per-minute limits are counted in each container, so with three containers the real limit is three times higher. Put the firm limit in the WAF. Sign-in attempts and spend caps are counted in Postgres and hold across all containers.
- Allow outbound traffic only to Postgres, the bucket, ClamAV, `api.x.ai`, Twilio, and the weather provider.

## 7. Secrets

Keep them in the cloud's secret manager and inject them as environment variables. Never in the image, the repository, or a `VITE_` variable, because those are compiled into the public JavaScript.

| Secret | Rotate |
|---|---|
| `JWT_SECRET` | Every 90 days. Move the old value to `JWT_SECRET_PREVIOUS`, deploy, wait 15 minutes, remove it |
| Database passwords | Every 90 days. Rerun `migrate` with a new `APP_DB_PASSWORD`, then restart the API |
| xAI, Twilio, weather keys | Every 90 days, and the same day someone with access leaves |

If a signing key leaks, replace it without setting `JWT_SECRET_PREVIOUS`. Access tokens stop working at once.

## 8. Backup and restore

- Point-in-time recovery for at least 14 days, plus a daily snapshot copied to a second account or region.
- Suggested targets: lose at most 5 minutes of data, and be back within 4 hours. Agree on these with clients before putting them in a contract.
- A restore is not real until you have done one. Before the first client, and every quarter:
  1. Restore to a new database.
  2. Run `verify-rls`.
  3. Start one API container against it. Sign in as a test company and open a photo.
  4. Write down how long it took.
- Restoring the database brings back location data that retention had erased. Run the retention job straight after.

## 9. Rolling deploys with no downtime

1. Build and scan one image. Tag it with the commit.
2. Run `migrate` as a one-time job. Migrations must work with the version still running: add first, backfill, and remove in a later release.
3. Replace containers one at a time. Route traffic on `/readyz`, and restart on `/healthz`.
4. On `SIGTERM`, `/readyz` answers 503 for 5 seconds, then open requests finish. Give containers 30 seconds to stop.
5. Roll back by deploying the previous image. Never roll the schema back by hand.

Set alerts for: `/readyz` failing, 5xx above 1%, sign-in failures spiking, a company passing its hard spend alert, a failed briefing or retention job, and database storage or connections above 80%. Logs are JSON with a request ID. Passwords, tokens, and note text are left out.

## 10. Accounts to open

| Need | First choice | Notes |
|---|---|---|
| Language model | xAI, `grok-4.3` and `grok-4.7` | Set a monthly limit in their console as a second cap. Read their data-retention terms |
| Speech to text | xAI | Gives no confidence per word, so doubtful words come from HeavyOps rules. Whisper-compatible and Deepgram adapters are included |
| Text messages | Twilio | US business texting needs 10DLC brand and campaign registration. Start early. Workers must opt in |
| Weather | Open-Meteo commercial plan | The free service is for non-commercial use only |
| Fleet GPS | Whatever the client already has | The endpoint returns 501 until an adapter is written |
| Accounting | Whatever the client already has | Same, 501 |
| Single sign-on | An OIDC provider | Interface only. Not built |
| Errors and uptime | Any | Keep note text and names out of it |

Without a key, a feature falls back to rules or a log entry and says so. Nothing pretends to have worked.

## 11. What one client costs each month

From the calculator in the app (Unit Economics), with prices in `pricing.json` checked on 2026-12-24. Storage uses an assumed list price. **Hosting ($420), support ($600), and $149 per seat are planning guesses, not quotes.**

| | 10 seats | 25 seats | 50 seats |
|---|---|---|---|
| AI and transcription | $5 | $11 | $21 |
| Text messages | $13 | $32 | $63 |
| Photos and video, 24 months kept | $4 | $11 | $22 |
| **Usage total** | **$22** | **$54** | **$106** |
| Hosting and support share | $1,020 | $1,020 | $1,020 |
| **Total** | **$1,042** | **$1,074** | **$1,126** |
| Revenue at $149 a seat | $1,490 | $3,725 | $7,450 |
| Gross margin | 30% | 71% | 85% |

Usage is small. Hosting and support decide the margin, so **small clients need a minimum monthly price**. At these guesses an 80% margin needs about $5,200 a month from a 10-seat client, unless several clients share the hosting and support.

New companies start with caps of $25 a day and $400 a month. An Admin can change them.

## 12. Worker location

What the software enforces:

- Location is off until the worker clocks in and agrees, and off again at clock-out. The server refuses points when there is no open shift.
- The default records one point at clock-in and one at clock-out. An Admin can switch to on-shift breadcrumbs, or turn worker location off and use equipment GPS only.
- Workers see only their own shift. Only Admins, and the worker, can see breadcrumbs.
- Photo positions are stored in their own columns, apart from the image. Copies made for clients have EXIF and GPS removed.
- Positions are erased after the retention period, 90 days by default. The retention job must be scheduled for this to happen.

What it cannot do for you: rules on tracking employees differ by state and by union agreement, and some require written notice. Have an employment lawyer review the policy and the consent wording, in English and Spanish, before turning on breadcrumbs. Company-owned phones and personal phones may be treated differently.

## Before the first client signs in

- [ ] `verify-rls` passes with the production login
- [ ] A restore has been done and timed
- [ ] Both jobs are scheduled, and an alert has been seen to fire
- [ ] The bucket refuses a link with its signature removed
- [ ] The WAF limit on sign-in works
- [ ] Two test companies cannot see each other, checked by hand
- [ ] An outside security test is done, or the client has been told it is not
- [ ] Terms, privacy notice, and location consent reviewed by counsel

## What has and has not been tested

**Tested:** all automated tests, on in-process Postgres and on PostgreSQL 16. The production build against PostgreSQL 16 with the restricted login, including migrate, creating a client, start, drain, and both jobs. The web app against the development server, with several people signed in at once.

**Not tested:** any cloud deployment, a real S3 bucket, or live xAI, Twilio, Deepgram, and commercial weather accounts. Those calls were checked against stand-ins built from the vendors' documentation. `docker compose` has not been started as a whole; CI builds the image and validates the file.

**Not done:** load testing, an outside penetration test, SOC 2, single sign-on, invitation and password-reset emails, multi-factor sign-in, fleet GPS, and accounting sync.
