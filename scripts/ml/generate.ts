// Synthetic destination-account data for the GuardPay AI prototype.
// The label `is_risky` comes ONLY from the behaviour type drawn first; it is never computed from the rules in
// supabase/functions/_shared/score.ts. Each type draws the 5 raw RecipientProfile values from overlapping,
// noisy distributions (lognormal / clipped normal), so the two classes overlap.
//
// Splits use different seeds. `shifted` changes the type mix and distributions (risky accounts adapt:
// slower outflow, older accounts; more clubs and busy shops) to test robustness.
// See docs/DATA.md. Written by the team without any LLM (Typhoon terms forbid using its output for datasets).
//
// Usage: npx tsx scripts/ml/generate.ts   (prints a summary; writes scripts/ml/out/*.csv, git-ignored)
import { mkdirSync, writeFileSync } from 'node:fs'
import type { RecipientProfile } from '../../supabase/functions/_shared/score.ts'

export type Split = 'train' | 'validation' | 'test' | 'shifted'
export const SPLITS: Record<Split, { seed: number; n: number }> = {
  train: { seed: 1001, n: 20000 },
  validation: { seed: 2002, n: 5000 },
  test: { seed: 3003, n: 10000 },
  shifted: { seed: 4004, n: 10000 },
}

export type Kind =
  | 'legit_typical' | 'legit_new_shop' | 'legit_club' | 'legit_busy_fast_out' | 'legit_night_friend'
  | 'risky_mule' | 'risky_hidden_mule' | 'risky_collector'

export type Features = Omit<RecipientProfile, 'on_official_list'>
export interface Row extends Features { kind: Kind; is_risky: boolean }

/** Per-type distribution: medians (lognormal) or means (clipped normal) with a spread. */
interface Profile {
  age: [median: number, sigma: number]
  senders: [median: number, sigma: number]   // unique senders in 24 h
  youthShare: [mean: number, sd: number]     // share of senders that are youth accounts
  night: [mean: number, sd: number]          // round_night_ratio
  outflow: [median: number, sigma: number]   // median minutes to move money out
}

const BASE: Record<Kind, Profile> = {
  legit_typical:       { age: [700, 0.8], senders: [3, 0.7],  youthShare: [0.15, 0.15], night: [0.15, 0.12], outflow: [1500, 1.2] },
  legit_new_shop:      { age: [7, 0.7],   senders: [8, 0.6],  youthShare: [0.3, 0.2],   night: [0.15, 0.12], outflow: [600, 1.3] },
  legit_club:          { age: [300, 0.9], senders: [18, 0.5], youthShare: [0.85, 0.1],  night: [0.25, 0.15], outflow: [2000, 1.0] },
  legit_busy_fast_out: { age: [900, 0.7], senders: [30, 0.5], youthShare: [0.2, 0.15],  night: [0.2, 0.12],  outflow: [8, 0.8] },
  legit_night_friend:  { age: [500, 0.8], senders: [3, 0.6],  youthShare: [0.4, 0.25],  night: [0.7, 0.15],  outflow: [1000, 1.2] },
  risky_mule:          { age: [25, 1.0],  senders: [20, 0.6], youthShare: [0.6, 0.2],   night: [0.6, 0.18],  outflow: [3, 0.7] },
  risky_hidden_mule:   { age: [150, 1.0], senders: [7, 0.6],  youthShare: [0.45, 0.2],  night: [0.45, 0.18], outflow: [20, 0.9] },
  risky_collector:     { age: [60, 0.9],  senders: [25, 0.5], youthShare: [0.8, 0.12],  night: [0.55, 0.18], outflow: [6, 0.8] },
}

/** Type mix (shares sum to 1). Risky share 20% in-distribution, 30% shifted. */
const MIX: Record<'normal' | 'shifted', Record<Kind, number>> = {
  normal: { legit_typical: 0.55, legit_new_shop: 0.08, legit_club: 0.06, legit_busy_fast_out: 0.06, legit_night_friend: 0.05,
            risky_mule: 0.10, risky_hidden_mule: 0.06, risky_collector: 0.04 },
  shifted: { legit_typical: 0.40, legit_new_shop: 0.10, legit_club: 0.10, legit_busy_fast_out: 0.10, legit_night_friend: 0.00,
             risky_mule: 0.08, risky_hidden_mule: 0.16, risky_collector: 0.06 },
}

/** Shifted world: risky accounts adapt (move money out 4x slower, older accounts); night friends absent. */
function shiftProfile(k: Kind, p: Profile): Profile {
  if (!k.startsWith('risky')) return { ...p, senders: [p.senders[0] * 1.3, p.senders[1]] }
  return { ...p, outflow: [p.outflow[0] * 4, p.outflow[1]], age: [p.age[0] * 2, p.age[1]], night: [p.night[0] - 0.1, p.night[1]] }
}

// mulberry32: small deterministic PRNG so the same seed always gives the same data.
export function rng(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function generate(split: Split): Row[] {
  const { seed, n } = SPLITS[split]
  const rand = rng(seed)
  const normal = () => { // Box-Muller
    const u = Math.max(rand(), 1e-12), v = rand()
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
  }
  const logn = ([median, sigma]: [number, number]) => median * Math.exp(sigma * normal())
  const clip01 = (x: number) => Math.min(1, Math.max(0, x))
  const mix = MIX[split === 'shifted' ? 'shifted' : 'normal']
  const kinds = Object.keys(mix) as Kind[]

  const rows: Row[] = []
  for (let i = 0; i < n; i++) {
    let r = rand(), kind = kinds[kinds.length - 1]
    for (const k of kinds) { if (r < mix[k]) { kind = k; break } r -= mix[k] }
    const p = split === 'shifted' ? shiftProfile(kind, BASE[kind]) : BASE[kind]
    const unique = Math.max(0, Math.round(logn(p.senders) - 0.5))
    const youth = Math.min(unique, Math.round(unique * clip01(p.youthShare[0] + p.youthShare[1] * normal())))
    rows.push({
      kind, is_risky: kind.startsWith('risky'),
      account_age_days: Math.min(5000, Math.max(1, Math.round(logn(p.age)))),
      youth_senders_24h: youth,
      unique_senders_24h: unique,
      round_night_ratio: Math.round(clip01(p.night[0] + p.night[1] * normal()) * 100) / 100,
      median_minutes_to_move_out: Math.min(10000, Math.max(1, Math.round(logn(p.outflow)))),
    })
  }
  return rows
}

// CLI: summary + CSV files for inspection.
if (import.meta.url === `file://${process.argv[1]}`) {
  mkdirSync('scripts/ml/out', { recursive: true })
  const cols = ['kind', 'is_risky', 'account_age_days', 'youth_senders_24h', 'unique_senders_24h', 'round_night_ratio', 'median_minutes_to_move_out'] as const
  for (const s of Object.keys(SPLITS) as Split[]) {
    const rows = generate(s)
    writeFileSync(`scripts/ml/out/${s}.csv`, [cols.join(','), ...rows.map((r) => cols.map((c) => r[c]).join(','))].join('\n') + '\n')
    const byKind: Record<string, number> = {}
    for (const r of rows) byKind[r.kind] = (byKind[r.kind] ?? 0) + 1
    const risky = rows.filter((r) => r.is_risky).length
    console.log(`${s.padEnd(10)} seed=${SPLITS[s].seed} n=${rows.length} risky=${(risky / rows.length * 100).toFixed(1)}%  ` +
      Object.entries(byKind).map(([k, v]) => `${k}=${v}`).join(' '))
  }
  console.log('wrote scripts/ml/out/*.csv (git-ignored)')
}
