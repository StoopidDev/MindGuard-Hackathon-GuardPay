import { describe, expect, it } from 'vitest'
import { scoreTransfer, type RecipientProfile } from '../src/risk/score'
import { validateScoreRequest } from '../supabase/functions/_shared/validate'

const clean: RecipientProfile = {
  account_age_days: 900, youth_senders_24h: 0, unique_senders_24h: 1,
  round_night_ratio: 0, median_minutes_to_move_out: 2880, on_official_list: false,
}
const youth = (profile: Partial<RecipientProfile>, extra: Partial<Parameters<typeof scoreTransfer>[0]> = {}) =>
  scoreTransfer({ ageBand: '15-17', amountSatang: 50000, recentTotalSatang: 0, sameOwner: false,
                  profile: { ...clean, ...profile }, ...extra })

describe('rule scenarios (age band 15-17)', () => {
  it('transfer to a friend, no signals -> low, complete', () => {
    const r = youth({})
    expect(r).toMatchObject({ level: 'low', nextAction: 'complete', signalCount: 0, score: 0 })
  })
  it('friend receives a round amount at night once -> low (reason in log only)', () => {
    const r = youth({ round_night_ratio: 0.7 })
    expect(r.level).toBe('low')
    expect(r.reasons).toEqual([])
    expect(r.logOnly).toEqual(['round_night'])
  })
  it('new legitimate shop, only new_account -> low', () => {
    expect(youth({ account_age_days: 3 }).level).toBe('low')
  })
  it('new account with many senders and nothing else looks like a new shop -> low, reasons logged', () => {
    const r = youth({ account_age_days: 3, unique_senders_24h: 20 })
    expect(r).toMatchObject({ level: 'low', reasons: [] })
    expect(r.logOnly).toEqual(['new_account', 'many_senders'])
  })
  it('the new-shop exception does not cover many youth senders or any further signal', () => {
    expect(youth({ account_age_days: 3, unique_senders_24h: 20, youth_senders_24h: 6 }).level).toBe('medium')
    expect(youth({ account_age_days: 3, unique_senders_24h: 20, median_minutes_to_move_out: 3 }).level).toBe('high')
    expect(youth({ account_age_days: 3, unique_senders_24h: 20, round_night_ratio: 0.9 }).level).toBe('high')
  })
  it('2 signals (youth_fan_in + fast_outflow) -> medium, held 60 min', () => {
    const r = youth({ youth_senders_24h: 6, median_minutes_to_move_out: 4 })
    expect(r).toMatchObject({ level: 'medium', nextAction: 'cooling_off', holdMinutes: 60, signalCount: 2, score: 50 })
    expect(r.reasons).toEqual(['youth_fan_in', 'fast_outflow'])
  })
  it('youth_fan_in + many_senders only -> low (overlapping, count as one group), both kept in the log', () => {
    const r = youth({ youth_senders_24h: 8, unique_senders_24h: 20 })
    expect(r).toMatchObject({ level: 'low', nextAction: 'complete', signalCount: 1, score: 25, reasons: [] })
    expect(r.logOnly).toEqual(['youth_fan_in', 'many_senders'])
  })
  it('youth_fan_in + many_senders + fast_outflow -> medium, all three shown', () => {
    const r = youth({ youth_senders_24h: 8, unique_senders_24h: 20, median_minutes_to_move_out: 3 })
    expect(r).toMatchObject({ level: 'medium', signalCount: 2, score: 50 })
    expect(r.reasons).toEqual(['youth_fan_in', 'fast_outflow', 'many_senders'])
  })
  it('3+ signals -> high, staff review', () => {
    const r = youth({ youth_senders_24h: 6, median_minutes_to_move_out: 4, account_age_days: 2 })
    expect(r).toMatchObject({ level: 'high', nextAction: 'staff_review' })
    expect(youth({ youth_senders_24h: 9, median_minutes_to_move_out: 1, account_age_days: 2,
                   round_night_ratio: 0.9, unique_senders_24h: 30 }).score).toBe(100)
  })
  it('on official list -> blocked', () => {
    expect(youth({ on_official_list: true })).toMatchObject({ level: 'blocked', reasons: ['official_list'] })
  })
  it('split into small amounts to the same destination -> aggregated', () => {
    const risky = { youth_senders_24h: 6, median_minutes_to_move_out: 4, account_age_days: 2 }
    expect(youth(risky, { amountSatang: 2000, recentTotalSatang: 0 }).level).toBe('low')     // 20 baht alone: exempt
    expect(youth(risky, { amountSatang: 2000, recentTotalSatang: 4000 }).level).toBe('high') // 60 baht in 24 h
  })
  it('own-account transfers are exempt, but not from the official list', () => {
    expect(youth({ youth_senders_24h: 9, median_minutes_to_move_out: 1, account_age_days: 1 }, { sameOwner: true }).level).toBe('low')
    expect(youth({ on_official_list: true }, { sameOwner: true }).level).toBe('blocked')
  })
  it('thresholds are inclusive where the spec says >= / <=', () => {
    expect(youth({ youth_senders_24h: 5, median_minutes_to_move_out: 5 }).level).toBe('medium')
    expect(youth({ youth_senders_24h: 4, median_minutes_to_move_out: 6 }).level).toBe('low')
    expect(youth({ account_age_days: 14, round_night_ratio: 0.6 }).signals).toEqual(['round_night'])
  })
})

describe('age band 18+', () => {
  const adult = (profile: Partial<RecipientProfile>) => youth(profile, { ageBand: '18+' })
  it('medium -> warned, may confirm at once', () => {
    expect(adult({ youth_senders_24h: 6, median_minutes_to_move_out: 4 }))
      .toMatchObject({ level: 'medium', nextAction: 'confirm', holdMinutes: 0 })
  })
  it('low, high and official list behave as for the younger band', () => {
    expect(adult({})).toMatchObject({ level: 'low', nextAction: 'complete' })
    expect(adult({ youth_senders_24h: 6, median_minutes_to_move_out: 4, account_age_days: 2 }))
      .toMatchObject({ level: 'high', nextAction: 'staff_review' })
    expect(adult({ on_official_list: true }).level).toBe('blocked')
  })
})

describe('score-transfer input validation', () => {
  const ok = {
    sender_account_id: '00000000-0000-4000-8000-000000000001',
    recipient_account_id: 'a0000000-0000-4000-8000-000000000005',
    amount: 10000, age_band: '15-17', idempotency_key: 'abc12345-xyz',
  }
  it('accepts a valid request', () => expect(validateScoreRequest(ok).ok).toBe(true))
  it.each([['name', 'ทดสอบ'], ['birth_date', '2010-01-01'], ['phone', '0800000000']])('rejects extra field %s', (k, v) => {
    expect(validateScoreRequest({ ...ok, [k]: v })).toEqual({ ok: false, error: 'unexpected_fields', fields: [k] })
  })
  it('rejects floats, negatives, bad age band, missing fields', () => {
    expect(validateScoreRequest({ ...ok, amount: 100.5 }).ok).toBe(false)
    expect(validateScoreRequest({ ...ok, amount: -1 }).ok).toBe(false)
    expect(validateScoreRequest({ ...ok, age_band: '12' }).ok).toBe(false)
    const { amount: _a, ...missing } = ok
    expect(validateScoreRequest(missing)).toMatchObject({ ok: false, error: 'missing_fields' })
    expect(validateScoreRequest([]).ok).toBe(false)
  })
})
