// POST /functions/v1/score-transfer
// What a bank or e-Wallet would call before sending a transfer. Accepts an age band only
// (never a birth date, name or phone), scores the destination with the shared rules, and
// applies the decision in Postgres (apply_decision) in one locked transaction.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { RULES, scoreTransfer, type RecipientProfile } from '../_shared/score.ts'
import { validateScoreRequest } from '../_shared/validate.ts'
import { recordShadowScore } from '../_shared/shadow.ts'
import type { Model } from '../_shared/model.ts'
import modelJson from '../_shared/model.json' with { type: 'json' }

const ALLOWED_ORIGINS = (Deno.env.get('ALLOWED_ORIGINS') ?? '*').split(',').map((s) => s.trim())

function cors(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') ?? ''
  const allow = ALLOWED_ORIGINS.includes('*') ? '*' : ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0]
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  }
}

const json = (req: Request, status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'Content-Type': 'application/json' } })

const NEXT_ACTION = { low: 'complete', medium: 'cooling_off', high: 'staff_review', blocked: 'blocked' } as const

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) })
  if (req.method !== 'POST') return json(req, 405, { error: 'method_not_allowed' })
  const requestId = crypto.randomUUID()

  // 1. Authenticate the caller (in the demo the simulated bank app passes the logged-in user's JWT).
  const authHeader = req.headers.get('Authorization') ?? ''
  const jwt = authHeader.replace(/^Bearer\s+/i, '')
  if (!jwt) return json(req, 401, { error: 'unauthorized', request_id: requestId })

  const url = Deno.env.get('SUPABASE_URL')!
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const { data: userData, error: userErr } = await admin.auth.getUser(jwt)
  if (userErr || !userData.user) return json(req, 401, { error: 'unauthorized', request_id: requestId })
  const actor = userData.user.id

  // 2. Validate input strictly (extra fields such as name or birth date are rejected).
  let body: unknown
  try { body = await req.json() } catch { return json(req, 400, { error: 'invalid_json', request_id: requestId }) }
  const v = validateScoreRequest(body)
  if (!v.ok) return json(req, 400, { error: v.error, fields: v.fields, request_id: requestId })
  const input = v.value

  // In the prototype the bank's KYC age band is the one stored on the demo profile.
  const { data: profile } = await admin.from('profiles').select('age_band, role').eq('id', actor).single()
  if (!profile || profile.role !== 'user') return json(req, 403, { error: 'forbidden', request_id: requestId })
  if (profile.age_band !== input.age_band) return json(req, 400, { error: 'age_band_mismatch', request_id: requestId })

  // 3. Score (timed: lookup + rules).
  const t0 = performance.now()
  const { data: ctx, error: ctxErr } = await admin.rpc('recipient_context', {
    p_actor: actor, p_sender: input.sender_account_id, p_recipient: input.recipient_account_id,
  })
  if (ctxErr) return json(req, 500, { error: 'context_failed', request_id: requestId })
  if (ctx.error) return json(req, 400, { error: ctx.error, request_id: requestId })

  const result = scoreTransfer({
    ageBand: input.age_band,
    amountSatang: input.amount,
    recentTotalSatang: Number(ctx.recent_total_24h),
    sameOwner: ctx.same_owner,
    profile: ctx.profile as RecipientProfile | null,
  })
  const latencyMs = Math.max(0, Math.round(performance.now() - t0))

  // 4. Apply the decision (money state changes only happen in Postgres).
  const { data: tx, error: txErr } = await admin.rpc('apply_decision', {
    p_actor: actor, p_sender: input.sender_account_id, p_recipient: input.recipient_account_id,
    p_amount: input.amount, p_key: input.idempotency_key, p_age_band: input.age_band,
    p_level: result.level, p_score: result.score, p_reasons: [...result.reasons, ...result.logOnly],
    p_latency_ms: latencyMs, p_hold_minutes: result.holdMinutes ?? RULES.holdMinutes, p_reconfirm_minutes: RULES.reconfirmMinutes,
    p_review_minutes: RULES.reviewMinutes,
  })
  if (txErr) {
    const known = ['insufficient_funds', 'invalid_recipient', 'sender_not_owned', 'invalid_amount', 'invalid_idempotency_key']
      .find((k) => txErr.message.includes(k))
    return json(req, known ? 400 : 500, { error: known ?? 'apply_failed', request_id: requestId })
  }

  // A replayed idempotency key returns the original decision, not a fresh score.
  const level = tx.level as keyof typeof NEXT_ACTION
  const replayed = tx.replayed === true

  // 5. AI prototype, SHADOW MODE: recorded for reviewers only, after the decision is already applied.
  //    It cannot change the level, status or money, is not in the response, and never fails the transfer.
  await recordShadowScore({
    model: modelJson as unknown as Model, txId: tx.id, replayed, profile: ctx.profile as RecipientProfile | null,
    insert: async (row) => await admin.from('ai_scores').insert(row),
    log: (m) => console.error(m, requestId),
  })
  // 18+ at medium has no cooling-off: the held funds can be confirmed or cancelled right away.
  const adultMedium = level === 'medium' && input.age_band === '18+'
  const reasons: string[] = replayed ? (tx.reason_codes as string[]).filter((r) => level !== 'low') : result.reasons
  return json(req, 200, {
    level,
    score: tx.score,
    reasons,
    next_action: adultMedium ? 'confirm' : NEXT_ACTION[level],
    ...(level === 'medium' ? { hold_minutes: adultMedium ? RULES.adultHoldMinutes : RULES.holdMinutes } : {}),
    request_id: requestId,
    replayed,
    transaction: {
      id: tx.id, status: tx.status, amount: tx.amount, warning_variant: tx.warning_variant,
      hold_until: tx.hold_until, decision_deadline: tx.decision_deadline,
    },
  })
})
