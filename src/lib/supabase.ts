import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
export const DEMO_PASSWORD = (import.meta.env.VITE_DEMO_PASSWORD as string | undefined) ?? ''

export const configured = Boolean(url && anon)
// Only the anon key is ever used in the browser. All decisions happen on the server.
export const supabase = createClient(url ?? 'http://localhost', anon ?? 'missing', {
  auth: { persistSession: true, storageKey: 'guardpay-demo' },
})

export type DemoKey = 'u15' | 'u17' | 'u19' | 'reviewer'
export const demoEmail = (k: DemoKey) => `${k}@demo.guardpay.test`

export interface Profile { id: string; demo_key: DemoKey; display_name: string; role: 'user' | 'reviewer'; age_band: '15-17' | '18+' | null }
export interface Account { id: string; name: string; masked_no: string; available: number; held: number }
export interface Recipient { id: string; name: string; masked_no: string }
export type Status = 'completed' | 'awaiting_confirm' | 'held' | 'awaiting_reconfirm' | 'awaiting_review' | 'cancelled' | 'expired' | 'blocked'
export type Level = 'low' | 'medium' | 'high' | 'blocked'
export interface Tx {
  id: string; sender_account_id: string; recipient_account_id: string; amount: number; status: Status; level: Level
  score: number; reason_codes: string[]; warning_variant: 'guardpay' | 'generic' | null
  demo_created_at: string; hold_until: string | null; decision_deadline: string | null; age_band: '15-17' | '18+'
}

export interface ScoreResponse {
  level: Level; score: number; reasons: string[]; next_action: string; hold_minutes?: number; request_id: string
  replayed: boolean
  transaction: { id: string; status: Status; amount: number; warning_variant: Tx['warning_variant']; hold_until: string | null; decision_deadline: string | null }
}

/** The simulated bank app calls the risk API the way a real bank would. */
export async function scoreTransfer(body: {
  sender_account_id: string; recipient_account_id: string; amount: number; age_band: '15-17' | '18+'; idempotency_key: string
}): Promise<ScoreResponse> {
  const { data, error } = await supabase.functions.invoke<ScoreResponse>('score-transfer', { body })
  if (error) {
    let code = error.message
    try { code = (await (error as any).context.json()).error ?? code } catch { /* keep message */ }
    throw new Error(code)
  }
  return data!
}

/** Postgres error messages carry a short code; map it to Thai. */
export function errorText(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e)
  const map: Record<string, string> = {
    insufficient_funds: 'ยอดเงินคงเหลือไม่พอ',
    invalid_state: 'รายการนี้เปลี่ยนสถานะไปแล้ว ลองรีเฟรช',
    forbidden: 'ไม่มีสิทธิ์ทำรายการนี้',
    invalid_amount: 'จำนวนเงินไม่ถูกต้อง',
    invalid_recipient: 'ปลายทางไม่ถูกต้อง',
    age_band_mismatch: 'ช่วงอายุไม่ตรงกับข้อมูลธนาคาร',
  }
  const k = Object.keys(map).find((x) => m.includes(x))
  return k ? map[k] : `เกิดข้อผิดพลาด (${m})`
}
