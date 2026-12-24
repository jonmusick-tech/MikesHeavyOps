import type { AiSettings, CompanySettings, UserAccount } from '../types'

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
    lat: 32.4367,
    lon: -111.2257,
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
    { id: 'usr-owner', name: 'Avery Stone', email: 'avery@sonorancivil.example', role: 'Admin', active: true, title: 'Owner' },
    { id: 'usr-est', name: 'Elena Ruiz', email: 'elena@sonorancivil.example', role: 'Project Manager', active: true, title: 'Chief Estimator' },
    { id: 'usr-supt', name: 'Rita Campos', email: 'rita@sonorancivil.example', role: 'Superintendent', active: true, title: 'Superintendent' },
    { id: 'usr-pm', name: 'Priya Shah', email: 'priya@sonorancivil.example', role: 'Project Manager', active: true, title: 'Project Manager' },
    { id: 'usr-fm', name: 'Marisol Vega', email: 'marisol@sonorancivil.example', role: 'Site Boss', active: true, title: 'Pipe Foreman' },
    { id: 'usr-wk', name: 'Mateo Delgado', email: '', role: 'Day Worker', active: true, title: 'Pipe Laborer' },
    { id: 'usr-fleet', name: 'Dale Harmon', email: 'dale@sonorancivil.example', role: 'Superintendent', active: true, title: 'Fleet Manager' },
    { id: 'usr-safety', name: 'Nina Patel', email: 'nina@sonorancivil.example', role: 'Superintendent', active: true, title: 'Safety Officer' },
  ]
}

export function blankUsers(): UserAccount[] {
  return [
    { id: 'usr-owner', name: 'Owner', email: '', role: 'Admin', active: true, title: 'Owner' },
  ]
}

export function initialsFromName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'HO'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase()
}
