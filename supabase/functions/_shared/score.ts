// GuardPay risk rules — the single source of truth.
// Used by the Edge Function `score-transfer`, the evaluation script and the UI (re-exported from src/risk/score.ts).
// Pure TypeScript: no imports, runs in Deno, Node and the browser.

export const RULES = {
  thresholds: {
    youthFanIn: 5,          // youth_senders_24h >= 5
    fastOutflowMinutes: 5,  // median_minutes_to_move_out <= 5
    newAccountDays: 14,     // account_age_days < 14
    roundNightRatio: 0.6,   // round_night_ratio >= 0.6
    manySenders: 10,        // unique_senders_24h >= 10
  },
  levels: { medium: 2, high: 3 }, // signal counts
  exemptFloorSatang: 5000,        // 50 baht, aggregated over 24 h to the same destination
  holdMinutes: 60,
  reconfirmMinutes: 60,
  reviewMinutes: 24 * 60,
  totalSignals: 5,
} as const

export type SignalCode = 'youth_fan_in' | 'fast_outflow' | 'new_account' | 'round_night' | 'many_senders'
export type ReasonCode = SignalCode | 'official_list' | 'own_account_exempt' | 'small_amount_exempt' | 'control_group'
export type Level = 'low' | 'medium' | 'high' | 'blocked'
export type AgeBand = '15-17' | '18+'
export type NextAction = 'complete' | 'cooling_off' | 'staff_review' | 'blocked'

export interface RecipientProfile {
  account_age_days: number
  youth_senders_24h: number
  unique_senders_24h: number
  round_night_ratio: number
  median_minutes_to_move_out: number
  on_official_list: boolean
}

export interface ScoreInput {
  ageBand: AgeBand
  amountSatang: number
  /** Sum of this sender's still-active transfers to the same destination in the last 24 h (before this one). */
  recentTotalSatang: number
  sameOwner: boolean
  /** null = the bank has no behaviour data for this destination (e.g. the user's own account). */
  profile: RecipientProfile | null
}

export interface ScoreResult {
  level: Level
  signals: SignalCode[]
  /** Codes shown to the user. Signals that do not change the decision are kept in `logOnly`. */
  reasons: ReasonCode[]
  logOnly: ReasonCode[]
  signalCount: number
  /** 0-100 for the dashboard: signals / 5 * 100. */
  score: number
  nextAction: NextAction
  holdMinutes?: number
}

export function detectSignals(p: RecipientProfile): SignalCode[] {
  const t = RULES.thresholds
  const s: SignalCode[] = []
  if (p.youth_senders_24h >= t.youthFanIn) s.push('youth_fan_in')
  if (p.median_minutes_to_move_out <= t.fastOutflowMinutes) s.push('fast_outflow')
  if (p.account_age_days < t.newAccountDays) s.push('new_account')
  if (p.round_night_ratio >= t.roundNightRatio) s.push('round_night')
  if (p.unique_senders_24h >= t.manySenders) s.push('many_senders')
  return s
}

export function levelFromCount(n: number): Exclude<Level, 'blocked'> {
  if (n >= RULES.levels.high) return 'high'
  if (n >= RULES.levels.medium) return 'medium'
  return 'low'
}

const ACTION: Record<Level, NextAction> = {
  low: 'complete', medium: 'cooling_off', high: 'staff_review', blocked: 'blocked',
}

function result(level: Level, signals: SignalCode[], reasons: ReasonCode[], logOnly: ReasonCode[] = []): ScoreResult {
  return {
    level, signals, reasons, logOnly,
    signalCount: signals.length,
    score: Math.round((signals.length / RULES.totalSignals) * 100),
    nextAction: ACTION[level],
    ...(level === 'medium' ? { holdMinutes: RULES.holdMinutes } : {}),
  }
}

export function scoreTransfer(input: ScoreInput): ScoreResult {
  const p = input.profile
  // Official list: blocked for everyone, including the 18+ control group and exempt transfers.
  if (p?.on_official_list) return result('blocked', [], ['official_list'])

  // 18+ is the control group: no GuardPay checks.
  if (input.ageBand === '18+') return result('low', [], [], ['control_group'])

  if (input.sameOwner) return result('low', [], [], ['own_account_exempt'])

  // Aggregate the last 24 h to the same destination so splitting into small amounts does not bypass.
  const aggregated = input.recentTotalSatang + input.amountSatang
  if (aggregated < RULES.exemptFloorSatang) return result('low', [], [], ['small_amount_exempt'])

  const signals = p ? detectSignals(p) : []
  const level = levelFromCount(signals.length)
  // A single signal stays low and its reason goes to the log only.
  return level === 'low'
    ? result('low', signals, [], signals)
    : result(level, signals, signals)
}

/** Thai text for reason codes. Never says "safe" or "gambling account". */
export const REASON_TEXT: Record<ReasonCode, string> = {
  youth_fan_in: 'มีบัญชีเยาวชนหลายบัญชีโอนเข้าบัญชีนี้ในช่วงเวลาสั้น',
  fast_outflow: 'เงินที่เข้าบัญชีนี้มักถูกโอนออกต่อภายในไม่กี่นาที',
  new_account: 'บัญชีปลายทางเพิ่งเปิดไม่นาน',
  round_night: 'รับยอดเงินกลม ๆ ช่วงกลางดึกเป็นส่วนใหญ่',
  many_senders: 'มีผู้โอนเข้าจำนวนมากใน 24 ชั่วโมง',
  official_list: 'ปลายทางอยู่ในรายชื่อทางการที่ถูกจำกัดการรับเงิน',
  own_account_exempt: 'โอนระหว่างบัญชีของตัวเอง',
  small_amount_exempt: 'ยอดรวม 24 ชม. ต่ำกว่าเกณฑ์ขั้นต่ำ',
  control_group: 'กลุ่มอายุ 18+ (กลุ่มควบคุม) ไม่ผ่านการตรวจของ GuardPay',
}
