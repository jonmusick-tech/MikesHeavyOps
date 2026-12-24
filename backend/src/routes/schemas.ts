import { z } from 'zod'
import { USER_ROLES } from '../shared/types'

/** Reply shapes shared by several routes. */
export const userSchema = z.strictObject({ id: z.string(), name: z.string(), role: z.enum(USER_ROLES), tenantId: z.string(), tenantName: z.string(), employeeId: z.string() })

export const empty = z.null().describe('No content')

export const iso = z.iso.datetime({ offset: true })
export const recordId = z.string().regex(/^[\w.:@+-]{0,120}$/, 'is not a valid id')
