import { z } from 'zod'
import { sha256 } from '../auth/tokens'
import { currentHarness, generateBriefing, maySeeHarness, readableBriefing, type BriefingDeps } from '../briefings'
import { proposalStore } from '../db/proposals'
import type { Db } from '../db/types'
import { magicMatches } from '../evidence/policy'
import { bumpVersion, DEFAULT_HARNESS, harnessConfigSchema, harnessProblem, ROLE_HARNESS } from '../harnesses/config'
import { distillVoice } from '../harnesses/distill'
import type { AiGateway } from '../harnesses/gateway'
import { HARNESS_IDS } from '../harnesses/ports'
import { ApiError, forbidden, invalid, notFound } from '../http/errors'
import type { Router } from '../http/route'
import { detectLang } from '../shared/lib/voice/lexicon'
import { fold } from '../shared/lib/voice/text'
import type { AppState } from '../shared/types'
import type { Briefing, HarnessConfig, HarnessId, VoiceRecord } from '../shared/typesOps'
import { canRead } from '../workspace/access'
import { audit } from '../workspace/audit'
import { recordApproval } from '../workspace/changes'
import { hiddenPaths, maskValue } from '../workspace/masking'
import { distilledFieldSchema, fieldValuesSchema, ID, transcriptFlagSchema, type Collection, type RecordValue } from '../workspace/schemas'
import type { Scope } from '../workspace/scope'
import { toState } from '../workspace/state'
import { iso, recordId } from './schemas'

const tier = z.enum(['rules', 'fast', 'reasoning'])
const harnessId = z.enum(['worker', 'site-boss', 'super', 'pm', 'admin'])

