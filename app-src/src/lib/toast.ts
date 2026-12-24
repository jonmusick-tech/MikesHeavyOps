export type ToastTone = 'good' | 'warn' | 'bad'

export interface Toast {
  id: number
  tone: ToastTone
  text: string
}

type Listener = (toast: Toast) => void

const listeners = new Set<Listener>()
let nextId = 1

export function toast(text: string, tone: ToastTone = 'good'): void {
  const row = { id: nextId++, tone, text }
  for (const listener of listeners) listener(row)
}

export function onToast(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
