// Screening-test view of the rule evaluation: "out of 1,000 destination accounts".
// Sensitivity and false-positive rate come from the confusion counts written by the evaluation scripts.
// The share of risky accounts (prevalence) is an assumption the viewer chooses; it is not measured.

export interface Confusion { tp: number; fp: number; tn: number; fn: number }

export interface Screening {
  sensitivity: number
  specificity: number
  /** Share of warnings that point at a risky account, at the chosen prevalence. */
  ppv: number
  /** Whole accounts out of `total`, for the dot picture. */
  caught: number
  missed: number
  falseAlarm: number
  passed: number
}

export function screen(c: Confusion, prevalence: number, total = 1000): Screening {
  const sensitivity = c.tp / (c.tp + c.fn)
  const falsePositiveRate = c.fp / (c.fp + c.tn)
  const flaggedRisky = sensitivity * prevalence
  const flagged = flaggedRisky + falsePositiveRate * (1 - prevalence)

  const risky = Math.round(total * prevalence)
  const honest = total - risky
  const caught = Math.round(risky * sensitivity)
  const falseAlarm = Math.round(honest * falsePositiveRate)

  return {
    sensitivity,
    specificity: 1 - falsePositiveRate,
    ppv: flagged > 0 ? flaggedRisky / flagged : 0,
    caught,
    missed: risky - caught,
    falseAlarm,
    passed: honest - falseAlarm,
  }
}
