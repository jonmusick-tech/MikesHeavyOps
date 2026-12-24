import { Mic } from 'lucide-react'
import { useUi } from './uiContext'

/** Small mic beside a form field. The note is logged in full, and its text can be dropped into the field. */
export function MicButton({ label, onText, taskId }: { label: string; onText: (text: string) => void; taskId?: string }) {
  const { openVoice } = useUi()
  return (
    <button type="button" className="inline-flex min-h-9 items-center gap-1 rounded border border-amber bg-[#fff8e1] px-2 text-[12px] font-bold text-navy hover:bg-amber" onClick={() => openVoice({ taskId, target: { label, onText } })} aria-label={`Speak into ${label}`}>
      <Mic size={14} /> Speak
    </button>
  )
}
