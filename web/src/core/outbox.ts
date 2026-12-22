// Offline queue. Only commands that are safe to send twice may enter it: attendance (sets a state)
// and recitation sessions (carry their own id). Everything else fails loudly when offline.
import { useSyncExternalStore } from 'react'
import { Offline, backend } from './backend'

const QUEUEABLE = new Set(['save_attendance', 'record_session'])
export interface Pending { id: string; fn: string; args: Record<string, unknown>; label: string; at: string; error?: string }

let owner: string | null = null
let items: Pending[] = []
let flushing: Promise<number> | null = null
const listeners = new Set<() => void>()
const key = () => `outbox:${owner}`
const set = (next: Pending[]) => { items = next; if (owner) localStorage.setItem(key(), JSON.stringify(next)); listeners.forEach((l) => l()) }

/** Each account has its own queue: work waiting on a shared device is never sent under another name. */
export function openOutbox(uid: string | null) {
  owner = uid
  let stored: Pending[] = []
  try { stored = uid ? JSON.parse(localStorage.getItem(`outbox:${uid}`) ?? '[]') : [] } catch { /* unreadable: start clean */ }
  items = stored; listeners.forEach((l) => l())
}
export const useOutbox = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => items)
/** What this device has recorded but not sent yet, so the lists show it as done. */
export function usePending(date: string) {
  const box = useOutbox().filter((i) => !i.error && i.args.p_date === date)
  return {
    marks: Object.assign({}, ...box.filter((i) => i.fn === 'save_attendance').map((i) => i.args.p_marks)) as Record<string, string>,
    recited: box.filter((i) => i.fn === 'record_session').map((i) => i.args.p_student as string)
  }
}
export const discard = (id: string) => set(items.filter((i) => i.id !== id))

export async function send<T>(fn: string, args: Record<string, unknown>, label: string): Promise<{ queued: boolean; value: T | null }> {
  const queue = () => { set([...items, { id: crypto.randomUUID(), fn, args, label, at: new Date().toISOString() }]); return { queued: true, value: null } }
  // keep order: while something is still waiting, later work waits behind it
  if (QUEUEABLE.has(fn) && (!navigator.onLine || items.some((i) => !i.error))) { const r = queue(); void flush(); return r }
  try { return { queued: false, value: await backend.call<T>(fn, args) } } catch (e) {
    if (e instanceof Offline && QUEUEABLE.has(fn)) return queue()
    throw e
  }
}

/** Sends what is waiting, oldest first. A refusal is kept and shown with its reason — never dropped silently. */
export function flush(): Promise<number> {
  return (flushing ??= (async () => {
    let sent = 0
    const me = owner
    for (const i of items.filter((x) => !x.error)) {
      if (owner !== me || !navigator.onLine) break
      try { await backend.call(i.fn, i.args); sent++; if (owner === me) discard(i.id) } catch (e) {
        if (e instanceof Offline || owner !== me) break
        set(items.map((x) => (x.id === i.id ? { ...x, error: (e as Error).message } : x)))
      }
    }
    return sent
  })().finally(() => { flushing = null }))
}
