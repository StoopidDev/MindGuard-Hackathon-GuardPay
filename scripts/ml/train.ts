// Train the GuardPay AI prototype: logistic regression with standardization, in plain TypeScript.
// Full-batch gradient descent from zero weights (deterministic: same data -> same model).
// Threshold is chosen on the VALIDATION split only: the highest recall whose validation false positive rate is
// no worse than the current rules' validation FPR (same false-alarm budget). The test splits are not read here.
//
// Usage: npx tsx scripts/ml/train.ts  -> writes supabase/functions/_shared/model.json
import { writeFileSync } from 'node:fs'
import { generate, type Row } from './generate.ts'
import { FEATURES, predict, rawVector, sigmoid, TRANSFORM, type Model } from '../../supabase/functions/_shared/model.ts'
import { countSignalGroups, detectSignals, scoreTransfer } from '../../supabase/functions/_shared/score.ts'

export const VERSION = 'lr-synth-2026-12-05'
const EPOCHS = 3000, LR = 0.5, L2 = 1e-3

export function fit(rows: Row[]): Omit<Model, 'threshold'> {
  const X = rows.map((r) => rawVector(r, TRANSFORM))
  const y = rows.map((r) => (r.is_risky ? 1 : 0))
  const d = FEATURES.length, n = X.length
  const mean = Array.from({ length: d }, (_, j) => X.reduce((a, x) => a + x[j], 0) / n)
  const std = Array.from({ length: d }, (_, j) => Math.sqrt(X.reduce((a, x) => a + (x[j] - mean[j]) ** 2, 0) / n) || 1)
  const Z = X.map((x) => x.map((v, j) => (v - mean[j]) / std[j]))
  const w = new Array(d).fill(0)
  let b = 0
  for (let e = 0; e < EPOCHS; e++) {
    const gw = new Array(d).fill(0)
    let gb = 0
    for (let i = 0; i < n; i++) {
      const err = sigmoid(b + Z[i].reduce((a, v, j) => a + v * w[j], 0)) - y[i]
      for (let j = 0; j < d; j++) gw[j] += err * Z[i][j]
      gb += err
    }
    for (let j = 0; j < d; j++) w[j] -= LR * (gw[j] / n + L2 * w[j])
    b -= LR * (gb / n)
  }
  const r6 = (x: number) => Math.round(x * 1e6) / 1e6
  return { version: VERSION, features: FEATURES, transform: TRANSFORM, mean: mean.map(r6), std: std.map(r6), weights: w.map(r6), bias: r6(b) }
}

const rate = (num: number, den: number) => (den ? num / den : 0)
export const rulesFlag = (r: Row) => scoreTransfer({ ageBand: '15-17', amountSatang: 50000, recentTotalSatang: 0, sameOwner: false,
                                                     profile: { ...r, on_official_list: false } }).level !== 'low'

/** The rules as they were when the model was trained (no new-shop exception). Only used for the false-alarm budget,
 *  so a later rule change does not silently move the committed AI threshold. */
const budgetFlag = (r: Row) => countSignalGroups(detectSignals({ ...r, on_official_list: false })) >= 2

export function chooseThreshold(model: Omit<Model, 'threshold'>, val: Row[]) {
  const neg = val.filter((r) => !r.is_risky), pos = val.filter((r) => r.is_risky)
  const budget = rate(neg.filter(budgetFlag).length, neg.length)
  const p = (r: Row) => predict({ ...model, threshold: 1 }, r).probability
  const pPos = pos.map(p), pNeg = neg.map(p)
  let best = { threshold: 0.5, recall: -1, fpr: 1 }
  for (let t = 0.01; t <= 0.99; t = Math.round((t + 0.01) * 100) / 100) {
    const fpr = rate(pNeg.filter((x) => x >= t).length, neg.length)
    const recall = rate(pPos.filter((x) => x >= t).length, pos.length)
    if (fpr <= budget && recall > best.recall) best = { threshold: t, recall, fpr }
  }
  return { ...best, rules_validation_fpr: budget }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const base = fit(generate('train'))
  const sel = chooseThreshold(base, generate('validation'))
  const model: Model = { ...base, threshold: sel.threshold }
  writeFileSync('supabase/functions/_shared/model.json', JSON.stringify(model, null, 2) + '\n')
  console.log('weights (standardized):', Object.fromEntries(FEATURES.map((f, i) => [f, model.weights[i]])), 'bias', model.bias)
  console.log(`threshold ${sel.threshold} (validation: recall ${sel.recall.toFixed(3)}, FPR ${sel.fpr.toFixed(3)}; rules FPR budget ${sel.rules_validation_fpr.toFixed(3)})`)
  console.log('wrote supabase/functions/_shared/model.json')
}
