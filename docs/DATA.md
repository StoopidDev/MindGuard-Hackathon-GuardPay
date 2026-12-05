# Synthetic data for the GuardPay AI prototype

`scripts/ml/generate.ts`. Everything here is **made up by the team**. No real accounts, people or transactions. No LLM was used to make it (Typhoon's terms forbid using its output to build AI datasets).

## How it is made

1. For each destination account, draw a **behaviour type** from a fixed mix.
2. The label `is_risky` is decided by the type alone (`risky_*` = 1). It is **never** computed from the rules in `score.ts`.
3. Draw the 5 raw `RecipientProfile` values from that type's distribution:
   - `account_age_days`, `unique_senders_24h`, `median_minutes_to_move_out`: lognormal (median, spread)
   - `youth_senders_24h`: `unique_senders_24h` × a youth share (clipped normal), so youth ≤ unique
   - `round_night_ratio`: clipped normal in 0-1
   - `on_official_list` is not generated (that list is a lookup, not a model input)

Every distribution is wide, so risky and honest accounts overlap. The full parameters are in the `BASE` table in the script.

| type | label | what it stands for | mix (normal) | mix (shifted) |
|---|---|---|---|---|
| `legit_typical` | 0 | ordinary personal account | 55% | 40% |
| `legit_new_shop` | 0 | newly opened honest shop (hard case: new account) | 8% | 10% |
| `legit_club` | 0 | school club collecting fees: many youth senders, money stays (hard case) | 6% | 10% |
| `legit_busy_fast_out` | 0 | busy shop that sweeps money out to a supplier fast (hard case) | 6% | 10% |
| `legit_night_friend` | 0 | friend paid round amounts late at night (hard case) | 5% | 0% |
| `risky_mule` | 1 | obvious mule: new-ish, many youth senders, money out in minutes | 10% | 8% |
| `risky_hidden_mule` | 1 | mule hiding its pattern: older, fewer senders, slower outflow (hard case) | 6% | 16% |
| `risky_collector` | 1 | collector account fed by many youth accounts | 4% | 6% |

## Splits and seeds

Each split is generated independently with its own seed (mulberry32 PRNG), so the same seed always gives the same rows.

| split | seed | n | risky share (actual) | used for |
|---|---|---|---|---|
| train | 1001 | 20,000 | 19.7% | fitting the weights |
| validation | 2002 | 5,000 | 18.9% | choosing the threshold only |
| test | 3003 | 10,000 | 19.9% | final comparison |
| shifted | 4004 | 10,000 | 29.8% | robustness: different world |

**Shifted** changes the world on purpose: risky accounts adapt (move money out 4× slower, accounts 2× older, fewer night round amounts), honest accounts get 1.3× more senders, the mix changes (more hidden mules, clubs and busy shops; no night friends), and risky share rises to 30%.

`npx tsx scripts/ml/generate.ts` prints these counts and writes CSVs to `scripts/ml/out/` (git-ignored).

## Assumptions

- The 5 values are what a bank could compute for a destination account from its own transaction data.
- The type mix and the distribution shapes are the team's guesses. They are **not** measured from any bank.
- Accounts are independent. There is no time, no network between accounts, and no sender history.

## Limitations (read before quoting any number)

- **The data reflects what we believe mules look like.** A model that scores well here has learned our assumptions, not the real world.
- **The team that wrote the data also wrote the rules.** The rule thresholds were known while the distributions were chosen, so the comparison between rules and AI is not independent. The AI also fits this data unusually well because the distributions are lognormal and the model uses log features; that match is by construction.
- No real gambling or mule data was available to us. The IBM AML synthetic dataset (handoff step 7) was not used.
- Shifted is one shift we imagined. Real criminals change in ways we cannot predict.
