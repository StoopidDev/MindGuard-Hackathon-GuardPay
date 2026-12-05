import { beforeEach, describe, expect, it } from 'vitest'
import { as, apply, balances, makeDb, mainAccount, R, USERS, type Db } from './harness'

let db: Db
let a15: string
beforeEach(async () => {
  db = await makeDb()
  a15 = await mainAccount(db, USERS.u15)
})

const advance = (min: number) => as(db, 'authenticated', USERS.u15, 'select public.demo_advance($1)', [min])

describe('money', () => {
  it('same idempotency_key twice debits once', async () => {
    const t1 = await apply(db, USERS.u15, a15, R.friend, 10000, 'key-00000001', 'low')
    const t2 = await apply(db, USERS.u15, a15, R.friend, 10000, 'key-00000001', 'low')
    expect(t2.id).toBe(t1.id)
    expect(t2.replayed).toBe(true)
    expect(await balances(db, a15)).toEqual({ available: 490000, held: 0 })
    expect((await balances(db, R.friend)).available).toBe(10000)
  })

  it('rejects amount above available; available never negative', async () => {
    await expect(apply(db, USERS.u15, a15, R.friend, 500001, 'key-00000002', 'low')).rejects.toThrow(/insufficient_funds/)
    await expect(db.query('update public.accounts set available = -1 where id = $1', [a15])).rejects.toThrow()
    expect(await balances(db, a15)).toEqual({ available: 500000, held: 0 })
  })

  it('hold -> cancel restores the exact amount', async () => {
    const tx = await apply(db, USERS.u15, a15, R.medium, 12345, 'key-00000003', 'medium', 2, ['youth_fan_in', 'fast_outflow'])
    expect(tx.status).toBe('held')
    expect(await balances(db, a15)).toEqual({ available: 500000 - 12345, held: 12345 })
    await as(db, 'authenticated', USERS.u15, 'select public.cancel_transfer($1)', [tx.id])
    expect(await balances(db, a15)).toEqual({ available: 500000, held: 0 })
  })

  it('hold -> cooling-off -> reconfirm -> complete moves the exact amount', async () => {
    const tx = await apply(db, USERS.u15, a15, R.medium, 7777, 'key-00000004', 'medium', 2)
    await expect(as(db, 'authenticated', USERS.u15, 'select public.confirm_transfer($1)', [tx.id])).rejects.toThrow(/invalid_state/)
    await advance(60)
    await as(db, 'authenticated', USERS.u15, 'select public.confirm_transfer($1)', [tx.id])
    expect(await balances(db, a15)).toEqual({ available: 500000 - 7777, held: 0 })
    expect((await balances(db, R.medium)).available).toBe(7777)
  })

  it('reconfirm window missed -> expired, funds released', async () => {
    const tx = await apply(db, USERS.u15, a15, R.medium, 5000, 'key-00000005', 'medium', 2)
    await advance(121)
    const s = await db.query<{ status: string }>('select status from public.transactions where id = $1', [tx.id])
    expect(s.rows[0].status).toBe('expired')
    expect(await balances(db, a15)).toEqual({ available: 500000, held: 0 })
  })

  it('a second confirm/cancel on the same transaction does not apply', async () => {
    // PGlite is single-connection, so this checks the state guard; row locks (FOR UPDATE)
    // make the same guard hold under real concurrency in Postgres.
    const tx = await apply(db, USERS.u15, a15, R.medium, 9000, 'key-00000006', 'medium', 2)
    await advance(60)
    await as(db, 'authenticated', USERS.u15, 'select public.confirm_transfer($1)', [tx.id])
    await expect(as(db, 'authenticated', USERS.u15, 'select public.cancel_transfer($1)', [tx.id])).rejects.toThrow(/invalid_state/)
    await expect(as(db, 'authenticated', USERS.u15, 'select public.confirm_transfer($1)', [tx.id])).rejects.toThrow(/invalid_state/)
    expect(await balances(db, a15)).toEqual({ available: 491000, held: 0 })
    expect((await balances(db, R.medium)).available).toBe(9000)
  })

  it('high: reviewer silent 24 h -> expired, funds released', async () => {
    const tx = await apply(db, USERS.u15, a15, R.high, 30000, 'key-00000007', 'high', 4)
    expect(tx.status).toBe('awaiting_review')
    await advance(24 * 60)
    const s = await db.query<{ status: string }>('select status from public.transactions where id = $1', [tx.id])
    expect(s.rows[0].status).toBe('expired')
    expect(await balances(db, a15)).toEqual({ available: 500000, held: 0 })
  })

  it('high: reviewer approves -> user reconfirms; reviewer rejects -> cancelled', async () => {
    const t1 = await apply(db, USERS.u15, a15, R.high, 1000, 'key-00000008', 'high', 4)
    const t2 = await apply(db, USERS.u15, a15, R.high, 2000, 'key-00000009', 'high', 4)
    await as(db, 'authenticated', USERS.reviewer, 'select public.reviewer_decide($1, true)', [t1.id])
    await as(db, 'authenticated', USERS.reviewer, 'select public.reviewer_decide($1, false)', [t2.id])
    await as(db, 'authenticated', USERS.u15, 'select public.confirm_transfer($1)', [t1.id])
    expect(await balances(db, a15)).toEqual({ available: 499000, held: 0 })
  })

  it('destination added to the official list during the hold -> confirm blocks, funds return to sender', async () => {
    const tx = await apply(db, USERS.u15, a15, R.medium, 8000, 'key-00000018', 'medium', 50, ['youth_fan_in', 'fast_outflow'])
    await advance(60)
    // The list is updated by the authority while the transfer is held.
    await db.query('update public.recipient_profiles set on_official_list = true where account_id = $1', [R.medium])
    const [{ r }] = await as<{ r: any }>(db, 'authenticated', USERS.u15, 'select public.confirm_transfer($1) as r', [tx.id])
    expect(r.status).toBe('blocked')
    expect(await balances(db, a15)).toEqual({ available: 500000, held: 0 })
    expect((await balances(db, R.medium)).available).toBe(0)
    const audit = await db.query<{ event: string }>('select event from public.audit_log where tx_id = $1 order by id', [tx.id])
    expect(audit.rows.map((x) => x.event)).toContain('blocked_on_confirm_official_list')
    // A blocked transaction can no longer be confirmed or cancelled.
    await expect(as(db, 'authenticated', USERS.u15, 'select public.confirm_transfer($1)', [tx.id])).rejects.toThrow(/invalid_state/)
  })

  it('high: approved by reviewer, then listed before reconfirm -> blocked, funds returned', async () => {
    const tx = await apply(db, USERS.u15, a15, R.high, 6000, 'key-00000019', 'high', 75)
    await as(db, 'authenticated', USERS.reviewer, 'select public.reviewer_decide($1, true)', [tx.id])
    await db.query('update public.recipient_profiles set on_official_list = true where account_id = $1', [R.high])
    const [{ r }] = await as<{ r: any }>(db, 'authenticated', USERS.u15, 'select public.confirm_transfer($1) as r', [tx.id])
    expect(r.status).toBe('blocked')
    expect(await balances(db, a15)).toEqual({ available: 500000, held: 0 })
    expect((await balances(db, R.high)).available).toBe(0)
  })

  it('blocked never moves money', async () => {
    const tx = await apply(db, USERS.u15, a15, R.listed, 1000, 'key-00000010', 'blocked', 0, ['official_list'])
    expect(tx.status).toBe('blocked')
    expect(await balances(db, a15)).toEqual({ available: 500000, held: 0 })
  })
})

