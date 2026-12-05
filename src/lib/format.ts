import type { Level, Status } from './supabase'
import type { ReasonCode } from '../risk/score'

export const baht = (satang: number) =>
  (Number(satang) / 100).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** "120.50" -> 12050. Returns null for anything that is not a plain positive amount with <= 2 decimals. */
export function parseBaht(s: string): number | null {
  const t = s.replace(/,/g, '').trim()
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(t)) return null
  const [i, f = ''] = t.split('.')
  const v = Number(i) * 100 + Number(f.padEnd(2, '0'))
  return v > 0 ? v : null
}

export function countdown(msLeft: number): string {
  if (msLeft <= 0) return 'ครบเวลาแล้ว'
  const s = Math.floor(msLeft / 1000)
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60
  return h > 0 ? `${h} ชม. ${m} นาที` : `${m}:${String(sec).padStart(2, '0')} นาที`
}

export const demoTime = (iso: string) =>
  new Date(iso).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export const STATUS_TEXT: Record<Status, string> = {
  completed: 'โอนสำเร็จ',
  awaiting_confirm: 'รอผู้ใช้ตัดสินใจ',
  held: 'พักรายการ (ช่วงทบทวน)',
  awaiting_reconfirm: 'รอยืนยันอีกครั้ง',
  awaiting_review: 'รอเจ้าหน้าที่ตรวจ',
  cancelled: 'ยกเลิกแล้ว',
  expired: 'หมดเวลา คืนยอดแล้ว',
  blocked: 'ทำรายการไม่ได้',
}

/** Short labels for tables; the full sentences are REASON_TEXT in the risk rules. */
export const REASON_SHORT: Record<ReasonCode, string> = {
  youth_fan_in: 'เยาวชนหลายบัญชีโอนเข้า',
  fast_outflow: 'โอนออกต่อเร็ว',
  new_account: 'บัญชีเปิดใหม่',
  round_night: 'ยอดกลมช่วงดึก',
  many_senders: 'ผู้โอนจำนวนมาก',
  official_list: 'อยู่ในรายชื่อทางการ',
  own_account_exempt: 'ยกเว้น: บัญชีตัวเอง',
  small_amount_exempt: 'ยกเว้น: ยอดต่ำกว่าเกณฑ์',
  control_group: 'กลุ่มควบคุม (รายการเก่า)',
}

export const LEVEL_TEXT: Record<Level, string> = {
  low: 'ระดับต่ำ',
  medium: 'ระดับกลาง',
  high: 'ระดับสูง',
  blocked: 'ถูกจำกัด',
}

/** What people see for an age band. The API and database still use the code '15-17' for the under-18 band. */
export const ageLabel = (band: string) => (band === '15-17' ? '13-17' : band)
