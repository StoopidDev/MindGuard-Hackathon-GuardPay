// End-to-end check against the real Supabase project, using only what the browser has (anon key + demo logins).
// Resets the demo data before and after. Usage: npm run smoke
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'

const env = Object.fromEntries(
  readFileSync('.env', 'utf8').split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]))
const url = env.VITE_SUPABASE_URL, anon = env.VITE_SUPABASE_ANON_KEY

const R = (n: string) => `a0000000-0000-4000-8000-00000000${n}`
const FRIEND = R('0001'), NIGHT = R('0002'), SHOP = R('0003'), MEDIUM = R('0004'), HIGH = R('0005'), LISTED = R('0006')

let failed = 0
function check(name: string, ok: boolean, detail: unknown = '') {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(detail)}`)
}

const client = () => createClient(url, anon, { auth: { persistSession: false } })
async function login(k: string) {
  const c = client()
  const { error } = await c.auth.signInWithPassword({ email: `${k}@demo.guardpay.test`, password: env.VITE_DEMO_PASSWORD })
  if (error) throw new Error(`login ${k}: ${error.message}`)
  return c
}
async function main_(c: SupabaseClient) {
  const { data, error } = await c.from('accounts').select('id,name,available,held')
  if (error) throw new Error(error.message)
  return data!.find((a) => a.name === 'บัญชีหลัก')!
}
async function score(c: SupabaseClient, sender: string, recipient: string, amount: number, extra: object = {},
                     ageBand = '15-17', key: string = crypto.randomUUID()) {
  const { data, error } = await c.functions.invoke('score-transfer', {
    body: { sender_account_id: sender, recipient_account_id: recipient, amount, age_band: ageBand, idempotency_key: key, ...extra },
  })
  if (error) {
    const body = await (error as any).context?.json?.().catch(() => null)
    return { error: body?.error ?? error.message, status: (error as any).context?.status }
  }
  return data as any
}

const u15 = await login('u15'), u17 = await login('u17'), u19 = await login('u19'), rev = await login('reviewer')
{ const { error } = await u15.rpc('demo_reset'); check('demo_reset', !error, error) }

const a15 = await main_(u15), a19 = await main_(u19), a17 = await main_(u17)

for (const [name, acc, level, status] of [
  ['friend', FRIEND, 'low', 'completed'], ['round-night friend', NIGHT, 'low', 'completed'], ['new shop', SHOP, 'low', 'completed'],
  ['medium', MEDIUM, 'medium', 'held'], ['high', HIGH, 'high', 'awaiting_review'], ['official list', LISTED, 'blocked', 'blocked'],
] as const) {
  const r = await score(u15, a15.id, acc, 10000)
  check(`15-17 -> ${name}: ${level}/${status}`, r.level === level && r.transaction?.status === status, r)
}
{ const a = await main_(u15); check('balances after: 3 completed, 2 held', a.available === 500000 - 50000 && a.held === 20000, a) }

{
  const r = await score(u19, a19.id, MEDIUM, 10000, {}, '18+')
  check('18+ medium: warned, no wait', r.level === 'medium' && r.next_action === 'confirm' && r.hold_minutes === 0, r)
  const c = await u19.rpc('confirm_transfer', { p_tx: r.transaction?.id })
  check('18+ medium: confirm straight away completes', c.data?.status === 'completed', c.error ?? c.data)
}
{ const r = await score(u19, a19.id, LISTED, 10000, {}, '18+'); check('18+: official list blocked', r.level === 'blocked', r) }

{ const r = await score(u15, a15.id, FRIEND, 10000, { birth_date: '2010-01-01' }); check('extra field rejected', r.error === 'unexpected_fields', r) }
{ const r = await score(u15, a17.id, FRIEND, 10000); check("cannot send from another user's account", r.error === 'sender_not_owned', r) }
{ const r = await score(u15, a15.id, FRIEND, 10000, {}, '18+'); check('cannot claim another age band', r.error === 'age_band_mismatch', r) }
{ const r = await score(u15, a15.id, FRIEND, 99999999); check('amount above balance rejected', r.error === 'insufficient_funds', r) }

// Real concurrency: same idempotency key fired in parallel debits once.
{
  const before = await main_(u17), key = crypto.randomUUID()
  const rs = await Promise.all(Array.from({ length: 4 }, () => score(u17, before.id, FRIEND, 7000, {}, '15-17', key)))
  const after = await main_(u17)
  check('4 parallel calls, one key -> one debit', new Set(rs.map((r) => r.transaction?.id)).size === 1 && after.available === before.available - 7000, { rs, after })
}

// Medium: cooling-off, then parallel confirm + cancel -> only one applies.
{
  const r = await score(u17, a17.id, MEDIUM, 5000)
  const early = await u17.rpc('confirm_transfer', { p_tx: r.transaction.id })
  check('cannot confirm during cooling-off', Boolean(early.error), early.data)
  await u17.rpc('demo_advance', { p_minutes: 60 })
  const before = await main_(u17)
  const [c1, c2] = await Promise.all([u17.rpc('confirm_transfer', { p_tx: r.transaction.id }), u17.rpc('cancel_transfer', { p_tx: r.transaction.id })])
  const after = await main_(u17)
  check('parallel confirm/cancel -> exactly one applies', [c1, c2].filter((x) => !x.error).length === 1 && after.held === before.held - 5000, { c1: c1.error?.message, c2: c2.error?.message, before, after })
}

// RLS
{ const { data } = await u17.from('accounts').select('id'); check("cannot read other users' accounts", !data!.some((a) => a.id === a15.id), data) }
{ const { error } = await u15.from('accounts').update({ available: 999999999 }).eq('id', a15.id); check('client cannot update balances', Boolean(error), 'update succeeded') }
for (const t of ['eval_labels', 'audit_log', 'recipient_profiles']) {
  const { data, error } = await u15.from(t).select('*'); check(`client cannot read ${t}`, Boolean(error), data)
}
{ const { data, error } = await client().from('transactions').select('*'); check('anon without login reads nothing', Boolean(error) || data!.length === 0, data) }
{ const { error } = await u15.rpc('reviewer_queue'); check('user cannot open reviewer queue', Boolean(error), 'allowed') }
{
  const { error } = await u15.rpc('apply_decision', { p_actor: a15.id, p_sender: a15.id, p_recipient: HIGH, p_amount: 1, p_key: 'x'.repeat(10), p_age_band: '15-17', p_level: 'low', p_score: 0, p_reasons: [], p_latency_ms: 1, p_hold_minutes: 1, p_reconfirm_minutes: 1, p_review_minutes: 1 })
  check('client cannot call apply_decision', Boolean(error), 'allowed')
}

// Reviewer: approve, reject, expire
{
  const t2 = await score(u15, a15.id, HIGH, 11000), t3 = await score(u15, a15.id, HIGH, 12000)
  const q = await rev.rpc('reviewer_queue')
  check('reviewer sees 3 masked items', q.data?.length === 3 && q.data.every((i: any) => i.recipient_masked.startsWith('xxx-') && !('sender_account_id' in i)), q.error ?? q.data)
  const ap = await rev.rpc('reviewer_decide', { p_tx: t2.transaction.id, p_approve: true })
  const rj = await rev.rpc('reviewer_decide', { p_tx: t3.transaction.id, p_approve: false })
  check('approve -> awaiting_reconfirm, reject -> cancelled', ap.data?.status === 'awaiting_reconfirm' && rj.data?.status === 'cancelled', { ap, rj })
  const done = await u15.rpc('confirm_transfer', { p_tx: t2.transaction.id })
  check('approved transfer completes on reconfirm', done.data?.status === 'completed', done.error ?? done.data)
  await u15.rpc('demo_advance', { p_minutes: 24 * 60 })
  const a = await main_(u15)
  check('silent 24 h -> expired, nothing left held', a.held === 0, a)
}

{ const s = await rev.rpc('dashboard_stats'); check('dashboard stats (latency, experiment)', !s.error && s.data.latency.n > 0, s.error ?? s.data); if (s.data) console.log('      latency ms:', s.data.latency) }
{ const e = await rev.from('eval_runs').select('*').limit(1); check('dashboard reads eval summary', !e.error && e.data!.length === 1, e.error ?? e.data) }

{ const { error } = await u15.rpc('demo_reset'); const a = await main_(u15); check('final reset restores balance', !error && a.available === 500000 && a.held === 0, error ?? a) }

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed')
process.exit(failed ? 1 : 0)
