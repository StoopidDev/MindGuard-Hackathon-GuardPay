import { useCallback, useEffect, useState } from 'react'
import { errorText, supabase } from '../lib/supabase'
import { ageLabel, baht, countdown, demoTime } from '../lib/format'
import { useClock } from '../lib/clock'
import { REASON_TEXT, type ReasonCode } from '../risk/score'
import { AiShadow, type AiRow } from '../components/AiShadow'

interface Item {
  id: string; recipient_masked: string; amount: number; age_band: string; level: string; score: number
  reason_codes: string[]; demo_created_at: string; decision_deadline: string
}

export function Reviewer() {
  const { now, version, bump } = useClock()
  const [items, setItems] = useState<Item[]>([])
  const [ai, setAi] = useState<Map<string, AiRow>>(new Map())
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('reviewer_queue')
    if (error) setErr(errorText(error.message))
    setItems((data ?? []) as Item[])
    // Shadow-mode AI score. If it cannot load, the queue still works without it.
    const a = await supabase.rpc('reviewer_ai_scores')
    setAi(new Map(((a.data ?? []) as AiRow[]).map((r) => [r.tx_id, r])))
  }, [])
  useEffect(() => { void load() }, [load, version])

  async function decide(id: string, approve: boolean) {
    setBusy(id); setErr('')
    const { error } = await supabase.rpc('reviewer_decide', { p_tx: id, p_approve: approve })
    setBusy(null)
    if (error) setErr(errorText(error.message))
    bump()
  }

  return (
    <div className="stack">
      <section className="card">
        <h2>คิวรายการรอตรวจ <span className="muted small">({items.length})</span></h2>
        <p className="muted small">
          เห็นเฉพาะเลขบัญชีปลายทางแบบปิดบัง ยอด ช่วงอายุ ระดับ และเหตุผล ไม่เห็นชื่อหรือข้อมูลผู้โอน
          อนุมัติ = ผู้ใช้ต้องยืนยันอีกครั้งภายใน 1 ชม. · ปฏิเสธ = ยกเลิกและคืนยอด · ไม่ตัดสินใน 24 ชม. = หมดเวลา คืนยอด
        </p>
        {err && <p className="error" role="alert">{err}</p>}
        {items.length === 0 ? <p className="muted">ไม่มีรายการรอตรวจ</p> : (
          <ul className="queue">
            {items.map((it) => (
              <li key={it.id} className="queue-item">
                <div className="queue-head">
                  <code>{it.recipient_masked}</code>
                  <strong>฿ {baht(it.amount)}</strong>
                  <span className="badge">ช่วงอายุ {ageLabel(it.age_band)}</span>
                  <span className={`badge lv-${it.level}`}>คะแนน {it.score}/100</span>
                </div>
                <ul className="reasons">
                  {it.reason_codes.filter((r) => r in REASON_TEXT).map((r) => <li key={r}>{REASON_TEXT[r as ReasonCode]}</li>)}
                </ul>
                {ai.get(it.id) && <AiShadow s={ai.get(it.id)!} />}
                <div className="queue-foot">
                  <span className="small muted">เข้าคิว {demoTime(it.demo_created_at)} · เหลือ {countdown(new Date(it.decision_deadline).getTime() - now)}</span>
                  <div className="row">
                    <button className="btn small primary" disabled={busy === it.id} onClick={() => decide(it.id, true)}>อนุมัติ</button>
                    <button className="btn small danger" disabled={busy === it.id} onClick={() => decide(it.id, false)}>ปฏิเสธ</button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
