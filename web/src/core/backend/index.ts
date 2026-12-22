import type { Backend } from './types'

// The comparison is resolved at build time, so a production bundle never contains the demo database.
export const backend: Backend = import.meta.env.VITE_BACKEND === 'demo' ? (await import('./demo')).backend : (await import('./supabase')).backend
export * from './types'
