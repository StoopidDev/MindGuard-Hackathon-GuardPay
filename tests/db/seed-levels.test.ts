// Same path as the score-transfer Edge Function minus HTTP: recipient_context -> scoreTransfer -> apply_decision.
import { beforeAll, describe, expect, it } from 'vitest'
import { as, makeDb, mainAccount, R, USERS, type Db } from './harness'
import { RULES, scoreTransfer } from '../../src/risk/score'

let db: Db
beforeAll(async () => { db = await makeDb() })

async function transfer(uid: string, ageBand: '15-17' | '18+', recipient: string, amount: number, key: string) {
  const sender = await mainAccount(db, uid)
  const [{ c: ctx }] = await as<{ c: any }>(db, 'service_role', null, 'select public.recipient_context($1,$2,$3) as c', [uid, sender, recipient])
  const r = scoreTransfer({ ageBand, amountSatang: amount, recentTotalSatang: Number(ctx.recent_total_24h),
                            sameOwner: ctx.same_owner, profile: ctx.profile })
  const [{ t }] = await as<{ t: any }>(db, 'service_role', null,
    'select public.apply_decision($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) as t',
    [uid, sender, recipient, amount, key, ageBand, r.level, r.score, [...r.reasons, ...r.logOnly], 1,
     r.holdMinutes ?? RULES.holdMinutes, RULES.reconfirmMinutes, RULES.reviewMinutes])
  return { level: r.level, status: t.status as string }
}

describe('each seed account gets the expected level', () => {
  it.each([
    ['friend', R.friend, 'low', 'completed'],
    ['round-night friend', R.roundNightFriend, 'low', 'completed'],
    ['new shop', R.newShop, 'low', 'completed'],
    ['medium', R.medium, 'medium', 'held'],
    ['high', R.high, 'high', 'awaiting_review'],
    ['official list', R.listed, 'blocked', 'blocked'],
  ])('15-17 -> %s', async (_n, acc, level, status) => {
    expect(await transfer(USERS.u17, '15-17', acc, 20000, `seed-${acc.slice(-4)}-17`)).toEqual({ level, status })
  })

  it('18+ medium: no cooling-off, can be confirmed straight away', async () => {
    expect((await transfer(USERS.u19, '18+', R.medium, 20000, 'seed-adult-medium')).level).toBe('medium')
    const { rows: [{ id }] } = await db.query<{ id: string }>(
      "select id from public.transactions where idempotency_key = 'seed-adult-medium'")
    const [{ t }] = await as<{ t: any }>(db, 'authenticated', USERS.u19, 'select public.confirm_transfer($1) as t', [id])
    expect(t.status).toBe('completed')
  })

  it('18+: high goes to staff review, official list blocked', async () => {
    expect(await transfer(USERS.u19, '18+', R.high, 20000, 'seed-ctrl-high')).toEqual({ level: 'high', status: 'awaiting_review' })
    expect(await transfer(USERS.u19, '18+', R.listed, 20000, 'seed-ctrl-list')).toEqual({ level: 'blocked', status: 'blocked' })
  })

  it('splitting to the same destination is aggregated from the database history', async () => {
    expect((await transfer(USERS.u15, '15-17', R.high, 3000, 'split-00001')).level).toBe('low')  // 30 baht: under floor
    expect((await transfer(USERS.u15, '15-17', R.high, 3000, 'split-00002')).level).toBe('high') // 60 baht in 24 h
  })
})
