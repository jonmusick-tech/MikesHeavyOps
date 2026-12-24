# HeavyOps API contract, v1

The frontend gateway client (`app-src/src/services/adapters/gateway.ts`) is written against this file. The served OpenAPI document must match it.

Base path `/v1`. JSON in and out, except audio upload. Errors: `{ "error": { "code": "string", "message": "string", "requestId": "string" } }`.
Auth: `Authorization: Bearer <access JWT>`. The tenant and role come only from the verified token. A tenant id in a body, query, or header is never trusted.
Every POST, PUT, and PATCH accepts `Idempotency-Key`. A repeat with the same key and body replays the first response. The same key with a different body is 409.

## Auth
- `POST /v1/auth/login` `{ tenant, email, password }` -> `{ accessToken, expiresIn, user: { id, name, role, tenantId, tenantName } }`. Sets the refresh cookie (HttpOnly, Secure, SameSite=Strict, path `/v1/auth`).
- `POST /v1/auth/refresh` -> same body. Rotates the refresh token. Reuse of an old one revokes the whole family.
- `POST /v1/auth/logout` -> 204
- `GET /v1/me` -> `{ user, capabilities: Capability[] }`

## Workspace records
One row per record. `collection` is one of: `jobs estimates tasks gates crews timecards fieldNotes tmTickets changeOrders dispatch equipment workOrders safety haulTickets voiceLog flags attachments savings notices employees laborClasses equipmentClasses materials subcontractors meterReadings fuelEntries users settings`.
`settings` ids: `company rbac optimizer spendCaps economics enabledModules`.
- `GET /v1/workspace?since=<version>` -> `{ version, records: [{ collection, id, value, version, deleted }], masked: ["pay","margin","cost"] }`. Values are masked for the caller's role on the server.
- `POST /v1/workspace/changes` `{ changes: [{ collection, id, op: "upsert"|"delete", value? }] }` (max 200) -> `{ version, applied, rejected: [{ collection, id, code, message }] }`. Capabilities are checked per collection. Append-only parts (voice transcript, flags and proposals on a voice record, flag history, attachment hash and time) can be extended and never rewritten. A masked field sent back by a caller who cannot see it is ignored, not saved as null.

## Evidence
- `POST /v1/evidence/presign` `{ name, mime, bytes, sha256, links: { jobId?, taskId?, voiceId?, flagId? }, capturedAt }` -> `{ evidenceId, upload: { url, method: "PUT", headers }, expiresIn }`
- `POST /v1/evidence/:id/complete` -> `{ evidenceId, status: "ready"|"rejected"|"scanning", sha256, bytes, reason? }`
- `GET /v1/evidence/:id/url` -> `{ url, expiresIn }`

## AI
- `POST /v1/speech/transcribe` multipart: `lang` (`en|es|auto`), then `audio` last -> `{ text, language: "en"|"es"|"mixed", words: [{ text, confidence: number|null, startMs, endMs }], audioSeconds, engine }`
- `POST /v1/voice/distill` `{ transcript, jobId, taskId, authorId }` -> `{ detectedLang, pairedEnglish, pairedSpanish, flags: TranscriptFlag[], fields: DistilledField[], engine: ModelTier, degraded: boolean }`. Shapes are the ones in `shared/typesOps.ts`. Proposals only. This route cannot write a record.
- `POST /v1/approvals` `{ voiceId, fieldId, status: "accepted"|"edited"|"dismissed", values }` -> `{ approvalId, at }`. The human approval ledger.
- `POST /v1/briefings/generate` `{ harnessId, cadence }` -> `Briefing`
- `GET /v1/briefings?limit=20` -> `{ briefings: Briefing[] }` for the caller's role and any lower role it may see
- `GET /v1/harnesses` -> `{ harnesses: HarnessConfig[] }`, `PUT /v1/harnesses/:id` `{ config, note }` -> `HarnessVersion`, `GET /v1/harnesses/:id/versions` -> `{ versions: HarnessVersion[] }`

## Operations
- `GET /v1/usage/summary?month=YYYY-MM` -> `{ month, totalUsd, todayUsd, caps: SpendCaps, level: "ok"|"soft"|"hard"|"capped", byKind: [{ kind, provider, model, calls, costUsd }] }`
- `PUT /v1/usage/caps` `SpendCaps` -> `SpendCaps`
- `POST /v1/dispatch/send` `{ notices: [{ id, employeeId, body }] }` -> `{ results: [{ id, status: "sent"|"logged"|"failed", reason? }] }`
- `GET /v1/weather?lat&lon` -> `Forecast`
- `GET /v1/fleet/latest` -> `FleetSnapshot`, or 501 until a telematics provider is connected
- `POST /v1/erp/sync` `{ fromSeq, toSeq }` -> `{ ackSeq }`, or 501 until an ERP is connected
- `POST /v1/optimize/takt|cutstock|crewload` -> the same result object the browser computes
- `GET /healthz`, `GET /readyz`, `GET /openapi.json`

## Location and privacy
Personnel location exists only between clock-in and clock-out. The server enforces it.
- Policy lives in `settings/locationPolicy` (`LocationPolicy`). Default `{ mode: "geofence-ping", geofenceRadiusM: 250, breadcrumbMinutes: 10, retentionDays: 90 }`. Only `do.admin` changes it.
- `POST /v1/shifts/clock-in` `{ jobId, consent: true, geo?: GeoStamp }` -> `Shift`. 409 when a shift is already open. `consent` must be true whenever `geo` is sent.
- `POST /v1/shifts/clock-out` `{ geo?: GeoStamp }` -> `Shift`. Ends location capture at once.
- `POST /v1/shifts/breadcrumbs` `{ points: GeoStamp[] }` (max 50) -> `{ accepted }`. 403 `location_policy` unless mode is `active-breadcrumbs`. 409 `not_clocked_in` with no open shift. Points outside the open shift window are rejected.
- `GET /v1/shifts/me` -> `{ current: Shift | null, recent: Shift[] }`.
- `GET /v1/shifts?date=` -> `{ shifts: Shift[] }` for `do.schedule`: own crew for Site Boss, all for higher roles. A Day Worker always gets only their own. Breadcrumbs are returned only to `do.admin` and to the person they belong to.
- `POST /v1/evidence/presign`, voice records, and flags accept `geo?: GeoStamp`. It is stored in typed columns `latitude`, `longitude`, `accuracy_m`, `captured_at` on evidence, and never written into or read from the file. With no open shift for the author the request is refused with 422 `not_clocked_in`; the client retries without `geo`. Under `fleet-only`, any personnel `geo` is refused with 403 `location_policy`.
- `GET /v1/evidence/:id/url?variant=client` returns a copy with EXIF and GPS removed, for anything leaving the company. The original stays untouched for evidence.
- Location older than `retentionDays` is nulled by a scheduled job. The evidence row, hash, and time stay.
