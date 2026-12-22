import { useSyncExternalStore } from 'react'

type Tone = 'ok' | 'bad' | 'wait'
let list: { id: number; text: string; tone: Tone }[] = []
let next = 1
const subs = new Set<() => void>()
const emit = (l: typeof list) => { list = l; subs.forEach((s) => s()) }

export function toast(text: string, tone: Tone = 'ok') {
  const id = next++
  emit([...list.slice(-2), { id, text, tone }])
  setTimeout(() => emit(list.filter((t) => t.id !== id)), tone === 'bad' ? 7000 : 3500)
}
export function Toasts() {
  const items = useSyncExternalStore((s) => { subs.add(s); return () => subs.delete(s) }, () => list)
  // a manual popover sits in the top layer, above open dialogs
  return <div className="toasts" role="status" aria-live="polite" popover="manual" ref={(el) => { if (el && items.length) { el.hidePopover(); el.showPopover() } }}>
    {items.map((t) => <p key={t.id} className={`toast toast-${t.tone}`}>{t.text}</p>)}
  </div>
}
