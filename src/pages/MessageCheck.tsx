// Message checker: separate from transfers. Its result never changes a risk level, a status or money.
// Text typed here is checked by rules in the browser only: never sent anywhere, never stored.
import { useState } from 'react'
import { checkMessage, MAX_MESSAGE_LENGTH, VERDICT_TEXT, type MessageVerdict } from '../scam/messageRules'
import { SAMPLE_MESSAGES } from '../scam/samples'
import reviewed from '../scam/typhoon-reviewed.json'

interface Reviewed { id: string; result: { verdict: 'risk_signals' | 'no_signals'; points: string[] } }
const REVIEWED = new Map((reviewed.items as Reviewed[]).map((r) => [r.id, r.result]))

function Verdict({ v }: { v: MessageVerdict }) {
  return (
    <div className={v.kind === 'risk_signals' ? 'verdict risk' : 'verdict none'} role="status">
      <strong>{VERDICT_TEXT[v.kind]}</strong>
      {v.kind === 'risk_signals' && (
        <ul className="reasons">
          {v.matches.map((m) => (
            <li key={m.code}>{m.label}: {m.snippets.map((s) => <mark key={s}>{s}</mark>).reduce<React.ReactNode[]>((a, x, i) => (i ? [...a, ', ', x] : [x]), [])}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function MessageCheck() {
  const [text, setText] = useState('')
  const [result, setResult] = useState<MessageVerdict | null>(null)

  return (
    <div className="stack">
      <p className="notice">
        ตัวตรวจนี้<strong>แยกจากการโอน</strong> ผลไม่เปลี่ยนระดับความเสี่ยงหรือเงิน ข้อความที่พิมพ์ตรวจด้วยกติกาในเบราว์เซอร์เท่านั้น
        <strong> ไม่ส่งออกและไม่เก็บ</strong> ไม่ได้ใช้ AI
      </p>

      <section className="card">
        <h2>ตรวจข้อความชวน</h2>
        <form className="form" onSubmit={(e) => { e.preventDefault(); setResult(checkMessage(text)) }}>
          <label>
            วางข้อความที่ได้รับ (ไม่เกิน {MAX_MESSAGE_LENGTH} ตัวอักษร อย่าใส่ชื่อ เบอร์ หรือเลขบัญชีจริง)
            <textarea rows={4} maxLength={MAX_MESSAGE_LENGTH} value={text}
                      onChange={(e) => { setText(e.target.value); setResult(null) }} />
          </label>
          <button className="btn primary" disabled={!text.trim()}>ตรวจด้วยกติกา</button>
        </form>
        {result && <Verdict v={result} />}
        <p className="muted small">กติกาดูคำที่พบบ่อยในข้อความชวน เช่น เครดิตฟรี งานง่ายรายได้ดี ขอใช้บัญชี ขอรหัส OTP
           ข้อความหลอกที่เขียนต่างออกไปอาจไม่ถูกจับ และข้อความสุจริตบางข้อความอาจถูกจับผิด</p>
      </section>

      <section className="card">
        <h2>ตัวอย่างข้อความสมมติ</h2>
        <p className="muted small">ทีมเขียนขึ้นเอง ไม่มีข้อมูลบุคคลจริง แสดงผลกติกา และผลจาก Typhoon (LLM) เฉพาะรายการที่คนในทีมตรวจและอนุมัติแล้ว
           Typhoon ไม่ได้ถูกเรียกจากหน้าเว็บนี้</p>
        <ul className="samples">
          {SAMPLE_MESSAGES.map((s) => {
            const t = REVIEWED.get(s.id)
            return (
              <li key={s.id} className="sample">
                <span className="badge">{s.kind}</span>
                <p>“{s.text}”</p>
                <div className="small"><span className="muted">กติกา: </span><Verdict v={checkMessage(s.text)} /></div>
                <div className="small">
                  <span className="muted">ผลจาก Typhoon ที่ทีมตรวจแล้ว: </span>
                  {t ? (
                    <>
                      <strong>{VERDICT_TEXT[t.verdict]}</strong>
                      {t.points.length > 0 && <ul className="reasons">{t.points.map((p) => <li key={p}>{p}</li>)}</ul>}
                    </>
                  ) : <span className="muted">ยังไม่มีผลที่ผ่านการตรวจ</span>}
                </div>
              </li>
            )
          })}
        </ul>
      </section>
    </div>
  )
}
