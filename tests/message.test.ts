import { describe, expect, it } from 'vitest'
import { checkMessage, MESSAGE_RULES, VERDICT_TEXT } from '../src/scam/messageRules'
import { SAMPLE_MESSAGES } from '../src/scam/samples'
import reviewed from '../src/scam/typhoon-reviewed.json'

describe('message checker (rules only, no LLM)', () => {
  it.each(SAMPLE_MESSAGES.map((s) => [s.id, s] as const))('%s gives the expected verdict', (_id, s) => {
    expect(checkMessage(s.text).kind).toBe(s.expected)
  })
  it('flagged results point to the matching text', () => {
    const r = checkMessage(SAMPLE_MESSAGES[0].text)
    expect(r.matches.map((m) => m.code)).toContain('free_credit')
    expect(r.matches.find((m) => m.code === 'free_credit')!.snippets[0]).toBe('เครดิตฟรี')
  })
  it('one weak signal alone is not flagged; two different weak signals are', () => {
    expect(checkMessage('ดูรายละเอียดที่ https://example.test').kind).toBe('no_signals')
    expect(checkMessage('สล็อตแตกง่าย ทักไลน์ได้เลย').kind).toBe('risk_signals')
  })
  it('never uses "safe" as a verdict', () => {
    const texts = [...Object.values(VERDICT_TEXT), ...MESSAGE_RULES.map((r) => r.label)]
    for (const t of texts) expect(t.replace('ไม่ได้แปลว่าปลอดภัย', '')).not.toMatch(/ปลอดภัย/)
    expect(VERDICT_TEXT.no_signals).toContain('ไม่ได้แปลว่าปลอดภัย')
  })
  it('committed Typhoon results are only human-approved entries for known fictional samples', () => {
    const ids = new Set(SAMPLE_MESSAGES.map((s) => s.id))
    for (const r of reviewed.items as any[]) {
      expect(ids.has(r.id)).toBe(true)
      expect(r.review?.approved).toBe(true)
      expect(String(r.review?.reviewer ?? '').length).toBeGreaterThan(0)
      expect(JSON.stringify(r.result).replace(/ไม่ได้แปลว่าปลอดภัย/g, '')).not.toMatch(/ปลอดภัย/)
    }
  })
})
