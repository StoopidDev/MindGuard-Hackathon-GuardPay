import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { recordShadowScore, type AiScoreRow } from '../supabase/functions/_shared/shadow'
import type { Model } from '../supabase/functions/_shared/model'

const model = JSON.parse(readFileSync('supabase/functions/_shared/model.json', 'utf8')) as Model
const profile = { account_age_days: 6, youth_senders_24h: 12, unique_senders_24h: 25, round_night_ratio: 0.5,
                  median_minutes_to_move_out: 2, on_official_list: false }

describe('AI shadow mode in score-transfer', () => {
  it('stores one row after a fresh decision', async () => {
    const rows: AiScoreRow[] = []
    const r = await recordShadowScore({ model, txId: 't1', replayed: false, profile, insert: async (x) => { rows.push(x); return { error: null } } })
    expect(r).toBe('stored')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ tx_id: 't1', model_version: model.version })
  })
  it('a replayed idempotency key does not store again', async () => {
    let calls = 0
    expect(await recordShadowScore({ model, txId: 't1', replayed: true, profile, insert: async () => { calls++; return { error: null } } }))
      .toBe('skipped_replay')
    expect(calls).toBe(0)
  })
  it('AI errors never throw: broken model, insert error, insert throws', async () => {
    const broken = { ...model, mean: [] as number[], weights: null as unknown as number[] }
    await expect(recordShadowScore({ model: broken, txId: 't', replayed: false, profile, insert: async () => ({ error: null }) })).resolves.toBe('failed')
    await expect(recordShadowScore({ model, txId: 't', replayed: false, profile, insert: async () => ({ error: { message: 'dup' } }) })).resolves.toBe('failed')
    await expect(recordShadowScore({ model, txId: 't', replayed: false, profile, insert: async () => { throw new Error('network') } })).resolves.toBe('failed')
  })
  it('the Edge Function calls shadow scoring only after apply_decision and keeps it out of the response', () => {
    const src = readFileSync('supabase/functions/score-transfer/index.ts', 'utf8')
    expect(src.indexOf("rpc('apply_decision'")).toBeLessThan(src.indexOf('recordShadowScore({'))
    expect(src).not.toMatch(/probability\s*[:,]/) // no AI field added to the JSON response
  })
})
