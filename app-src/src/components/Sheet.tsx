import { X } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'

/** Full screen on a phone, right-hand sheet on a desktop. Traps Escape and restores focus. */
export function Sheet({ title, subtitle, onClose, children, footer, wide }: { title: string; subtitle?: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const panel = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  }, [onClose])
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    panel.current?.focus()
    document.body.style.overflow = 'hidden'
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        close.current()
      }
      if (event.key !== 'Tab' || !panel.current) return
      const items = [...panel.current.querySelectorAll<HTMLElement>('button:not(:disabled), input, select, textarea, a[href], summary')].filter((item) => item.offsetParent !== null)
      const first = items[0]
      const last = items[items.length - 1]
      if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) {
        event.preventDefault()
        last?.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first?.focus()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      document.body.style.overflow = ''
      before?.focus?.()
    }
  }, [])
  return (
    <div className="no-print fixed inset-0 z-[60] flex justify-end">
      <button type="button" className="absolute inset-0 hidden bg-black/50 sm:block" onClick={onClose} aria-label="Close" tabIndex={-1} />
      <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className={`relative flex h-full w-full flex-col bg-paper shadow-2xl outline-none ${wide ? 'sm:max-w-3xl' : 'sm:max-w-lg'}`}>
        <div className="flex items-center justify-between gap-3 bg-navy px-4 py-3 text-white">
          <div className="min-w-0">
            <h2 className="font-[family-name:var(--font-display)] text-lg font-bold leading-tight">{title}</h2>
            {subtitle ? <p className="truncate text-[12px] text-[#a9bccd]">{subtitle}</p> : null}
          </div>
          <button type="button" className="grid h-11 w-11 shrink-0 place-items-center rounded hover:bg-white/10" onClick={onClose} aria-label="Close">
            <X size={22} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-3 sm:p-4">{children}</div>
        {footer ? <div className="border-t border-line bg-white p-3">{footer}</div> : null}
      </div>
    </div>
  )
}
