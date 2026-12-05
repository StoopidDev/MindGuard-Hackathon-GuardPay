// Runs Typhoon on the team's FICTIONAL sample messages only (src/scam/samples.ts) and writes the raw results
// to scripts/typhoon/out/pending.json (git-ignored) for a team member to read and approve.
// Never called from the web app or from the transfer path. Text a user types on the site is never sent here.
//
// Before running, check the base URL and model id against the Typhoon docs (docs.opentyphoon.ai):
//   TYPHOON_BASE_URL (default https://api.opentyphoon.ai/v1, OpenAI-compatible)
//   TYPHOON_MODEL    (default typhoon-v2.5-30b-a3b-instruct; NOT verified by the script author)
// TYPHOON_API_KEY must be in .env on the machine running this script. Never prefix it with VITE_, never commit it.
//
// Terms (opentyphoon.ai/tac, summarised in the team handoff): inputs may be used for training, so send no
// personal data; outputs must be reviewed by a person before use; outputs must not be used to train models
// or build AI datasets. This script therefore only sends the fixed fictional samples.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { SAMPLE_MESSAGES } from '../../src/scam/samples'

const env: Record<string, string> = existsSync('.env')
  ? Object.fromEntries(readFileSync('.env', 'utf8').split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l))
      .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]))
  : {}
const get = (k: string, d = '') => process.env[k] ?? env[k] ?? d
const KEY = get('TYPHOON_API_KEY')
const BASE = get('TYPHOON_BASE_URL', 'https://api.opentyphoon.ai/v1').replace(/\/$/, '')
const MODEL = get('TYPHOON_MODEL', 'typhoon-v2.5-30b-a3b-instruct')
if (!KEY) { console.error('TYPHOON_API_KEY is not set in .env. Nothing was sent.'); process.exit(1) }

const SYSTEM = `คุณช่วยตรวจข้อความชวนที่อาจหลอกเยาวชนไทย เช่น ชวนรับเครดิตฟรี ชวนทำงานง่ายรายได้ดี ขอใช้หรือเช่าบัญชีธนาคาร ขอรหัส OTP
ตอบเป็น JSON เท่านั้น: {"verdict": "risk_signals" | "no_signals", "points": ["จุดน่าสงสัยสั้น ๆ อ้างคำในข้อความ", ...]}
กติกา: ห้ามใช้คำว่า "ปลอดภัย" ห้ามระบุว่าบัญชีใดเป็นบัญชีพนัน ถ้าไม่พบให้ verdict เป็น "no_signals" และ points เป็น []`

const out = []
for (const s of SAMPLE_MESSAGES) {
  const t0 = Date.now()
  let result: unknown = null, error: string | null = null
  try {
    const res = await fetch(`${BASE}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: MODEL, temperature: 0, max_tokens: 400,
        messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: s.text }] }),
    })
    const body = await res.json()
    if (!res.ok) throw new Error(`${res.status} ${JSON.stringify(body).slice(0, 200)}`)
    const content: string = body.choices?.[0]?.message?.content ?? ''
    const json = content.match(/\{[\s\S]*\}/)?.[0]
    result = json ? JSON.parse(json) : { raw: content }
  } catch (e) {
    error = e instanceof Error ? e.message : String(e)
  }
  out.push({ id: s.id, text: s.text, expected: s.expected, result, error, ms: Date.now() - t0,
             review: { approved: false, reviewer: '', note: '' } })
  console.log(`${s.id.padEnd(18)} ${error ? 'ERROR ' + error : JSON.stringify(result)}`)
}

mkdirSync('scripts/typhoon/out', { recursive: true })
writeFileSync('scripts/typhoon/out/pending.json',
  JSON.stringify({ model: MODEL, base_url: BASE, generated_at: new Date().toISOString(), items: out }, null, 2) + '\n')
console.log('\nWrote scripts/typhoon/out/pending.json (git-ignored).')
console.log('A team member reads every item and sets review.approved = true and review.reviewer = "<name>" for the ones that are correct,')
console.log('then runs: npx tsx scripts/typhoon/approve.ts')
