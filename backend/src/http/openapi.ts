import { z } from 'zod'
import type { Documented } from './route'

const errorSchema = { type: 'object', required: ['error'], properties: { error: { type: 'object', required: ['code', 'message', 'requestId'], properties: { code: { type: 'string' }, message: { type: 'string' }, requestId: { type: 'string' } } } } }

function schemaOf(schema: z.ZodType, io: 'input' | 'output'): Record<string, unknown> {
  const { $schema: _draft, ...rest } = z.toJSONSchema(schema, { io, unrepresentable: 'any' }) as Record<string, unknown>
  return rest
}

function parameters(schema: z.ZodType | undefined, place: 'query' | 'path') {
  if (!schema) return []
  const shape = schemaOf(schema, 'input') as { properties?: Record<string, unknown>; required?: string[] }
  return Object.entries(shape.properties ?? {}).map(([name, item]) => ({ name, in: place, required: place === 'path' || (shape.required ?? []).includes(name), schema: item }))
}

/** Built from the schemas the routes validate with, so it cannot describe something the server does not do. */
export function buildOpenApi(routes: Documented[]): Record<string, unknown> {
  const paths: Record<string, Record<string, unknown>> = {}
  for (const route of routes) {
    const path = route.url.replace(/:(\w+)/g, '{$1}')
    const write = route.method !== 'GET'
    const reply = route.status === 204 ? { description: 'Done' } : { description: 'OK', content: { 'application/json': { schema: schemaOf(route.reply, 'output') } } }
    paths[path] ??= {}
    paths[path][route.method.toLowerCase()] = {
      tags: [route.tag],
      summary: route.summary,
      ...(route.secured ? { security: [{ bearer: [] }] } : {}),
      parameters: [
        ...parameters(route.params, 'path'),
        ...parameters(route.query, 'query'),
        ...(write && route.secured ? [{ name: 'Idempotency-Key', in: 'header', required: false, schema: { type: 'string', minLength: 8, maxLength: 200 } }] : []),
      ],
      ...(route.requestBody ? { requestBody: route.requestBody } : route.body ? { requestBody: { required: true, content: { 'application/json': { schema: schemaOf(route.body, 'input') } } } } : {}),
      responses: { [route.status]: reply, default: { description: 'Error', content: { 'application/json': { schema: errorSchema } } } },
    }
  }
  return {
    openapi: '3.1.0',
    info: { title: 'HeavyOps API', version: '1.0.0' },
    components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } } },
    paths,
  }
}
