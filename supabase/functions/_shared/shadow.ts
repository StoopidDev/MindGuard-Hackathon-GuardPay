// Shadow-mode AI scoring for the score-transfer Edge Function. Pure TS so it can be tested in Node.
// Runs only after apply_decision succeeded. Never throws: any failure is reported and the transfer goes on.
import { predict, type Model } from './model.ts'
import type { RecipientProfile } from './score.ts'

export interface AiScoreRow { tx_id: string; model_version: string; probability: number; top_factors: unknown }
export type ShadowOutcome = 'stored' | 'skipped_replay' | 'skipped_no_profile' | 'failed'

export async function recordShadowScore(opts: {
  model: Model
  txId: string
  replayed: boolean
  profile: RecipientProfile | null
  insert: (row: AiScoreRow) => Promise<{ error: unknown }>
  log?: (msg: string) => void
}): Promise<ShadowOutcome> {
  if (opts.replayed) return 'skipped_replay' // the original request already stored its score
  if (!opts.profile) return 'skipped_no_profile'
  try {
    const s = predict(opts.model, opts.profile)
    const { error } = await opts.insert({ tx_id: opts.txId, model_version: s.model_version,
                                          probability: s.probability, top_factors: s.top_factors })
    if (error) throw error
    return 'stored'
  } catch (e) {
    opts.log?.(`ai_shadow_failed: ${e instanceof Error ? e.message : JSON.stringify(e)}`)
    return 'failed'
  }
}
