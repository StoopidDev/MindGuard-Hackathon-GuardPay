import { LEVEL_TEXT } from '../lib/format'
import type { Level } from '../lib/supabase'

const ORDER: Level[] = ['low', 'medium', 'high', 'blocked']

/** One bar per level, length = share of the largest count. Name and numbers are printed, so colour is never alone. */
export function LevelChart({ counts }: { counts: Record<string, number> }) {
  const values = ORDER.map((level) => ({ level, n: Number(counts[level] ?? 0) }))
  const total = values.reduce((s, v) => s + v.n, 0)
  const max = Math.max(1, ...values.map((v) => v.n))
  if (total === 0) return <p className="muted">ยังไม่มีรายการ</p>
  return (
    <ul className="bars">
      {values.map(({ level, n }) => (
        <li key={level} className="bar-row" title={`${LEVEL_TEXT[level]}: ${n} จาก ${total} รายการ`}>
          <span>{LEVEL_TEXT[level]}</span>
          <span className="bar-track" aria-hidden="true">
            {n > 0 && <span className={`bar bar-${level}`} style={{ width: `${(n / max) * 100}%` }} />}
          </span>
          <span className="num">{n} <span className="muted small">({Math.round((n / total) * 100)}%)</span></span>
        </li>
      ))}
    </ul>
  )
}
