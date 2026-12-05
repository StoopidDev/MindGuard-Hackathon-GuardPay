// Rule-based checker for "invitation" messages (e.g. a chat message offering free credit or easy money).
// Runs entirely in the browser: the text a user types is never sent anywhere and never stored.
// It is separate from transfers: the result never changes a risk level, a status or any money.
//
// Two outcomes only: "found risk signals" (with the matching spots) or "no signals found, which does not
// mean it is safe". It never says a message or an account is safe, and never labels an account.

export type MessageSignal =
  | 'free_credit'
  | 'easy_money'
  | 'account_use'
  | 'credentials'
  | 'gambling_terms'
  | 'guaranteed_return'
  | 'pressure_secrecy'
  | 'move_to_chat'

export interface SignalRule {
  code: MessageSignal
  /** strong: one match is enough. weak: needs another signal. */
  weight: 'strong' | 'weak'
  label: string
  patterns: RegExp[]
}

// Thai has no spaces between words, so patterns match substrings. `.{0,N}` allows a few words in between.
export const MESSAGE_RULES: SignalRule[] = [
  {
    code: 'free_credit', weight: 'strong', label: 'ชวนรับเครดิตฟรีหรือโบนัสเมื่อฝากเงิน',
    patterns: [/เครดิตฟรี/, /แจกเครดิต/, /ฝาก(แรก|ครั้งแรก)?.{0,15}รับ(เพิ่ม|โบนัส|ฟรี|\s*\d)/, /โบนัส\s*\d+\s*%/, /free\s*credit/i],
  },
  {
    code: 'easy_money', weight: 'strong', label: 'สัญญางานง่าย รายได้สูง หรือได้เงินโดยไม่ต้องทำอะไรมาก',
    patterns: [/งานง่าย.{0,25}(รายได้|เงินดี|ได้เงิน)/, /รายได้(ดี|สูง|เสริม).{0,25}(ต่อวัน|วันละ|ทุกวัน|ไม่ต้องลงทุน)/,
               /(วันละ|ต่อวัน)\s*[\d,]{3,}\s*(บาท|฿)?/, /ไม่ต้องลงทุน/, /นอนอยู่บ้าน.{0,15}ได้เงิน/],
  },
  {
    code: 'account_use', weight: 'strong', label: 'ขอยืม เช่า หรือซื้อบัญชีธนาคาร หรือขอให้รับโอนแทน',
    patterns: [/(ยืม|เช่า|ซื้อ|ขอใช้|รับเปิด)\s*บัญชี/, /บัญชี.{0,10}(ให้เช่า|ให้ยืม)/, /รับโอน(เงิน)?แทน/,
               /(ส่ง|ขอ)\s*(สมุดบัญชี|บัตร\s*ATM|บัตรเอทีเอ็ม)/i, /ใช้บัญชี(ของ)?(น้อง|คุณ|เธอ|นาย)/],
  },
  {
    code: 'credentials', weight: 'strong', label: 'ขอรหัส OTP รหัสผ่าน หรือรหัสบัตร',
    patterns: [/OTP/i, /รหัส\s*(ผ่าน|ATM|เอทีเอ็ม|PIN|พิน)/i, /(บอก|ส่ง|ขอ).{0,10}รหัส/],
  },
  {
    code: 'gambling_terms', weight: 'weak', label: 'มีคำที่มักพบในโฆษณาพนันออนไลน์',
    patterns: [/บาคาร่า/, /สล็อต/, /แทงบอล/, /คาสิโน/, /เว็บตรง/, /ไม่ผ่านเอเย่นต์/, /ฝาก\s*-?\s*ถอน.{0,10}(ออโต้|auto|ไม่มีขั้นต่ำ)/i],
  },
  {
    code: 'guaranteed_return', weight: 'weak', label: 'อ้างว่าได้เงินแน่นอนหรือได้ผลตอบแทนสูงผิดปกติ',
    patterns: [/การันตี/, /ได้(เงิน)?แน่นอน/, /กำไร\s*\d+\s*%/, /ผลตอบแทน(สูง|\s*\d+\s*%)/, /ถอนได้จริง/],
  },
  {
    code: 'pressure_secrecy', weight: 'weak', label: 'เร่งให้รีบตัดสินใจ หรือบอกให้ปิดเป็นความลับ',
    patterns: [/(อย่า|ห้าม)บอก(ใคร|พ่อ|แม่|ผู้ปกครอง|ครู)/, /วันนี้เท่านั้น/, /รับจำนวนจำกัด/, /ด่วน.{0,10}(รับ|สมัคร)/],
  },
  {
    code: 'move_to_chat', weight: 'weak', label: 'ชวนไปคุยต่อในแชตส่วนตัวหรือกดลิงก์',
    patterns: [/แอด\s*ไลน์/, /ทัก\s*ไลน์/, /ไลน์\s*@/, /line\s*@/i, /https?:\/\//i, /bit\.ly|cutt\.ly|tinyurl/i],
  },
]

export const MAX_MESSAGE_LENGTH = 1000

export interface MessageMatch { code: MessageSignal; label: string; weight: 'strong' | 'weak'; snippets: string[] }

export type MessageVerdict =
  | { kind: 'risk_signals'; matches: MessageMatch[] }
  | { kind: 'no_signals'; matches: MessageMatch[] } // may hold a single weak match, shown as "noted"

export const VERDICT_TEXT = {
  risk_signals: 'เจอสัญญาณเสี่ยง',
  no_signals: 'ไม่เจอสัญญาณ ซึ่งไม่ได้แปลว่าปลอดภัย',
} as const

/** Rule check. Flags on one strong signal, or two or more different weak signals. */
export function checkMessage(text: string): MessageVerdict {
  const t = text.slice(0, MAX_MESSAGE_LENGTH)
  const matches: MessageMatch[] = []
  for (const rule of MESSAGE_RULES) {
    const snippets: string[] = []
    for (const re of rule.patterns) {
      const m = t.match(re)
      if (m && !snippets.includes(m[0])) snippets.push(m[0])
    }
    if (snippets.length) matches.push({ code: rule.code, label: rule.label, weight: rule.weight, snippets })
  }
  const strong = matches.some((m) => m.weight === 'strong')
  const weak = matches.filter((m) => m.weight === 'weak').length
  return { kind: strong || weak >= 2 ? 'risk_signals' : 'no_signals', matches }
}
