// Reviewer-only display of the AI prototype score. Shadow mode: it has no effect on the decision.
import { FACTOR_TEXT, type Factor } from '../../supabase/functions/_shared/model'

export interface AiRow { tx_id: string; model_version: string; probability: number; top_factors: Factor[]
                         level: string; status: string; recipient_masked: string; demo_created_at: string }

export function AiShadow({ s }: { s: AiRow }) {
  return (
    <div className="ai-shadow">
      <div><strong>AI ประเมินความเสี่ยง {(Number(s.probability) * 100).toFixed(0)}%</strong>{' '}
        <span className="badge">ทดลอง ไม่มีผลต่อการตัดสิน</span></div>
      <ul className="small">
        {s.top_factors.map((f) => (
          <li key={f.feature}>{FACTOR_TEXT[f.feature]} = {f.value}{' '}
            <span className="muted">({f.contribution >= 0 ? 'ดันคะแนนขึ้น' : 'ดันคะแนนลง'} {Math.abs(f.contribution).toFixed(2)})</span></li>
        ))}
      </ul>
      <span className="muted small">โมเดล {s.model_version} ฝึกด้วยข้อมูลสังเคราะห์ ผู้โอนไม่เห็นค่านี้</span>
    </div>
  )
}
