# GuardPay Risk API

What a bank or e-Wallet calls **before** sending a transfer. GuardPay never receives or holds money and does not connect to PromptPay. In this prototype the simulated bank app is the caller and all data is synthetic.

## `POST /functions/v1/score-transfer`

Headers: `Authorization: Bearer <user JWT>` (in production: the bank's service credentials), `apikey: <anon key>`, `Content-Type: application/json`.

### Request

```json
{
  "sender_account_id": "uuid",
  "recipient_account_id": "uuid",
  "amount": 50000,
  "age_band": "15-17",
  "idempotency_key": "8-100 chars [A-Za-z0-9_-]"
}
```

| field | rule |
|---|---|
| `amount` | integer **satang**, 1 to 100,000,000 |
| `age_band` | `15-17` or `18+` from the bank's KYC. Birth date, name and phone are never accepted |
| `idempotency_key` | unique per sender. A repeated key returns the original decision and never debits twice |

Any other field (e.g. `name`, `birth_date`, `phone`) is rejected with `400 unexpected_fields`.

### Response `200`

```json
{
  "level": "medium",
  "score": 50,
  "reasons": ["youth_fan_in", "fast_outflow"],
  "next_action": "cooling_off",
  "hold_minutes": 60,
  "request_id": "uuid",
  "replayed": false,
  "transaction": { "id": "uuid", "status": "held", "amount": 50000, "warning_variant": "guardpay",
                   "hold_until": "…", "decision_deadline": "…" }
}
```

| level | next_action | what happens |
|---|---|---|
| `low` | `complete` | sent now |
| `medium` | `cooling_off` | funds held 60 min, then the user must reconfirm within 1 h, otherwise `expired`; cancel any time |
| `high` | `staff_review` | funds held, sent to bank staff; approve → user reconfirms within 1 h; reject → `cancelled`; no decision in 24 h → `expired` |
| `blocked` | `blocked` | destination on the official list; never sent |

Both age bands are scored with the same rules. One difference: for `18+`, `medium` returns `next_action: "confirm"` with `hold_minutes: 0`; the funds are held and the user may confirm or cancel straight away (no decision within 1 h → `expired`).

`score` is 0-100 (independent signal groups found / 4 × 100; `youth_fan_in` and `many_senders` overlap and count as one group). It is **not** proof that an account is a gambling account, and `low` does not mean "safe".

### Reason codes

| code | rule (starting values, `RULES` in `supabase/functions/_shared/score.ts`) |
|---|---|
| `youth_fan_in` | `youth_senders_24h >= 5` |
| `fast_outflow` | `median_minutes_to_move_out <= 5` |
| `new_account` | `account_age_days < 14` |
| `round_night` | `round_night_ratio >= 0.6` |
| `many_senders` | `unique_senders_24h >= 10` |
| `official_list` | destination on the official list → `blocked` |

Levels count **independent signal groups**. `youth_fan_in` and `many_senders` both say "many people pay into this account", so together they count as one group; both codes are still returned as reasons when the level is medium or high. 0-1 groups = `low` (its reasons are logged, not shown), 2 = `medium`, 3+ = `high`. Example: `youth_fan_in` + `many_senders` alone = `low`; add `fast_outflow` = `medium`. One exception: `new_account` + `many_senders` with nothing else is `low`, because a newly opened shop looks like that (`youth_fan_in` is not covered by the exception). Own-account transfers and amounts under 50 baht (summed over 24 h to the same destination, so splitting does not bypass) are exempt unless the destination is on the official list.

### Errors

`400` `invalid_json`, `unexpected_fields`, `missing_fields`, `invalid_amount`, `invalid_age_band`, `invalid_idempotency_key`, `age_band_mismatch`, `insufficient_funds`, `invalid_recipient`, `sender_not_owned` · `401 unauthorized` · `403 forbidden` · `405 method_not_allowed` · `500`.

### Latency

Each call records `score_latency_ms` (destination lookup + rules). The dashboard shows p50/p95.
