import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react'

export function Panel({
  title,
  actions,
  children,
  className = '',
}: {
  title?: string
  actions?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={`panel min-w-0 ${className}`}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#d7d0c3] px-3 py-2">
          {title ? <h2 className="section-title">{title}</h2> : <span />}
          {actions}
        </header>
      )}
      <div className="p-3">{children}</div>
    </section>
  )
}

export function Field({
  label,
  children,
}: {
  label: string
  children: ReactNode
}) {
  return (
    <label className="block min-w-0">
      <span className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.08em] text-[#5c6b78]">{label}</span>
      {children}
    </label>
  )
}

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`input ${props.className ?? ''}`} />
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={`input ${props.className ?? ''}`} />
}

export function TextArea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={`input min-h-20 ${props.className ?? ''}`} />
}

export function EmptyState({ title, detail, action }: { title: string; detail: string; action?: ReactNode }) {
  return (
    <div className="panel p-5">
      <div className="font-semibold text-[#0b1c2c]">{title}</div>
      <p className="mt-1 text-sm text-[#5c6b78]">{detail}</p>
      {action ? <div className="mt-3">{action}</div> : null}
    </div>
  )
}

export function Button({
  tone = 'ghost',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: 'amber' | 'navy' | 'ghost' }) {
  const cls = tone === 'amber' ? 'btn-amber' : tone === 'navy' ? 'btn-navy' : 'btn-ghost'
  return <button type={props.type ?? 'button'} {...props} className={`btn ${cls} ${props.className ?? ''}`} />
}

export function Kpi({
  label,
  value,
  hint,
  tone,
}: {
  label: string
  value: string
  hint?: string
  tone?: 'good' | 'warn' | 'bad'
}) {
  const color = tone === 'good' ? 'text-[#1f7a4d]' : tone === 'warn' ? 'text-[#b86e00]' : tone === 'bad' ? 'text-[#b42318]' : 'text-[#0b1c2c]'
  return (
    <div className="panel min-w-0 px-3 py-2">
      <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#5c6b78]">{label}</div>
      <div className={`tabular mt-1 truncate text-xl font-semibold ${color}`}>{value}</div>
      {hint ? <div className="mt-0.5 text-[11px] text-[#5c6b78]">{hint}</div> : null}
    </div>
  )
}

export function Flag({ flag }: { flag: 'green' | 'amber' | 'red' }) {
  const label = flag === 'green' ? 'On track' : flag === 'amber' ? 'Watch' : 'Over'
  return (
    <span className={`inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide flag-${flag}`}>
      <span className={`h-2 w-2 rounded-full ${flag === 'green' ? 'bg-[#1f7a4d]' : flag === 'amber' ? 'bg-[#b86e00]' : 'bg-[#b42318]'}`} />
      {label}
    </span>
  )
}

export function ScrollTable({ children }: { children: ReactNode }) {
  return <div className="max-w-full overflow-x-auto">{children}</div>
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string
  subtitle?: string
  actions?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div className="min-w-0">
        <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#0b1c2c]">{title}</h1>
        {subtitle ? <p className="text-sm text-[#5c6b78]">{subtitle}</p> : null}
      </div>
      {actions ? <div className="no-print flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  )
}

export function PrintBanner({
  company,
  location,
  title,
  meta,
}: {
  company: string
  location?: string
  title: string
  meta?: string
}) {
  return (
    <div className="print-only mb-4 border-b border-[#0b1c2c] pb-3">
      <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#5c6b78]">{company}</div>
      {location ? <div className="text-[11px] text-[#5c6b78]">{location}</div> : null}
      <div className="mt-1 font-[family-name:var(--font-display)] text-2xl font-bold text-[#0b1c2c]">{title}</div>
      {meta ? <div className="text-sm text-[#5c6b78]">{meta}</div> : null}
    </div>
  )
}

export function StatusPill({ label, tone }: { label: string; tone: 'good' | 'warn' | 'bad' | 'navy' | 'muted' }) {
  const cls =
    tone === 'good'
      ? 'bg-[#e8f6ee] text-[#1f7a4d]'
      : tone === 'warn'
        ? 'bg-[#fff4d6] text-[#b86e00]'
        : tone === 'bad'
          ? 'bg-[#fdecea] text-[#b42318]'
          : tone === 'navy'
            ? 'bg-[#0b1c2c] text-white'
            : 'bg-[#efe9dc] text-[#5c6b78]'
  return <span className={`inline-flex rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${cls}`}>{label}</span>
}
