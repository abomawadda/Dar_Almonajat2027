// Runs the real migrations on PGlite (Postgres compiled to WebAssembly) and executes requests
// the way PostgREST does: as the `authenticated`/`anon` role, with the caller's id in the
// settings, so row-level security applies. Shared by the demo and the test-suite.
import { PGlite } from '@electric-sql/pglite'
import { Rejected, type Query } from './types'

const ident = (s: string) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw new Error(`bad identifier: ${s}`)
  return `"${s}"`
}

export class PgRunner {
  readonly db: PGlite
  private constructor(db: PGlite) { this.db = db }

  static async create(shim: string, migrations: string[]) {
    const db = await PGlite.create()
    await db.exec(shim)
    for (const sql of migrations) await db.exec(sql)
    return new PgRunner(db)
  }

  private async as<T>(uid: string | null, sql: string, params: unknown[]): Promise<T> {
    try {
      return await this.db.transaction(async (tx) => {
        await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [uid ?? ''])
        await tx.exec(`set local role ${uid ? 'authenticated' : 'anon'}`)
        const r = await tx.query<{ j: string | null }>(sql, params)
        return JSON.parse(r.rows[0]?.j ?? 'null') as T
      })
    } catch (e) {
      const err = e as { code?: string; message: string }
      if (err.code === 'P0001' || err.code === '42501') throw new Rejected(err.message)
      throw e
    }
  }

  read<T>(uid: string | null, table: string, q: Query = {}): Promise<T[]> {
    const params: unknown[] = []
    const where: string[] = []
    const cond = (col: string, op: string, v: unknown, cast = '') => { params.push(v); where.push(`${ident(col)}${cast} ${op} $${params.length}`) }
    for (const [k, v] of Object.entries(q.eq ?? {})) {
      if (v === null) where.push(`${ident(k)} is null`)
      else cond(k, '=', String(v), '::text')
    }
    for (const [k, v] of Object.entries(q.gte ?? {})) cond(k, '>=', v)
    for (const [k, v] of Object.entries(q.lte ?? {})) cond(k, '<=', v)
    for (const [k, v] of Object.entries(q.in ?? {})) { params.push(v.map(String)); where.push(`${ident(k)}::text = any($${params.length}::text[])`) }
    const order = [q.order ?? []].flat().map((o) => { const [c, d] = o.split('.'); return `${ident(c!)} ${d === 'desc' ? 'desc' : 'asc'}` })
    const cols = q.columns ? q.columns.split(',').map((c) => ident(c.trim())).join(', ') : '*'
    return this.as(uid, `select coalesce(json_agg(t), '[]')::text as j from (select ${cols} from public.${ident(table)}
      ${where.length ? `where ${where.join(' and ')}` : ''} ${order.length ? `order by ${order.join(', ')}` : ''} limit ${Math.floor(q.limit ?? 1000)}) t`, params)
  }

  call<T>(uid: string | null, fn: string, args: Record<string, unknown> = {}): Promise<T> {
    const keys = Object.keys(args).filter((k) => args[k] !== undefined)
    const list = keys.map((k, i) => `${ident(k)} => $${i + 1}`).join(', ')
    return this.as(uid, `select to_json(public.${ident(fn)}(${list}))::text as j`, keys.map((k) => args[k]))
  }
}
