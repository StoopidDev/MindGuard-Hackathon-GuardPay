// In-process Postgres (PGlite) with small stubs for the parts of Supabase the migrations rely on:
// roles anon / authenticated / service_role, auth.users and auth.uid().
import { PGlite } from '@electric-sql/pglite'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const MIGRATIONS = join(__dirname, '..', '..', 'supabase', 'migrations')

export const USERS = {
  u15: '00000000-0000-4000-8000-000000000015',
  u17: '00000000-0000-4000-8000-000000000017',
  u19: '00000000-0000-4000-8000-000000000019',
  reviewer: '00000000-0000-4000-8000-0000000000aa',
} as const

export const R = {
  friend: 'a0000000-0000-4000-8000-000000000001',
  roundNightFriend: 'a0000000-0000-4000-8000-000000000002',
  newShop: 'a0000000-0000-4000-8000-000000000003',
  medium: 'a0000000-0000-4000-8000-000000000004',
  high: 'a0000000-0000-4000-8000-000000000005',
  listed: 'a0000000-0000-4000-8000-000000000006',
} as const

export async function makeDb() {
  const db = new PGlite()
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated, service_role;
    grant usage on schema public to anon, authenticated, service_role;
  `)
  for (const f of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(join(MIGRATIONS, f), 'utf8'))
  }
  // Supabase default: service_role has table privileges (and bypasses RLS).
  await db.exec(`grant select, insert, update, delete on all tables in schema public to service_role;
                 grant usage on all sequences in schema public to service_role;
                 revoke update, delete, truncate on public.audit_log from service_role;`)
  for (const [key, id] of Object.entries(USERS)) {
    await db.query('insert into auth.users(id) values ($1)', [id])
    await db.query('select public.demo_attach_user($1, $2)', [id, key])
  }
  return db
}

export type Db = Awaited<ReturnType<typeof makeDb>>

/** Run a query as a client role. uid = null means no logged-in user. */
export async function as<T = any>(db: Db, role: 'anon' | 'authenticated' | 'service_role', uid: string | null,
                                  sql: string, params: unknown[] = []): Promise<T[]> {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false);`)
  try {
    const r = await db.query<T>(sql, params)
    return r.rows
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`)
  }
}

export async function mainAccount(db: Db, uid: string): Promise<string> {
  const r = await db.query<{ id: string }>(`select id from public.accounts where owner_id = $1 and name = 'บัญชีหลัก'`, [uid])
  return r.rows[0].id
}

export async function balances(db: Db, id: string) {
  const r = await db.query<{ available: string; held: string }>('select available, held from public.accounts where id = $1', [id])
  return { available: Number(r.rows[0].available), held: Number(r.rows[0].held) }
}

/** Calls apply_decision the way the Edge Function does (service role). */
export async function apply(db: Db, uid: string, sender: string, recipient: string, amount: number, key: string,
                            level: string, score = 0, reasons: string[] = [], ageBand = '15-17') {
  const rows = await as<{ r: any }>(db, 'service_role', null,
    `select public.apply_decision($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,60,60,1440) as r`,
    [uid, sender, recipient, amount, key, ageBand, level, score, reasons, 3])
  return rows[0].r
}
