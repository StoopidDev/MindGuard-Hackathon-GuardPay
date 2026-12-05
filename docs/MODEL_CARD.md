# Model card: GuardPay AI prototype `lr-synth-2026-12-05`

> AI ต้นแบบฝึกด้วยข้อมูลสังเคราะห์ ทำงานแบบ shadow mode ธนาคารต้องฝึกซ้ำด้วยข้อมูลของตัวเองก่อนใช้จริง

## What it is

Logistic regression on the 5 raw destination-account values, written in plain TypeScript.

- Inference: `supabase/functions/_shared/model.ts` (pure TS, shared by the Edge Function, the scripts and the tests)
- Weights: `supabase/functions/_shared/model.json`
- Training: `scripts/ml/train.ts`; evaluation: `scripts/ml/evaluate.ts`; data: [DATA.md](DATA.md)

Inputs are transformed with `log1p` (age, youth senders, unique senders, minutes to move out; the ratio is kept as is), standardized with the training mean and std, then `p = sigmoid(bias + Σ weight × z)`. Training is full-batch gradient descent from zero weights (3000 epochs, step 0.5, L2 0.001), so the same seeds give the same model; `tests/ml.test.ts` retrains and checks the committed `model.json` matches exactly.

**Explanation:** each score returns the top 3 factors, `weight × standardized value`. A positive number pushes the probability up.

| feature (after log1p / standardization) | weight |
|---|---|
| account_age_days | -1.195 (older → lower) |
| youth_senders_24h | +1.596 |
| unique_senders_24h | -1.793 (given the youth count, more non-youth senders → lower) |
| round_night_ratio | +1.334 |
| median_minutes_to_move_out | -3.692 (faster outflow → higher) |
| bias | -4.805 |

**Threshold 0.16**, chosen on the validation split only: the highest validation recall whose validation false positive rate is no worse than the rules' at training time (0.054, before the new-shop exception). The test and shifted splits were not used to pick anything.

## Intended use

- **Shadow mode in the prototype:** after the rules decide, the Edge Function stores the AI probability and top factors in `ai_scores`. Reviewers see it, marked as experimental with no effect on the decision. It never changes a level, a status or money, it is never shown to the sender, and if it fails the transfer still goes through.
- Showing a bank what an explainable score could look like, and a starting point a bank would **retrain on its own labelled data**.

## Not for

- Deciding, holding or blocking any transfer.
- Labelling an account as a gambling or mule account, or as "safe".
- Quoting as real-world accuracy. Do not say "AI แม่น X% ในโลกจริง".
- Any use on real people's data without the bank retraining, validating and getting legal sign-off (PDPA).

## Results (synthetic data only)

`npx tsx scripts/ml/evaluate.ts` (written to `public/ml-eval.json`). Positive = flagged: rules at medium or high, AI at p ≥ 0.16. "Rules before" is the level from the raw signal count (commit 51c3bce); "rules after" is the current rules: `youth_fan_in` + `many_senders` count as one group, and `new_account` + `many_senders` with nothing else does not warn (new-shop exception).

**Test** (seed 3003, n = 10,000, 1,987 risky)

| method | precision | recall | FPR | tp / fp / tn / fn |
|---|---|---|---|---|
| rules before | 0.544 | 0.755 | 0.157 | 1500 / 1259 / 6754 / 487 |
| rules after | 0.801 | 0.607 | 0.037 | 1206 / 300 / 7713 / 781 |
| AI | 0.829 | 0.973 | 0.050 | 1934 / 398 / 7615 / 53 |

**Shifted** (seed 4004, n = 10,000, 2,984 risky)

| method | precision | recall | FPR | tp / fp / tn / fn |
|---|---|---|---|---|
| rules before | 0.397 | 0.505 | 0.326 | 1507 / 2286 / 4730 / 1477 |
| rules after | 0.456 | 0.163 | 0.083 | 487 / 581 / 6435 / 2497 |
| AI | 0.813 | 0.663 | 0.065 | 1978 / 454 / 6562 / 1006 |

Share flagged by type (test): rules before / rules after / AI

| type | before | after | AI |
|---|---|---|---|
| legit_busy_fast_out | 0.690 | 0.269 | 0.352 |
| legit_club | 0.889 | 0.007 | 0.000 |
| legit_new_shop | 0.355 | 0.153 | 0.121 |
| legit_night_friend | 0.038 | 0.034 | **0.183** |
| legit_typical | 0.005 | 0.000 | 0.001 |
| risky_collector | 0.989 | 0.668 | 1.000 |
| risky_hidden_mule | 0.245 | 0.081 | 0.908 |
| risky_mule | 0.955 | 0.880 | 1.000 |

## How to read this honestly

- **The AI wins here largely by construction.** The same team wrote the data generator, the rules and the model. The data is lognormal and the model uses log features, so a linear model fits it very well. This shows the pipeline works, not that the model is accurate on real accounts.
- **The AI is worse than the rules for honest night-time friends** (18.3% vs 3.4% wrongly flagged on test) and for busy shops that sweep money out fast (35.2% vs 26.9%).
- **AI recall drops from 0.973 to 0.663 on the shifted split.** When risky accounts change behaviour, the model misses a third of them.
- **Counting `youth_fan_in` + `many_senders` once costs a lot of recall on this data** (before / current rules: 0.755 / 0.607 on test, 0.505 / 0.163 on shifted) while cutting FPR 0.157 / 0.037 and 0.326 / 0.083. Which trade-off is right needs real bank data.
- **The new-shop exception was chosen after looking at who was wrongly flagged on this synthetic data.** On test it moved FPR from 0.055 to 0.037 and honest new shops from 0.330 to 0.153, with recall 0.608 to 0.607. A new mule account with many adult senders and no other signal now passes.
- Probabilities are not calibrated to any real base rate.

## Limitations

Synthetic data only (see [DATA.md](DATA.md)); 5 features, no time or network information; no fairness analysis (the data has no demographic attributes); one model family; threshold tuned to match the false-alarm rate the rules had at training time, on our own validation data.
