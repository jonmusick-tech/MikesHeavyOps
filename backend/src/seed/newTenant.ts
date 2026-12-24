import { emptySettings, type SeedTenant } from './tenants'

export interface NewTenant {
  id: string
  name: string
  timezone: string
  adminName: string
  adminEmail: string
}

/** A real client's starting point: one Admin, default permissions and caps, and no sample data. */
export function newTenant(input: NewTenant): SeedTenant {
  const [id, name, timezone, adminName, adminEmail] = [input.id, input.name, input.timezone, input.adminName, input.adminEmail].map((value) => value.trim())
  if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(id)) throw new Error('Company ID: use lowercase letters, numbers, and dashes, for example desert-civil.')
  if (!name || !adminName) throw new Error('The company name and the admin name are both needed.')
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail)) throw new Error('That admin email does not look right.')
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone })
  } catch {
    throw new Error(`Unknown time zone ${timezone}. Use a name like America/Phoenix.`)
  }
  const admin = { id: 'usr-admin', name: adminName, email: adminEmail, role: 'Admin' as const, title: 'Administrator', employeeId: '', active: true }
  return { id, name, timezone, users: [admin], records: [{ collection: 'users', id: admin.id, value: admin }, ...emptySettings(name, timezone)] }
}
