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
  // Level cut-offs count independent signal groups (see signalGroups), not raw signals.
  levels: { medium: 2, high: 3 },
  exemptFloorSatang: 5000,        // 50 baht, aggregated over 24 h to the same destination
  holdMinutes: 60,
  reconfirmMinutes: 60,
  /** 18+ at medium: warned, but may confirm straight away (no cooling-off). */
  adultHoldMinutes: 0,
  reviewMinutes: 24 * 60,
  /** youth_fan_in and many_senders both measure "many people pay in" and overlap, so they count as one group. */
  totalGroups: 4,
} as const

export type SignalCode = 'youth_fan_in' | 'fast_outflow' | 'new_account' | 'round_night' | 'many_senders'
export type ReasonCode = SignalCode | 'official_list' | 'own_account_exempt' | 'small_amount_exempt' | 'control_group'
export type Level = 'low' | 'medium' | 'high' | 'blocked'
export type AgeBand = '15-17' | '18+'
export type NextAction = 'complete' | 'cooling_off' | 'confirm' | 'staff_review' | 'blocked'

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
  /** Every raw signal that fired (all can be shown as reasons). */
  signals: SignalCode[]
  /** Codes shown to the user. Signals that do not change the decision are kept in `logOnly`. */
  reasons: ReasonCode[]
  logOnly: ReasonCode[]
  /** Independent signal groups found (0-4): youth_fan_in and many_senders together count once. Drives the level. */
  signalCount: number
  /** 0-100 for the dashboard: signalCount / 4 * 100. */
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

/** Number of independent groups: youth_fan_in and many_senders overlap (both are "many senders"), so count them once. */
export function countSignalGroups(signals: readonly SignalCode[]): number {
  const fanIn = signals.includes('youth_fan_in') || signals.includes('many_senders')
  return (fanIn ? 1 : 0) + signals.filter((s) => s !== 'youth_fan_in' && s !== 'many_senders').length
}

/**
 * A new account that many people pay into, with no other signal, is what a newly opened shop looks like,
 * so it does not warn. Many YOUTH senders (youth_fan_in) is a signal of its own here and still warns.
 */
export function looksLikeNewShop(signals: readonly SignalCode[]): boolean {
  return signals.length === 2 && signals.includes('new_account') && signals.includes('many_senders')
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
  const groups = countSignalGroups(signals)
  return {
    level, signals, reasons, logOnly,
    signalCount: groups,
    score: Math.round((groups / RULES.totalGroups) * 100),
    nextAction: ACTION[level],
    ...(level === 'medium' ? { holdMinutes: RULES.holdMinutes } : {}),
  }
}

export function scoreTransfer(input: ScoreInput): ScoreResult {
  const p = input.profile
  // Official list: blocked for everyone, including exempt transfers.
  if (p?.on_official_list) return result('blocked', [], ['official_list'])

  if (input.sameOwner) return result('low', [], [], ['own_account_exempt'])

  // Aggregate the last 24 h to the same destination so splitting into small amounts does not bypass.
  const aggregated = input.recentTotalSatang + input.amountSatang
  if (aggregated < RULES.exemptFloorSatang) return result('low', [], [], ['small_amount_exempt'])

  const signals = p ? detectSignals(p) : []
  const level = looksLikeNewShop(signals) ? 'low' : levelFromCount(countSignalGroups(signals))
  // Below medium (one group, possibly youth_fan_in + many_senders) stays low; reasons go to the log only.
  if (level === 'low') return result('low', signals, [], signals)
  const r = result(level, signals, signals)
  // Same signals and levels for every age band. The one difference: at medium, 18+ may confirm at once.
  return level === 'medium' && input.ageBand === '18+'
    ? { ...r, nextAction: 'confirm', holdMinutes: RULES.adultHoldMinutes }
    : r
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
  control_group: 'รายการเก่าสมัยที่ 18+ ยังเป็นกลุ่มควบคุม',
}
