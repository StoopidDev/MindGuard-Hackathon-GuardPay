// Synthetic evaluation of the risk rules.
// Generates N destination accounts with a hidden label `is_risky` and noisy signals, runs the same
// scoring module as the Edge Function, and reports precision / recall / false positive rate.
// Positive = level medium or high.
//
// IMPORTANT: this measures the rules against data we generated ourselves. It does not show
// real-world accuracy or any reduction in gambling.
//
// Usage: npm run eval [-- --n 2000 --seed 42]
// If SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set, a summary row is stored in eval_runs.
import { writeFileSync, mkdirSync } from 'node:fs'
import { scoreTransfer, type RecipientProfile } from '../src/risk/score'

const arg = (name: string, d: number) => {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 ? Number(process.argv[i + 1]) : d
}
const N = arg('n', 2000)
const SEED = arg('seed', 42)

// Small deterministic PRNG (mulberry32) so results are reproducible.
function rng(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const rand = rng(SEED)
const between = (a: number, b: number) => Math.floor(a + rand() * (b - a + 1))
const chance = (p: number) => rand() < p

type Kind = 'legit_typical' | 'legit_new_shop' | 'legit_night_friend' | 'legit_popular' | 'risky_mule' | 'risky_subtle'

function makeAccount(): { kind: Kind; risky: boolean; p: RecipientProfile } {
  const risky = chance(0.25)
  if (risky) {
    const subtle = chance(0.3) // mules that show only some patterns (hard cases)
    const kind: Kind = subtle ? 'risky_subtle' : 'risky_mule'
    const strength = subtle ? 0.35 : 0.8
    return {
      kind, risky,
      p: {
        account_age_days: chance(strength) ? between(1, 13) : between(14, 700),
        youth_senders_24h: chance(strength) ? between(5, 30) : between(0, 4),
        unique_senders_24h: chance(strength) ? between(10, 60) : between(1, 9),
        round_night_ratio: chance(strength) ? 0.6 + rand() * 0.4 : rand() * 0.6,
        median_minutes_to_move_out: chance(strength) ? between(1, 5) : between(6, 2000),
        on_official_list: false,
      },
    }
  }
  const r = rand()
  const kind: Kind = r < 0.1 ? 'legit_new_shop' : r < 0.2 ? 'legit_night_friend' : r < 0.27 ? 'legit_popular' : 'legit_typical'
  const base: RecipientProfile = {
    account_age_days: between(30, 3000),
    youth_senders_24h: between(0, 3),
    unique_senders_24h: between(0, 6),
    round_night_ratio: rand() * 0.4,
    median_minutes_to_move_out: between(30, 4000),
    on_official_list: false,
  }
  if (kind === 'legit_new_shop') { base.account_age_days = between(1, 13); base.unique_senders_24h = between(3, 15) }
  if (kind === 'legit_night_friend') base.round_night_ratio = 0.6 + rand() * 0.4
  // e.g. a school club collecting fees: many youth senders, but money stays.
  if (kind === 'legit_popular') { base.youth_senders_24h = between(5, 25); base.unique_senders_24h = between(10, 40) }
  // background noise: any legit account can trip one random signal
  if (chance(0.05)) base.median_minutes_to_move_out = between(1, 5)
  return { kind, risky: false, p: base }
}

let tp = 0, fp = 0, tn = 0, fn = 0
const byKind: Record<string, { n: number; flagged: number }> = {}
const byLevel: Record<string, number> = { low: 0, medium: 0, high: 0, blocked: 0 }
for (let i = 0; i < N; i++) {
  const a = makeAccount()
  const r = scoreTransfer({ ageBand: '15-17', amountSatang: 50000, recentTotalSatang: 0, sameOwner: false, profile: a.p })
  const positive = r.level === 'medium' || r.level === 'high'
  byLevel[r.level]++
  byKind[a.kind] ??= { n: 0, flagged: 0 }
  byKind[a.kind].n++
  if (positive) byKind[a.kind].flagged++
  if (positive && a.risky) tp++
  else if (positive && !a.risky) fp++
  else if (!positive && a.risky) fn++
  else tn++
}

const round = (x: number) => Math.round(x * 1000) / 1000
const summary = {
  generated_at: new Date().toISOString(),
  n: N, seed: SEED,
  precision: round(tp / Math.max(1, tp + fp)),
  recall: round(tp / Math.max(1, tp + fn)),
  false_positive_rate: round(fp / Math.max(1, fp + tn)),
  confusion: { tp, fp, tn, fn },
  by_level: byLevel,
  flagged_share_by_kind: Object.fromEntries(Object.entries(byKind).map(([k, v]) => [k, { ...v, rate: round(v.flagged / v.n) }])),
  note: 'วัดกติกากับข้อมูลที่ทีมสร้างเอง ไม่ได้แสดงความแม่นยำในโลกจริงหรือการลดการพนัน',
}

console.log(`GuardPay synthetic evaluation (n=${N}, seed=${SEED})`)
console.log(`  precision           ${summary.precision}`)
console.log(`  recall              ${summary.recall}`)
console.log(`  false positive rate ${summary.false_positive_rate}`)
console.log(`  confusion           tp=${tp} fp=${fp} tn=${tn} fn=${fn}`)
console.log('  flagged share by kind:')
for (const [k, v] of Object.entries(summary.flagged_share_by_kind)) console.log(`    ${k.padEnd(20)} ${v.flagged}/${v.n} (${v.rate})`)
console.log('  Note: rules vs. our own synthetic data only. Not real-world accuracy.')

mkdirSync('public', { recursive: true })
writeFileSync('public/eval-summary.json', JSON.stringify(summary, null, 2) + '\n')
console.log('  wrote public/eval-summary.json')

const url = process.env.SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
if (url && key) {
  const res = await fetch(`${url}/rest/v1/eval_runs`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify({ n: N, precision: summary.precision, recall: summary.recall,
                           false_positive_rate: summary.false_positive_rate, detail: summary }),
  })
  console.log(res.ok ? '  stored summary row in eval_runs' : `  could not store summary: ${res.status} ${await res.text()}`)
}
