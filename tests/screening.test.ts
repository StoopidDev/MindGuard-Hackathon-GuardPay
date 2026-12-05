import { describe, expect, it } from 'vitest'
import { screen } from '../src/lib/screening'
import { scoreStory, STORIES } from '../src/lib/stories'

const confusion = { tp: 431, fp: 92, tn: 1400, fn: 77 }

describe('screening picture', () => {
  it('always accounts for all 1,000 accounts', () => {
    for (const p of [0.01, 0.05, 0.1, 0.25]) {
      const s = screen(confusion, p)
      expect(s.caught + s.missed + s.falseAlarm + s.passed).toBe(1000)
    }
  })

  it('shows how PPV falls when risky accounts are rare', () => {
    const rare = screen(confusion, 0.01)
    expect(rare.sensitivity).toBeCloseTo(0.848, 3)
    expect(rare.specificity).toBeCloseTo(0.938, 3)
    expect(rare.ppv).toBeCloseTo(0.122, 2)
    expect(rare).toMatchObject({ caught: 8, missed: 2, falseAlarm: 61, passed: 929 })
    expect(screen(confusion, 0.25).ppv).toBeGreaterThan(rare.ppv)
  })
})

describe('case stories use the real rules', () => {
  it('shows a high, a low and a false-positive medium case', () => {
    expect(STORIES.map((s) => scoreStory(s).level)).toEqual(['high', 'low', 'medium'])
  })
})
