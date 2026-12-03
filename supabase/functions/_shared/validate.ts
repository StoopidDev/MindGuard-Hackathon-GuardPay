// Strict input validation for POST /score-transfer. Extra fields (name, birth date, phone...) are rejected.
import type { AgeBand } from './score.ts'

export interface ScoreRequest {
  sender_account_id: string
  recipient_account_id: string
  amount: number            // satang, positive integer
  age_band: AgeBand
  idempotency_key: string
}

const ALLOWED = ['sender_account_id', 'recipient_account_id', 'amount', 'age_band', 'idempotency_key'] as const
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const KEY = /^[A-Za-z0-9_-]{8,100}$/
export const MAX_AMOUNT_SATANG = 100_000_000 // 1,000,000 baht

export type Validation = { ok: true; value: ScoreRequest } | { ok: false; error: string; fields?: string[] }

export function validateScoreRequest(body: unknown): Validation {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return { ok: false, error: 'body_must_be_object' }
  const b = body as Record<string, unknown>
  const extra = Object.keys(b).filter((k) => !(ALLOWED as readonly string[]).includes(k))
  if (extra.length) return { ok: false, error: 'unexpected_fields', fields: extra }
  const missing = ALLOWED.filter((k) => b[k] === undefined)
  if (missing.length) return { ok: false, error: 'missing_fields', fields: [...missing] }
  if (typeof b.sender_account_id !== 'string' || !UUID.test(b.sender_account_id)) return { ok: false, error: 'invalid_sender_account_id' }
  if (typeof b.recipient_account_id !== 'string' || !UUID.test(b.recipient_account_id)) return { ok: false, error: 'invalid_recipient_account_id' }
  if (b.sender_account_id === b.recipient_account_id) return { ok: false, error: 'same_account' }
  if (typeof b.amount !== 'number' || !Number.isSafeInteger(b.amount) || b.amount <= 0 || b.amount > MAX_AMOUNT_SATANG)
    return { ok: false, error: 'invalid_amount' }
  if (b.age_band !== '15-17' && b.age_band !== '18+') return { ok: false, error: 'invalid_age_band' }
  if (typeof b.idempotency_key !== 'string' || !KEY.test(b.idempotency_key)) return { ok: false, error: 'invalid_idempotency_key' }
  return { ok: true, value: b as unknown as ScoreRequest }
}