const AUDIO: Record<string, string> = { 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/ogg': 'ogg', 'audio/webm': 'webm', 'video/webm': 'webm' }
const MAX_AUDIO = 25_000_000

/** People, units, and tasks the caller may see. Used to match what was said, so a name outside their view is never suggested. */
async function visibleState(db: Db, scope: Scope): Promise<AppState> {
  const collections: Collection[] = ['employees', 'laborClasses', 'equipment', 'crews', 'tasks', 'jobs']
  const { rows } = await db.tenant(scope.tenantId, (sql) =>
    sql.query<{ collection: Collection; id: string; value: RecordValue; createdBy: string }>(
      `SELECT collection, id, value, created_by AS "createdBy" FROM workspace_records WHERE NOT deleted AND collection = ANY($1::text[]) ORDER BY collection, id`, [collections]),
  )
  return toState(rows.filter((row) => canRead(row.collection, row.id, row.value, row, scope)))
}

function keyterms(state: AppState): string[] {
  const terms = [
    ...state.rateBook.employees.filter((row) => row.active).map((row) => row.name),
    ...state.equipment.filter((row) => row.status !== 'Retired').map((row) => row.code),
    ...state.crews.map((row) => row.name),
    ...state.tasks.filter((row) => row.status !== 'done').map((row) => row.title),
  ]
  return [...new Set(terms.map((term) => term.trim()).filter((term) => term.length > 1 && term.length <= 50))].slice(0, 100)
}

export function aiRoutes(router: Router, deps: BriefingDeps & { gateway: AiGateway }): void {
  const { db, gateway } = deps
  const callerOf = (scope: Scope) => ({ tenantId: scope.tenantId, timezone: scope.timezone, role: scope.role })

  router.raw({
    method: 'POST', url: '/v1/speech/transcribe', tag: 'AI', summary: 'Speech to text with the tenant’s names and unit numbers as hints. The audio is not stored.', caps: ['do.ownWork', 'do.flag'], bodyLimit: MAX_AUDIO + 100_000,
    requestBody: { required: true, content: { 'multipart/form-data': { schema: { type: 'object', required: ['audio'], properties: { lang: { type: 'string', enum: ['en', 'es', 'auto'] }, audio: { type: 'string', format: 'binary', description: 'Last field.' } } } } } },
    reply: z.strictObject({
      text: z.string(), language: z.enum(['en', 'es', 'mixed']), words: z.array(z.strictObject({ text: z.string(), confidence: z.number().nullable(), startMs: z.number(), endMs: z.number() })),
      audioSeconds: z.number(), engine: z.string(), degraded: z.boolean(), reason: z.enum(['not_configured', 'spend_cap', 'provider']).optional(),
    }),
    prepare: async ({ request, scope }) => {
      if (!request.isMultipart()) throw new ApiError(415, 'unsupported_media_type', 'Send multipart/form-data.')
      const file = await request.file({ limits: { fileSize: MAX_AUDIO, files: 1, fields: 5, fieldSize: 200 } })
      if (!file || file.fieldname !== 'audio') throw invalid('audio: is required, and has to be the last field.')
      const sent = file.fields.lang
      const lang = z.enum(['en', 'es', 'auto']).safeParse(sent && !Array.isArray(sent) && sent.type === 'field' ? sent.value : 'auto')
      if (!lang.success) throw invalid('lang: use en, es, or auto.')
      const mime = file.mimetype.split(';')[0].trim().toLowerCase()
      const audio = await file.toBuffer().catch(() => {
        throw new ApiError(413, 'too_large', 'The recording is over 25 MB.')
      })
      const ext = Object.hasOwn(AUDIO, mime) ? AUDIO[mime] : undefined
      const checkAs = mime === 'audio/x-wav' ? 'audio/wav' : mime
      if (!ext || !magicMatches(checkAs, audio.subarray(0, 64))) throw new ApiError(415, 'unsupported_media_type', 'That is not an audio format we accept.')
      return {
        hash: `${lang.data}|${mime}|${sha256(audio)}`,
        run: async () => {
          const state = await visibleState(db, scope)
          const done = await gateway.transcribe(callerOf(scope), { audio, mime, fileName: `audio.${ext}`, lang: lang.data, keyterms: keyterms(state) })
          // No transcript is a normal answer. The client then uses the phone's own dictation or typing.
          if (!done.ok) return { text: '', language: lang.data === 'es' ? ('es' as const) : ('en' as const), words: [], audioSeconds: 0, engine: 'none', degraded: true, reason: done.reason }
          const { text, words, audioSeconds } = done.result
          return { text, language: detectLang(fold(text)), words, audioSeconds, engine: done.engine, degraded: false }
        },
      }
    },
  })

  router.secure({
    method: 'POST', url: '/v1/voice/distill', tag: 'AI', summary: 'Turn a transcript into proposals. Nothing is saved to the workspace.', caps: ['do.ownWork', 'do.flag'], costly: true,
    body: z.strictObject({ transcript: z.string().trim().min(1).max(20_000), jobId: recordId, taskId: recordId, authorId: recordId }),
    reply: z.strictObject({
      detectedLang: z.enum(['en', 'es', 'mixed']), pairedEnglish: z.string(), pairedSpanish: z.string(), flags: z.array(transcriptFlagSchema),
      // A dollar figure the caller's role may not see comes back as null.
      fields: z.array(distilledFieldSchema.extend({ values: z.record(z.string(), z.union([z.string(), z.number(), z.null()])) })), engine: tier, degraded: z.boolean(),
    }),
    handler: async ({ scope, body }) => {
      const [state, config] = await Promise.all([visibleState(db, scope), db.tenant(scope.tenantId, (sql) => currentHarness(sql, ROLE_HARNESS[scope.role]))])
      const authorId = scope.any('page.voicelog') && body.authorId ? body.authorId : scope.employeeId
      const result = await distillVoice({ gateway, proposals: proposalStore(db, scope.tenantId) }, { ...body, authorId, caller: callerOf(scope), userId: scope.id, config, state })
      const paths = hiddenPaths('voiceLog', '', scope, true)
      const masked = maskValue({ distilledFields: result.fields } as unknown as RecordValue, paths)
      return { ...result, fields: masked.distilledFields as VoiceRecord['distilledFields'] }
    },
  })

  router.secure({
    method: 'POST', url: '/v1/approvals', tag: 'AI', summary: 'Record a person’s decision on one voice proposal. The ledger only grows.', caps: ['do.ownWork', 'do.triage'],
    body: z.strictObject({ voiceId: ID, fieldId: ID, status: z.enum(['accepted', 'edited', 'dismissed']), values: fieldValuesSchema }),
    reply: z.strictObject({ approvalId: z.string(), at: iso }),
    handler: ({ scope, body }) =>
      db.tenant(scope.tenantId, async (sql) => {
        const { rows } = await sql.query<{ value: RecordValue; createdBy: string }>(`SELECT value, created_by AS "createdBy" FROM workspace_records WHERE collection = 'voiceLog' AND id = $1 AND NOT deleted`, [body.voiceId])
        const record = rows[0]
        if (!record || !canRead('voiceLog', body.voiceId, record.value, record, scope)) throw notFound('That voice record is not saved yet.')
        if (!(record.value.distilledFields as { id: string }[]).some((row) => row.id === body.fieldId)) throw notFound('That voice record has no such proposal.')
        return recordApproval(sql, scope, body)
      }),
  })

  const briefing = z.strictObject({
    id: z.string(), harnessId, harnessVersion: z.string(), cadence: z.string(), at: iso, title: z.string(), titleEs: z.string(),
    lines: z.array(z.strictObject({ section: z.string(), tone: z.enum(['info', 'good', 'warn', 'bad']), text: z.string(), textEs: z.string() })), engine: tier,
  })

  router.secure({
    method: 'POST', url: '/v1/briefings/generate', tag: 'AI', summary: 'Write a briefing now.', costly: true,
    body: z.strictObject({ harnessId, cadence: z.string().regex(/^[\w-]{1,40}$/) }), reply: briefing,
    handler: async ({ scope, body }) => {
      if (!maySeeHarness(scope, body.harnessId)) throw forbidden()
      const crewId = [...scope.crewIds][0] ?? (body.harnessId === 'worker' ? ((await db.tenant(scope.tenantId, (sql) => sql.query<{ id: string }>(`SELECT id FROM workspace_records WHERE collection = 'crews' AND NOT deleted ORDER BY id LIMIT 1`))).rows[0]?.id ?? '') : '')
      const made = await generateBriefing(deps, { ...callerOf(scope), ...body, userId: scope.id, crewId, periodKey: null })
      return readableBriefing(made as Briefing, scope)
    },
  })

  router.secure({
    method: 'GET', url: '/v1/briefings', tag: 'AI', summary: 'Recent briefings for the caller’s role and any other it may see.',
    query: z.object({ limit: z.coerce.number().int().min(1).max(100).default(20) }), reply: z.strictObject({ briefings: z.array(briefing) }),
    handler: async ({ scope, query }) => {
      const seen = HARNESS_IDS.filter((id) => maySeeHarness(scope, id))
      const { rows } = await db.tenant(scope.tenantId, (sql) =>
        sql.query<Omit<Briefing, 'at'> & { at: Date }>(
          `SELECT id, harness_id AS "harnessId", harness_version AS "harnessVersion", cadence, created_at AS at, title, title_es AS "titleEs", lines, engine FROM briefings
           WHERE harness_id = ANY($1::text[]) AND (audience = '' OR audience = ANY($2::text[]) OR $3) ORDER BY created_at DESC LIMIT $4`,
          [seen, [...scope.crewIds], scope.can('view.crews'), query.limit],
        ),
      )
      return { briefings: rows.map((row) => readableBriefing({ ...row, at: new Date(row.at).toISOString() }, scope)) }
    },
  })

  const version = z.strictObject({ at: iso, by: z.string(), note: z.string(), config: harnessConfigSchema })
  const params = z.strictObject({ id: harnessId })

  router.secure({
    method: 'GET', url: '/v1/harnesses', tag: 'AI', summary: 'Harness settings in force. Prompts are shown to administrators only.',
    reply: z.strictObject({ harnesses: z.array(harnessConfigSchema.extend({ prompt: z.strictObject({ system: z.string(), task: z.string() }) })) }),
    handler: ({ scope }) =>
      db.tenant(scope.tenantId, async (sql) => {
        const harnesses: HarnessConfig[] = []
        for (const id of HARNESS_IDS) {
          if (!scope.can('do.admin') && !maySeeHarness(scope, id)) continue
          const config = await currentHarness(sql, id)
          harnesses.push(scope.can('do.admin') ? config : { ...config, prompt: { system: '', task: '' } })
        }
        return { harnesses }
      }),
  })

  router.secure({
    method: 'PUT', url: '/v1/harnesses/:id', tag: 'AI', summary: 'Save a new version. Old versions stay.', caps: ['do.admin'], params,
    body: z.strictObject({ config: harnessConfigSchema, note: z.string().max(500) }), reply: version,
    handler: ({ scope, params: { id }, body }) =>
      db.tenant(scope.tenantId, async (sql) => {
        if (body.config.id !== id) throw invalid('config.id: does not match the path.')
        const problem = harnessProblem(body.config)
        if (problem) throw invalid(problem)
        // Serializes two administrators saving the same harness, so neither revision is lost.
        await sql.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`harness:${scope.tenantId}:${id}`])
        const last = (await sql.query<{ revision: number }>('SELECT revision FROM harness_versions WHERE harness_id = $1 ORDER BY revision DESC LIMIT 1', [id])).rows[0]?.revision ?? 0
        const config = { ...body.config, version: bumpVersion((await currentHarness(sql, id)).version) }
        const { rows } = await sql.query<{ at: Date }>(
          'INSERT INTO harness_versions (tenant_id, harness_id, revision, config, note, created_by) VALUES ($1, $2, $3, $4::jsonb, $5, $6) RETURNING created_at AS at',
          [scope.tenantId, id, last + 1, JSON.stringify(config), body.note, scope.name],
        )
        await audit(sql, scope, 'harness.version', `Harness ${id} saved as ${config.version}`, { harnessId: id, version: config.version, note: body.note })
        return { at: new Date(rows[0].at).toISOString(), by: scope.name, note: body.note, config }
      }),
  })

  router.secure({
    method: 'GET', url: '/v1/harnesses/:id/versions', tag: 'AI', summary: 'Every saved version, newest first.', caps: ['do.admin'], params,
    reply: z.strictObject({ versions: z.array(version) }),
    handler: ({ scope, params: { id } }) =>
      db.tenant(scope.tenantId, async (sql) => {
        const { rows } = await sql.query<{ at: Date; by: string; note: string; config: HarnessConfig }>(
          'SELECT created_at AS at, created_by AS by, note, config FROM harness_versions WHERE harness_id = $1 ORDER BY revision DESC LIMIT 200', [id])
        const saved = rows.map((row) => ({ ...row, at: new Date(row.at).toISOString() }))
        return { versions: [...saved, { at: '2026-01-01T00:00:00.000Z', by: 'HeavyOps', note: 'Shipped default', config: DEFAULT_HARNESS[id as HarnessId] }] }
      }),
  })
}
