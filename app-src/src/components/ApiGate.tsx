import { Truck } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import type { Gateway, SessionUser } from '../services/adapters/gateway'
import { adapters } from '../services/adapters'
import { RemoteWorkspace } from '../services/remoteStore'
import { PlatformContext, type PlatformValue } from '../store/context'
import { Button, Field, TextInput } from './ui'

const TENANT_KEY = 'heavyops:api:last-company'

/**
 * Sign-in for builds that point at the backend. The public demo never renders this. Passwords go straight to the API,
 * and nothing on this page decides whether they are right.
 */
export function ApiGate({ gateway, children }: { gateway: Gateway; children: (remote: RemoteWorkspace, user: SessionUser, signOut: () => void) => ReactNode }) {
  const [open, setOpen] = useState<{ user: SessionUser; remote: RemoteWorkspace } | null>(null)
  const [phase, setPhase] = useState<'checking' | 'form' | 'loading'>('checking')
  const [error, setError] = useState('')
  const [tenant, setTenant] = useState(() => localStorage.getItem(TENANT_KEY) ?? '')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')

  const enter = useCallback(
    async (user: SessionUser) => {
      setPhase('loading')
      await adapters.gps.connect?.()
      setOpen({ user, remote: await RemoteWorkspace.open(gateway, user) })
    },
    [gateway],
  )

  useEffect(() => {
    gateway.onSignedOut = () => {
      setOpen(null)
      setPhase('form')
    }
    gateway
      .refresh()
      .then((user) => (user ? enter(user) : setPhase('form')))
      .catch(() => setPhase('form'))
  }, [gateway, enter])

  const signIn = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    setPhase('loading')
    try {
      const user = await gateway.login(tenant.trim(), email.trim(), password)
      localStorage.setItem(TENANT_KEY, tenant.trim())
      setPassword('')
      await enter(user)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not reach the server.')
      setPhase('form')
    }
  }

  const platform = useMemo<PlatformValue | null>(() => {
    if (!open) return null
    const { company } = open.remote.initial
    const meta = { id: open.user.tenantId, name: company.name || open.user.tenantName, city: company.city, accent: company.accent, initials: company.initials, kind: 'client' as const, createdAt: '2026-01-01T00:00:00.000Z' }
    // One sign-in reaches one tenant. Creating and switching clients is a server operation.
    return { index: { version: 1, activeTenantId: meta.id, tenants: [meta] }, tenant: meta, switchTenant: () => undefined, createTenant: () => null, deleteTenant: () => undefined, updateMeta: () => undefined }
  }, [open])

  if (open && platform) {
    return <PlatformContext.Provider value={platform}>{children(open.remote, open.user, () => void gateway.logout())}</PlatformContext.Provider>
  }
  return (
    <main className="grid min-h-screen place-items-center bg-navy p-4">
      <form onSubmit={(event) => void signIn(event)} className="w-full max-w-sm rounded-md bg-white p-5" aria-busy={phase !== 'form'}>
        <div className="mb-4 flex items-center gap-2">
          <span className="grid h-10 w-10 place-items-center rounded bg-amber">
            <Truck size={20} />
          </span>
          <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold text-navy">HeavyOps</h1>
        </div>
        {phase === 'checking' ? (
          <p className="text-sm text-muted">Checking your session…</p>
        ) : (
          <div className="space-y-3">
            <Field label="Company ID">
              <TextInput className="min-h-11" required autoComplete="organization" value={tenant} onChange={(event) => setTenant(event.target.value)} />
            </Field>
            <Field label="Email">
              <TextInput className="min-h-11" required type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} />
            </Field>
            <Field label="Password">
              <TextInput className="min-h-11" required type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />
            </Field>
            {error ? (
              <p className="text-sm font-semibold text-bad" role="alert">
                {error}
              </p>
            ) : null}
            <Button type="submit" tone="amber" className="min-h-12 w-full text-base" disabled={phase === 'loading'}>
              {phase === 'loading' ? 'Opening your workspace…' : 'Sign in'}
            </Button>
          </div>
        )}
      </form>
    </main>
  )
}
