// GuardPay AI prototype: logistic regression inference. Pure TypeScript, no imports at runtime, so the same
// code runs in the Edge Function (Deno), the training/evaluation scripts (Node) and tests.
// SHADOW MODE ONLY: the probability is recorded for reviewers and never changes a level, status or money.
// Trained on synthetic data only (scripts/ml/train.ts, docs/MODEL_CARD.md).
import type { RecipientProfile } from './score.ts'

export const FEATURES = [
  'account_age_days', 'youth_senders_24h', 'unique_senders_24h', 'round_night_ratio', 'median_minutes_to_move_out',
] as const
export type FeatureName = typeof FEATURES[number]
export type FeatureInput = Pick<RecipientProfile, FeatureName>

export interface Model {
  version: string
  features: readonly FeatureName[]
  /** Fixed transform before standardization: log1p for counts, days and minutes; identity for the ratio. */
  transform: Record<FeatureName, 'log1p' | 'identity'>
  mean: number[]
  std: number[]
  weights: number[]
  bias: number
  /** Chosen on the validation split only. */
  threshold: number
}

export const TRANSFORM: Model['transform'] = {
  account_age_days: 'log1p', youth_senders_24h: 'log1p', unique_senders_24h: 'log1p',
  round_night_ratio: 'identity', median_minutes_to_move_out: 'log1p',
}

export function rawVector(x: FeatureInput, transform = TRANSFORM): number[] {
  return FEATURES.map((f) => {
    const v = Number(x[f])
    if (!Number.isFinite(v)) throw new Error(`invalid_feature:${f}`)
    return transform[f] === 'log1p' ? Math.log1p(Math.max(0, v)) : v
  })
}

export function standardize(raw: number[], m: Pick<Model, 'mean' | 'std'>): number[] {
  return raw.map((v, i) => (v - m.mean[i]) / (m.std[i] || 1))
}

export const sigmoid = (z: number) => (z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z)))

export interface Factor { feature: FeatureName; value: number; contribution: number }
export interface AiScore { model_version: string; probability: number; flagged: boolean; top_factors: Factor[] }

/** Probability of "risky" plus the factors that pushed it (weight x standardized value), largest first. */
export function predict(model: Model, x: FeatureInput, topN = 3): AiScore {
  const z = standardize(rawVector(x, model.transform), model)
  const contrib = z.map((v, i) => model.weights[i] * v)
  const probability = sigmoid(model.bias + contrib.reduce((a, b) => a + b, 0))
  const top_factors = FEATURES.map((f, i) => ({ feature: f, value: Number(x[f]), contribution: Math.round(contrib[i] * 1000) / 1000 }))
    .sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution))
    .slice(0, topN)
  return { model_version: model.version, probability: Math.round(probability * 10000) / 10000,
           flagged: probability >= model.threshold, top_factors }
}

/** Thai labels for reviewer screens. Direction: positive contribution raises the probability. */
export const FACTOR_TEXT: Record<FeatureName, string> = {
  account_age_days: 'อายุบัญชี',
  youth_senders_24h: 'จำนวนบัญชีเยาวชนที่โอนเข้า 24 ชม.',
  unique_senders_24h: 'จำนวนผู้โอนเข้า 24 ชม.',
  round_night_ratio: 'สัดส่วนยอดกลมช่วงกลางดึก',
  median_minutes_to_move_out: 'เวลาที่เงินถูกโอนออกต่อ (นาที)',
}
