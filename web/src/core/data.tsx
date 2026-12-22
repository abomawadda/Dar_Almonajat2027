// Everything a screen needs from the server: useRead (tables/views), useFn (read functions),
// useCommand (writes), useMe (identity and permissions).
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { Offline, Rejected, backend, type Query } from './backend'
import { flush, openOutbox, send } from './outbox'
import { toast } from '@/ui/toast'

const CACHE = 'cache:v1'
export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 20_000, gcTime: 864e5, networkMode: 'always', retry: (n, e) => !(e instanceof Rejected) && navigator.onLine && n < 2 } }
})

// Keep the last answers on the device so the screens open without a connection.
interface Saved { uid: string; rows: { k: unknown[]; d: unknown; t: number }[] }
function restore(uid: string) {
  try {
    const s: Saved = JSON.parse(localStorage.getItem(CACHE) ?? 'null')
    if (s?.uid === uid) for (const r of s.rows) queryClient.setQueryData(r.k, r.d, { updatedAt: r.t })
  } catch { localStorage.removeItem(CACHE) }
}
function persist(uid: string) {
  const rows = queryClient.getQueryCache().getAll().filter((q) => q.state.status === 'success').map((q) => ({ k: [...q.queryKey], d: q.state.data, t: q.state.dataUpdatedAt })).sort((a, b) => b.t - a.t).slice(0, 80)
  try { localStorage.setItem(CACHE, JSON.stringify({ uid, rows } satisfies Saved)) } catch { /* storage full: offline copy is best-effort */ }
}

export interface Me {
  id: string; role: string; role_label: string; full_name: string
  teacher_id: string | null; guardian_id: string | null; student_id: string | null; permissions: string[]
}
type Auth = { state: 'loading' } | { state: 'out' } | { state: 'unlinked' } | { state: 'error'; message: string } | { state: 'in'; me: Me }
const AuthContext = createContext<Auth & { reload: () => void }>({ state: 'loading', reload: () => {} })

function AuthProvider({ children }: { children: ReactNode }) {
  const [auth, setAuth] = useState<Auth>({ state: 'loading' })
  const load = useCallback(async () => {
    try {
      const known: Me | null = JSON.parse(localStorage.getItem('me') ?? 'null')
      const uid = await backend.session().catch((e) => { if (e instanceof Offline && known) return known.id; throw e })
      openOutbox(uid)
      // no clear() here: a public page may already be waiting for its answer (a sign-out clears below)
      if (!uid) { localStorage.removeItem(CACHE); localStorage.removeItem('me'); setAuth({ state: 'out' }); return }
      try {
        const me = await backend.call<Me | null>('me')
        if (me) localStorage.setItem('me', JSON.stringify(me)); else localStorage.removeItem('me')
        if (me) restore(uid)
        setAuth(me ? { state: 'in', me } : { state: 'unlinked' })
      } catch (e) {
        if (!(e instanceof Offline) || known?.id !== uid) throw e
        restore(uid); setAuth({ state: 'in', me: known }) // offline: carry on as the last known self
      }
    } catch (e) { setAuth({ state: 'error', message: (e as Error).message }) }
  }, [])
  const uid = auth.state === 'in' ? auth.me.id : null
  useEffect(() => { void load(); return backend.onSessionChange(() => { queryClient.clear(); void load() }) }, [load])
  useEffect(() => {
    if (!uid) return
    const go = () => void flush().then((n) => { if (n) { toast(`أُرسلت ${n} عملية كانت بانتظار الاتصال`); void queryClient.invalidateQueries() } })
    const save = () => persist(uid)
    go()
    const t = setInterval(go, 30_000)
    addEventListener('online', go); addEventListener('pagehide', save); document.addEventListener('visibilitychange', save)
    return () => { clearInterval(t); removeEventListener('online', go); removeEventListener('pagehide', save); document.removeEventListener('visibilitychange', save) }
  }, [uid])
  return <AuthContext value={{ ...auth, reload: load }}>{children}</AuthContext>
}

export const DataProvider = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}><AuthProvider>{children}</AuthProvider></QueryClientProvider>
export const useAuth = () => useContext(AuthContext)
export function useMe() {
  const a = useContext(AuthContext)
  if (a.state !== 'in') throw new Error('useMe outside a signed-in screen')
  return { ...a.me, can: (p: string) => a.me.permissions.includes(p) }
}

export function useRead<T>(table: string, query: Query = {}, enabled = true) {
  const q = useQuery({ queryKey: ['read', table, query], queryFn: () => backend.read<T>(table, query), enabled })
  return { rows: q.data ?? [], loading: q.isPending && enabled, error: q.isError && !q.data ? (q.error as Error).message : null }
}
export function useFn<T>(fn: string, args: Record<string, unknown> = {}, opts: { enabled?: boolean; every?: number } = {}) {
  const q = useQuery({ queryKey: ['fn', fn, args], queryFn: () => backend.call<T>(fn, args), enabled: opts.enabled ?? true, refetchInterval: opts.every ?? false })
  return { data: q.data ?? null, loading: q.isPending && (opts.enabled ?? true), error: q.isError && !q.data ? (q.error as Error).message : null }
}

/** run(fn, args, 'done message') → the result, or undefined after showing why it failed. */
export function useCommand() {
  const client = useQueryClient()
  const [busy, setBusy] = useState(false)
  const run = useCallback(async <T = unknown,>(fn: string, args: Record<string, unknown>, done: string): Promise<{ value: T | null; queued: boolean } | undefined> => {
    setBusy(true)
    try {
      const r = await send<T>(fn, args, done)
      toast(r.queued ? 'حُفظ على الجهاز، يُرسل عند عودة الاتصال' : done, r.queued ? 'wait' : 'ok')
      if (!r.queued) await client.invalidateQueries()
      return r
    } catch (e) { toast((e as Error).message, 'bad'); return undefined } finally { setBusy(false) }
  }, [client])
  return { run, busy }
}
