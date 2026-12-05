# GuardPay — หยุดคิดก่อนโอน (prototype)

MindGuard Hackathon 2026 · Track 1 *Prevent the Start* · mini-proposal "GuardPay School Pilot"

GuardPay is a **payment security layer**. A bank or e-Wallet calls its risk API before a transfer. If the destination account shows risk signals, the transfer is paused with reasons: medium risk gets a 60-minute cooling-off period, high risk goes to bank staff review, and destinations on the official list are blocked. GuardPay never holds money. Funds stay in the sender's account (held, not sent) and the user can cancel at any time.

> **ต้นแบบ ใช้ข้อมูลจำลอง.** Every person, account and amount is fake. Nothing here is connected to PromptPay, a real bank, DSI or any ministry. It does not show that it prevents gambling.

Live demo: https://guardpay-virid.vercel.app/

## What is in here

| path | what |
|---|---|
| `supabase/migrations/` | schema, RLS, all money functions, seed recipients |
| `supabase/functions/_shared/score.ts` | **the risk rules (single source of truth)**, re-exported as `src/risk/score.ts` |
| `supabase/functions/score-transfer/` | the Risk API Edge Function ([docs/API.md](docs/API.md)) |
| `src/` | simulated bank app (React + Vite): demo login, transfer, result sheets, reviewer queue, dashboard, limits page |
| `scripts/eval.ts` | synthetic evaluation of the rules: precision, recall, false positive rate |
| `scripts/ml/` | AI prototype: synthetic data (`generate.ts`), logistic regression (`train.ts`), rules vs AI (`evaluate.ts`). See [docs/DATA.md](docs/DATA.md), [docs/MODEL_CARD.md](docs/MODEL_CARD.md) |
| `supabase/functions/_shared/model.ts` | AI inference (pure TS) + `model.json`; runs in **shadow mode** only, results in `ai_scores`, reviewers only |
| `src/scam/` + `scripts/typhoon/` | invitation-message checker: rules in the browser; Typhoon only on fictional samples, shown only after a team member approves |
| `scripts/create-demo-users.ts` | creates the 4 demo logins |
| `tests/` | Vitest: rule scenarios, input validation, money + RLS tests on an in-process Postgres (PGlite) |

## Run it

1. Create a Supabase project. Apply the migrations in order: `supabase link` then `supabase db push`, or paste each file from `supabase/migrations/` into the SQL editor.
2. Deploy the Edge Function: `supabase functions deploy score-transfer`. Optionally limit browser calls to your site with `supabase secrets set "ALLOWED_ORIGINS=https://your-app.vercel.app,http://localhost:5173"` (the second entry keeps `npm run dev` working).
3. `cp .env.example .env` and fill in the values. Only `VITE_*` values reach the browser, and that is only the anon key. The service-role key is used by local scripts only. **Never commit `.env`.**
4. `npm install`, `npm run seed:users`, then `npm run dev`.
5. Deploy to Vercel: import the repo and set `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and `VITE_DEMO_PASSWORD` as environment variables.

```bash
npm test          # rules, validation, money, RLS, AI shadow mode, message checker
npm run smoke     # end-to-end checks against your Supabase project (resets demo data)
npm run eval      # synthetic metrics -> public/eval-summary.json (+ eval_runs row if service key set)
npm run build
npx tsx scripts/ml/train.ts      # retrain the AI prototype (deterministic) -> model.json
npx tsx scripts/ml/evaluate.ts   # rules before / after / AI on synthetic test + shifted -> public/ml-eval.json
```

## Demo story (under 3 minutes)

1. **อายุ 13-17** → transfer to "เพื่อนร่วมห้อง" → completes (no signals).
2. Transfer to "เติมเครดิตเกม" → **medium**: paused with reasons and a 60-min countdown. Press **+60 นาที**, then confirm or cancel.
3. Transfer to "งานง่ายรายได้ดี" → **high**: sent to staff review.
4. Log in as **เจ้าหน้าที่** → approve or reject in the queue, or press **+24 ชม.** to show expiry with funds released.
5. Transfer to "บัญชีที่ถูกจำกัดการรับเงิน" → **blocked**.
6. **อายุ 18+** → transfer to "เติมเครดิตเกม" → **medium**: warned with reasons, may confirm straight away or cancel. High and listed destinations behave as for 13-17.
7. **แดชบอร์ด** → scored transactions, precision/recall/FPR (synthetic), latency p50/p95, and the warning A/B results (labelled จำลอง).

## Security model

- All decisions and money changes run in Postgres `security definer` functions inside one transaction, with row locks (`select … for update`). The browser only displays data and calls functions.
- RLS is on for every table. Clients have no write grants. `recipient_profiles`, `eval_labels`, `experiment_events` and `audit_log` are not readable by clients.
- `apply_decision` and `recipient_context` are executable only by the service role, through the Edge Function.
- `audit_log` is append-only: update, delete and truncate are revoked from every role.
- Reviewers see only `awaiting_review` items through `reviewer_queue()`, with a masked destination, amount, age band, level and reasons. They have no access to the transactions table.
- Money is integer satang with `CHECK (available >= 0 AND held >= 0)`. Each transfer has an idempotency key that is unique per sender.

## AI prototype (shadow mode)

AI ต้นแบบฝึกด้วยข้อมูลสังเคราะห์ ทำงานแบบ shadow mode ธนาคารต้องฝึกซ้ำด้วยข้อมูลของตัวเองก่อนใช้จริง. After the rules decide and `apply_decision` commits, `score-transfer` stores a probability and its top factors in `ai_scores` (service role only; replays are not stored again; any AI error is logged and ignored). Reviewers see it in the queue and the dashboard; senders never do. It never changes a level, status or money.

## Honest limits

See the in-app **ข้อจำกัด** page. In short: synthetic data only; the age band is not verified in the prototype; it does not prove prevention of gambling; the eval measures the rules against data we generated ourselves; the warning experiment is simulated; real use needs a bank partner, PDPA compliance and possibly the BOT Regulatory Sandbox.