describe('RLS / security', () => {
  it('service role has the table access the server side needs', async () => {
    await expect(as(db, 'service_role', null, 'select age_band, role from public.profiles')).resolves.toHaveLength(4)
    await expect(as(db, 'service_role', null,
      'insert into public.eval_runs(n, precision, recall, false_positive_rate) values (1, 1, 1, 0)')).resolves.toBeDefined()
  })

  it('user A cannot read user B accounts or transactions', async () => {
    const a17 = await mainAccount(db, USERS.u17)
    await apply(db, USERS.u17, a17, R.friend, 1000, 'key-00000011', 'low')
    const acc = await as(db, 'authenticated', USERS.u15, 'select id from public.accounts')
    expect(acc.map((r: any) => r.id)).not.toContain(a17)
    expect(acc).toHaveLength(2) // own main + savings
    expect(await as(db, 'authenticated', USERS.u15, 'select * from public.transactions')).toHaveLength(0)
    expect(await as(db, 'authenticated', USERS.u17, 'select * from public.transactions')).toHaveLength(1)
    await expect(as(db, 'authenticated', USERS.u15, 'select public.cancel_transfer($1)', ['00000000-0000-4000-8000-000000000000']))
      .rejects.toThrow(/not_found/)
  })

  it('reviewer reads only awaiting_review items, masked, and no table access', async () => {
    await apply(db, USERS.u15, a15, R.friend, 1000, 'key-00000012', 'low')
    await apply(db, USERS.u15, a15, R.high, 1000, 'key-00000013', 'high', 4, ['youth_fan_in'])
    const q = await as(db, 'authenticated', USERS.reviewer, 'select * from public.reviewer_queue()')
    expect(q).toHaveLength(1)
    expect(Object.keys(q[0]).sort()).toEqual(
      ['age_band', 'amount', 'decision_deadline', 'demo_created_at', 'id', 'level', 'reason_codes', 'recipient_masked', 'score'])
    expect(q[0].recipient_masked).toMatch(/^xxx-/)
    expect(await as(db, 'authenticated', USERS.reviewer, 'select * from public.transactions')).toHaveLength(0)
    await expect(as(db, 'authenticated', USERS.u15, 'select * from public.reviewer_queue()')).rejects.toThrow(/forbidden/)
    await expect(as(db, 'authenticated', USERS.u15, 'select public.dashboard_stats()')).rejects.toThrow(/forbidden/)
  })

  it('client cannot write accounts, transactions, eval_labels; nobody can update/delete audit_log', async () => {
    for (const sql of [
      `update public.accounts set available = 99999999`,
      `insert into public.transactions(sender_account_id, recipient_account_id, amount, idempotency_key, status, level, age_band, demo_created_at)
         values ('${a15}', '${R.friend}', 1, 'x', 'completed', 'low', '15-17', now())`,
      `insert into public.eval_labels values ('${R.friend}', true)`,
      `update public.eval_labels set is_risky = false`,
      `delete from public.audit_log`,
    ]) {
      await expect(as(db, 'authenticated', USERS.u15, sql), sql).rejects.toThrow(/permission denied/)
    }
    await apply(db, USERS.u15, a15, R.friend, 1000, 'key-00000014', 'low')
    for (const role of ['authenticated', 'service_role'] as const) {
      await expect(as(db, role, null, 'update public.audit_log set event = $1', ['x'])).rejects.toThrow(/permission denied/)
      await expect(as(db, role, null, 'delete from public.audit_log')).rejects.toThrow(/permission denied/)
    }
  })

  it('client cannot call apply_decision or recipient_context directly', async () => {
    await expect(as(db, 'authenticated', USERS.u15,
      `select public.apply_decision($1,$2,$3,1000,'key-00000015','15-17','low',0,'{}',1,60,60,1440)`,
      [USERS.u15, a15, R.high])).rejects.toThrow(/permission denied/)
    await expect(as(db, 'authenticated', USERS.u15, 'select public.recipient_context($1,$2,$3)', [USERS.u15, a15, R.high]))
      .rejects.toThrow(/permission denied/)
  })

  it('a self-signed-up user (no profile) cannot use demo controls', async () => {
    const stranger = '00000000-0000-4000-8000-0000000000ff'
    await db.query('insert into auth.users(id) values ($1)', [stranger])
    await expect(as(db, 'authenticated', stranger, 'select public.demo_reset()')).rejects.toThrow(/forbidden/)
    await expect(as(db, 'authenticated', stranger, 'select public.demo_advance(60)')).rejects.toThrow(/forbidden/)
    expect(await as(db, 'authenticated', stranger, 'select * from public.list_recipients()')).toHaveLength(0)
    expect(await as(db, 'authenticated', stranger, 'select * from public.accounts')).toHaveLength(0)
  })

  it('anon key without login reads nothing', async () => {
    for (const t of ['profiles', 'accounts', 'transactions', 'recipient_profiles', 'eval_labels', 'audit_log', 'experiment_events']) {
      await expect(as(db, 'anon', null, `select * from public.${t}`)).rejects.toThrow(/permission denied/)
    }
    await expect(as(db, 'anon', null, 'select * from public.list_recipients()')).rejects.toThrow(/permission denied/)
  })

  it('recipient profiles and labels are hidden from logged-in users too', async () => {
    for (const t of ['recipient_profiles', 'eval_labels', 'audit_log', 'experiment_events']) {
      await expect(as(db, 'authenticated', USERS.u15, `select * from public.${t}`)).rejects.toThrow(/permission denied/)
    }
    const r = await as(db, 'authenticated', USERS.u15, 'select * from public.list_recipients()')
    expect(Object.keys(r[0]).sort()).toEqual(['id', 'masked_no', 'name'])
  })

  it('experiment choice is logged with the transaction variant', async () => {
    const tx = await apply(db, USERS.u15, a15, R.medium, 1000, 'key-00000016', 'medium', 2)
    expect(['guardpay', 'generic']).toContain(tx.warning_variant)
    await as(db, 'authenticated', USERS.u15, `select public.log_choice($1, 'cancel')`, [tx.id])
    const ev = await db.query<{ variant: string; choice: string }>('select variant, choice from public.experiment_events')
    expect(ev.rows).toEqual([{ variant: tx.warning_variant, choice: 'cancel' }])
    expect(await balances(db, a15)).toEqual({ available: 500000, held: 0 })
  })

  it('ai_scores: service role writes, users cannot read or write, reviewer reads via function, demo_reset clears', async () => {
    const tx = await apply(db, USERS.u15, a15, R.high, 1000, 'key-00000020', 'high', 75)
    await as(db, 'service_role', null,
      `insert into public.ai_scores(tx_id, model_version, probability, top_factors) values ($1, 'test', 0.9, '[]')`, [tx.id])
    await expect(as(db, 'authenticated', USERS.u15, 'select * from public.ai_scores')).rejects.toThrow(/permission denied/)
    await expect(as(db, 'anon', null, 'select * from public.ai_scores')).rejects.toThrow(/permission denied/)
    await expect(as(db, 'authenticated', USERS.u15,
      `insert into public.ai_scores(tx_id, model_version, probability) values ($1, 'x', 0.1)`, [tx.id])).rejects.toThrow(/permission denied/)
    await expect(as(db, 'authenticated', USERS.u15, 'select * from public.reviewer_ai_scores()')).rejects.toThrow(/forbidden/)
    await expect(as(db, 'anon', null, 'select * from public.reviewer_ai_scores()')).rejects.toThrow(/permission denied/)
    const rows = await as(db, 'authenticated', USERS.reviewer, 'select * from public.reviewer_ai_scores()')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ tx_id: tx.id, level: 'high', status: 'awaiting_review' })
    expect(rows[0].recipient_masked).toMatch(/^xxx-/)
    // Shadow mode: the score changed nothing on the transaction.
    const t = await db.query<{ level: string; status: string }>('select level, status from public.transactions where id = $1', [tx.id])
    expect(t.rows[0]).toEqual({ level: 'high', status: 'awaiting_review' })
    await as(db, 'authenticated', USERS.u15, 'select public.demo_reset()')
    expect((await db.query('select * from public.ai_scores')).rows).toHaveLength(0)
  })

  it('demo_reset restores balances and clock', async () => {
    await apply(db, USERS.u15, a15, R.friend, 1000, 'key-00000017', 'low')
    await advance(60)
    await as(db, 'authenticated', USERS.u15, 'select public.demo_reset()')
    expect(await balances(db, a15)).toEqual({ available: 500000, held: 0 })
    const c = await db.query<{ offset_seconds: string }>('select offset_seconds from public.demo_clock')
    expect(Number(c.rows[0].offset_seconds)).toBe(0)
  })
})
