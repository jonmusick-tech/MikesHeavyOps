import type { AiSettings, CompanySettings, UserAccount, UserRole } from '../types'

export const DEFAULT_ACCENT = '#e0a01a'

export function defaultCompany(partial?: Partial<CompanySettings>): CompanySettings {
  return {
    name: 'Sonoran Civil Constructors',
    city: 'Tucson, AZ',
    location: 'Tucson, AZ',
    defaultOverheadPct: 8,
    defaultBondPct: 1,
    defaultTaxPct: 0,
    defaultProfitPct: 7,
    accent: DEFAULT_ACCENT,
    initials: 'SC',
    ...partial,
  }
}

export function blankCompany(): CompanySettings {
  return defaultCompany({
    name: 'My Company',
    city: '',
    location: '',
    initials: 'MC',
  })
}

export function defaultAiSettings(): AiSettings {
  return {
    provider: 'local-rules',
    endpoint: '',
    model: '',
  }
}

export function defaultUsers(): UserAccount[] {
  return [
    { id: 'usr-owner', name: 'Mike Sonoran', email: 'mike@sonorancivil.example', role: 'Owner / Admin', active: true, title: 'Owner' },
    { id: 'usr-est', name: 'Elena Ruiz', email: 'elena@sonorancivil.example', role: 'Chief Estimator', active: true, title: 'Chief Estimator' },
    { id: 'usr-supt', name: 'Rita Campos', email: 'rita@sonorancivil.example', role: 'Superintendent', active: true, title: 'Superintendent' },
    { id: 'usr-fleet', name: 'Dale Harmon', email: 'dale@sonorancivil.example', role: 'Fleet Manager', active: true, title: 'Fleet Manager' },
    { id: 'usr-safety', name: 'Nina Patel', email: 'nina@sonorancivil.example', role: 'Safety Officer', active: true, title: 'Safety Officer' },
  ]
}

export function blankUsers(): UserAccount[] {
  return [
    { id: 'usr-owner', name: 'Owner', email: '', role: 'Owner / Admin', active: true, title: 'Owner' },
  ]
}

export const ROLE_PERMISSIONS: Record<UserRole, string[]> = {
  'Owner / Admin': ['All modules', 'Company profile', 'Users & roles', 'Rate book', 'Data backup', 'AI settings'],
  'Chief Estimator': ['Dashboard', 'HeavyBid', 'Rate Book', 'AI Copilot'],
  Superintendent: ['Dashboard', 'HeavyJob', 'Dispatch', 'Safety', 'AI Copilot'],
  'Fleet Manager': ['Dashboard', 'Dispatch', 'Equipment360', 'AI Copilot'],
  'Safety Officer': ['Dashboard', 'Safety', 'Equipment360', 'AI Copilot'],
}

export function initialsFromName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'HO'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase()
}
