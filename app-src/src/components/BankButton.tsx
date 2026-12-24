import { Check, PiggyBank } from 'lucide-react'
import { money, uid } from '../lib/format'
import { toast } from '../lib/toast'
import { useStore } from '../store/context'
import type { SavingsModule } from '../typesOps'
import { Button } from './ui'

/** Records a decision so its dollars move from "waiting" to "booked" on the portfolio. */
export function BankButton({ module, savingsKey, jobId, title, amount, detail, onApply, label = 'Apply and book' }: { module: SavingsModule; savingsKey: string; jobId: string; title: string; amount: number; detail: string; onApply?: () => boolean; label?: string }) {
  const { state, dispatch } = useStore()
  const held = state.savings.find((row) => row.key === savingsKey)
  if (held) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="inline-flex items-center gap-1 font-bold text-good">
          <Check size={16} /> {money(held.amount)} booked
        </span>
        <button type="button" className="text-[13px] text-muted underline" onClick={() => dispatch({ type: 'removeSavings', id: held.id })}>
          Undo booking
        </button>
      </div>
    )
  }
  return (
    <Button
      tone="amber"
      className="min-h-11"
      disabled={amount < 1}
      data-testid={`bank-${module}`}
      onClick={() => {
        if (onApply && !onApply()) return
        if (dispatch({ type: 'bankSavings', entry: { id: uid('sv'), key: savingsKey, module, jobId, title, amount: Math.round(amount), at: new Date().toISOString(), detail } })) toast(`${money(amount)} booked to the portfolio.`)
      }}
    >
      <PiggyBank size={16} /> {label}
    </Button>
  )
}
