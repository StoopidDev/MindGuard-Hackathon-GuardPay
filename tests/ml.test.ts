import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { generate } from '../scripts/ml/generate'
import { chooseThreshold, fit } from '../scripts/ml/train'
import { predict, type Model } from '../supabase/functions/_shared/model'

const model = JSON.parse(readFileSync('supabase/functions/_shared/model.json', 'utf8')) as Model

describe('AI prototype (synthetic data)', () => {
  it('same seed -> same data', () => {
    expect(generate('test').slice(0, 50)).toEqual(generate('test').slice(0, 50))
    expect(generate('test')[0]).not.toEqual(generate('shifted')[0])
  })
  it('labels come from the behaviour type only', () => {
    for (const r of generate('validation')) expect(r.is_risky).toBe(r.kind.startsWith('risky'))
  })
  it('retraining with the same seeds reproduces the committed model.json exactly', () => {
    const base = fit(generate('train'))
    const { threshold } = chooseThreshold(base, generate('validation'))
    expect({ ...base, threshold }).toEqual(model)
  }, 60000)
  it('predict returns a probability and the top factors (weight x standardized value)', () => {
    const s = predict(model, { account_age_days: 6, youth_senders_24h: 12, unique_senders_24h: 25,
                               round_night_ratio: 0.5, median_minutes_to_move_out: 2 })
    expect(s.probability).toBeGreaterThan(0); expect(s.probability).toBeLessThan(1)
    expect(s.top_factors).toHaveLength(3)
    const abs = s.top_factors.map((f) => Math.abs(f.contribution))
    expect(abs).toEqual([...abs].sort((a, b) => b - a))
  })
  it('rejects non-numeric input instead of guessing', () => {
    expect(() => predict(model, { account_age_days: NaN } as any)).toThrow(/invalid_feature/)
  })
})
