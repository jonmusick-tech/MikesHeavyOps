# HeavyOps API

The backend for paying clients. The public demo never calls it.

Node 22, Fastify, Zod, and Postgres. Each company's rows are separated by row-level security that Postgres enforces, so a bug in a query cannot show one client's data to another.

## Run it

```bash
npm ci
npm run dev      # http://localhost:8787, in-memory Postgres and file storage, sample logins printed on start
```

No Docker, database, or key is needed. Without `XAI_API_KEY`, notes and briefings use the local rules and say so.

To use the web app against it, from `app-src/`:

```bash
VITE_API_BASE_URL=http://localhost:8787 npm run dev
```

For Postgres, MinIO, and ClamAV together, see the top of `docker-compose.yml`. For real clients, see [DEPLOY.md](DEPLOY.md).

## Commands

| Command | What it does |
|---|---|
| `npm test` | All tests on in-process Postgres. Set `TEST_DATABASE_URL` to an administrator login to use a real server |
| `npm run typecheck`, `npm run build` | Type check, and bundle to `dist/` |
| `npm run sync:shared`, `npm run sync:check` | Copy the shared rules from `app-src/src`, or fail if the copies differ |
| `npm run migrate` | Apply `migrations/` as the schema owner |
| `npm run tenant:create` | Create a client company with one Admin |
| `npm run user:password` | Set a password and end that person's sessions |
| `npm run verify:rls` | Prove the API's database login cannot bypass isolation |
| `npm run job:briefings`, `npm run job:retention` | Scheduled work. Safe to run from several machines |
| `npm run seed` | Two sample companies. Refuses to run in production |

In the built image, run the same tools as `node dist/<name>.js`: `migrate`, `tenant`, `password`, `verify-rls`, `briefings`, `retention`.

## How it stays safe

- **Company isolation.** Forced row-level security on every client table. The API refuses to start if its login could bypass it.
- **Roles.** Every write is checked against the same permission table the app uses. Pay, cost, and margin are removed before a reply leaves the server.
- **AI cannot act.** Transcripts, file names, and notes are passed to the model as data. Its answer must fit a strict schema, and the database role used to save it can only insert proposals and briefings. A change order from a voice note needs a recorded human approval.
- **Spend caps.** Cost is reserved before a call and settled after, so parallel calls cannot overshoot. At the cap, answers come from rules.
- **Location.** Refused unless the person is clocked in. Erased after the retention period. See DEPLOY.md.
- **Evidence.** Uploads go straight to a private bucket with a short-lived signed link tied to one size, type, and hash. Files are checked and scanned before anyone can open them. Copies made for clients have EXIF and GPS removed.
- **Sign-in.** Argon2id, 15-minute access tokens, and rotating refresh tokens. Reusing an old refresh token ends the session.

The HTTP contract is in [CONTRACT.md](CONTRACT.md). The running server also publishes `/openapi.json`.
