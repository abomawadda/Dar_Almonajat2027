/** The one door to the server. Reads are RLS-filtered selects; writes are database functions. */
export type Scalar = string | number | boolean | null
export interface Query {
  columns?: string
  eq?: Record<string, Scalar>
  gte?: Record<string, string | number>
  lte?: Record<string, string | number>
  in?: Record<string, readonly (string | number)[]>
  /** e.g. 'date.desc' */
  order?: string | string[]
  limit?: number
}
export interface Backend {
  readonly kind: 'supabase' | 'demo'
  read<T>(table: string, query?: Query): Promise<T[]>
  call<T = unknown>(fn: string, args?: Record<string, unknown>): Promise<T>
  /** Resolves to the signed-in user id, or null. */
  session(): Promise<string | null>
  onSessionChange(cb: () => void): () => void
  signIn(login: string, password: string): Promise<void>
  /** Returns false when the address must be confirmed before signing in. */
  signUp(login: string, password: string): Promise<boolean>
  signOut(): Promise<void>
  upload(file: File): Promise<string>
  fileUrl(path: string): Promise<string>
}

/** The server said no, in words meant for the user. Retrying the same request will not help. */
export class Rejected extends Error {}
/** The server could not be reached; the request may be retried. */
export class Offline extends Error {
  constructor() { super('لا يوجد اتصال بالخادم، تحقّق من الإنترنت وحاول مرة أخرى') }
}
