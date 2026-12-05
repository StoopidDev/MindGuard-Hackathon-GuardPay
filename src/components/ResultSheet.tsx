import { useEffect, useRef, useState } from 'react'
import type { Tx } from '../lib/supabase'
import { Icon } from './Icon'
import { baht, countdown, demoTime, STATUS_TEXT } from '../lib/format'
import { REASON_TEXT, RULES, type ReasonCode } from '../risk/score'

interface Props {
  tx: Tx
  recipientName: string
  now: number
  onClose: () => void
  /** Both return a Thai error message, or null on success. */
  onChoice: (c: 'continue' | 'cancel' | 'delay') => Promise<string | null>
  onConfirm: () => Promise<string | null>
}

const SHOWN = new Set(['youth_fan_in', 'fast_outflow', 'new_account', 'round_night', 'many_senders', 'official_list'])

export function ResultSheet({ tx, recipientName, now, onClose, onChoice, onConfirm }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  // A ref as well as state: two clicks can arrive before the buttons re-render as disabled.
  const inFlight = useRef(false)
  async function run(action: () => Promise<string | null>) {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true); setErr('')
    setErr((await action()) ?? '')
    setBusy(false)
    inFlight.current = false
  }
  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])

  const reasons = tx.level === 'low' ? [] : tx.reason_codes.filter((r) => SHOWN.has(r)) as ReasonCode[]
  const pending = ['held', 'awaiting_reconfirm', 'awaiting_review', 'awaiting_confirm'].includes(tx.status)
  const deadline = tx.status === 'held' ? tx.hold_until : tx.decision_deadline
  const left = deadline ? new Date(deadline).getTime() - now : 0
  const guardpay = tx.warning_variant === 'guardpay'
  // 18+ at medium is only warned: no cooling-off, confirm or cancel straight away.
  const noWait = tx.level === 'medium' && tx.age_band === '18+'

  let tone = 'ok', title = '', body: React.ReactNode = null
  if (tx.status === 'blocked') {
    tone = 'blocked'
    title = 'ทำรายการนี้ไม่ได้ ปลายทางถูกจำกัดการรับเงิน'
    body = tx.level === 'blocked'
      ? <p>ไม่มีการส่งเงิน ยอดเงินของคุณไม่ถูกตัด หากคิดว่าผิดพลาด ติดต่อสายด่วน 1441</p>
      // Held first, then the destination was added to the official list before the user confirmed.
      : <p>ระหว่างพักรายการ ปลายทางถูกเพิ่มในรายชื่อทางการที่ถูกจำกัดการรับเงิน ไม่มีการส่งเงิน
           ยอดที่กันไว้กลับเข้าบัญชีของคุณแล้ว หากคิดว่าผิดพลาด ติดต่อสายด่วน 1441</p>
  } else if (tx.status === 'cancelled' || tx.status === 'expired') {
    tone = 'closed'
    title = STATUS_TEXT[tx.status]
    body = <p>ไม่มีการส่งเงิน ยอดที่กันไว้กลับเข้าบัญชีของคุณแล้ว</p>
  } else if (tx.status === 'completed' && tx.level !== 'low') {
    title = STATUS_TEXT[tx.status]
    body = <p>ส่งคำสั่งโอนแล้วหลังจากคุณยืนยัน</p>
  } else if (tx.level === 'low') {
    title = tx.status === 'completed' ? 'โอนสำเร็จ' : STATUS_TEXT[tx.status]
    body = <p>ไม่พบสัญญาณที่ต้องพักรายการ ซึ่งไม่ได้แปลว่าปลายทางปลอดภัยแน่นอน</p>
  } else if (guardpay) {
    tone = tx.level === 'high' ? 'high' : 'medium'
    title = noWait ? 'ตรวจสอบก่อนโอน' : 'พักรายการเพื่อตรวจสอบ'
    body = (
      <>
        <p>เราพบสัญญาณความเสี่ยงที่บัญชีปลายทาง ({reasons.length} ข้อ):</p>
        <ul className="reasons">{reasons.map((r) => <li key={r}>{REASON_TEXT[r]}</li>)}</ul>
        {noWait ? (
          <p>ธนาคาร<strong>ยังไม่ส่งคำสั่งโอน</strong> คุณเลือกได้ว่าจะยืนยันโอนตอนนี้หรือยกเลิก
             ถ้าไม่เลือกภายใน {RULES.reconfirmMinutes} นาที รายการจะยกเลิกและคืนยอดอัตโนมัติ</p>
        ) : tx.level === 'medium' ? (
          <p>ธนาคาร<strong>ยังไม่ส่งคำสั่งโอน</strong> เงินยังอยู่ในบัญชีของคุณ ระบบกันยอดไว้ {RULES.holdMinutes} นาทีเพื่อให้มีเวลาทบทวน
             จากนั้นต้องกดยืนยันอีกครั้งภายใน {RULES.reconfirmMinutes / 60} ชม. ไม่ยืนยัน = ยกเลิกและคืนยอด คุณยกเลิกได้ตลอด แต่เร่งเวลาไม่ได้</p>
        ) : (
          <p>รายการนี้ส่งให้เจ้าหน้าที่ธนาคารตรวจ (เจ้าหน้าที่เห็นเฉพาะเลขบัญชีปลายทางแบบปิดบัง ยอด ช่วงอายุ และเหตุผล ไม่มีการแจ้งผู้ปกครองหรือโรงเรียน)
             ถ้าไม่มีการตัดสินภายใน 24 ชม. รายการจะยกเลิกและคืนยอดอัตโนมัติ คุณยกเลิกเองได้ตลอด</p>
        )}
      </>
    )
  } else {
    tone = tx.level === 'high' ? 'high' : 'medium'
    title = 'รายการนี้อาจมีความเสี่ยง โปรดตรวจสอบก่อนโอน'
    body = <p className="muted small">{noWait ? 'ยืนยันโอนหรือยกเลิกได้ภายในเวลาที่แสดง' : 'ระบบพักรายการไว้จนถึงเวลาที่แสดง'}</p>
  }

  return (
    <dialog ref={ref} className={`sheet tone-${tone}`} onClose={onClose} aria-labelledby="sheet-title">
      <div className="sheet-head">
        <span className="sheet-icon">
          <Icon name={tone === 'ok' ? 'check' : tone === 'blocked' ? 'block' : tone === 'closed' ? 'close' : 'pause'} />
        </span>
        <h2 id="sheet-title">{title}</h2>
      </div>
      <div className="sheet-meta">
        <span>{recipientName}</span>
        <strong>฿ {baht(tx.amount)}</strong>
        <span className="muted small">{demoTime(tx.demo_created_at)} · สถานะ: {STATUS_TEXT[tx.status]}</span>
      </div>
      {body}
      {pending && deadline && (
        <div className="countdown" aria-live="polite">
          <span>{tx.status === 'held' ? 'ครบช่วงทบทวนใน' : tx.status === 'awaiting_review' ? 'เจ้าหน้าที่ต้องตัดสินภายใน' : 'ยืนยันได้อีก'}</span>
          <strong>{countdown(left)}</strong>
          <span className="muted small">สิ้นสุด {demoTime(deadline)} (เวลาจำลอง)</span>
        </div>
      )}
      {pending ? (
        <div className="sheet-actions stacked" aria-busy={busy}>
          {/* Inside the pinned block so a failed action is never hidden behind the buttons. */}
          {err && <p className="error" role="alert">{err}</p>}
          <button className="btn danger solid" disabled={busy} onClick={() => run(() => onChoice('cancel'))}>ยกเลิกรายการ</button>
          {tx.status === 'awaiting_reconfirm' && (
            <button className="btn" disabled={busy} onClick={() => run(onConfirm)}>{noWait ? 'ยืนยันโอน' : 'ยืนยันโอนอีกครั้ง'}</button>
          )}
          <div className="sheet-secondary">
            <button className="btn ghost" disabled={busy} onClick={() => run(() => onChoice('delay'))}>ปิดไว้ก่อน ตัดสินใจทีหลัง</button>
            {tx.status !== 'awaiting_reconfirm' && !noWait && (
              <button className="btn ghost" disabled={busy} onClick={() => run(() => onChoice('continue'))}>รับทราบ รอตามขั้นตอน</button>
            )}
          </div>
          {busy && <span className="small muted center" role="status">กำลังดำเนินการ…</span>}
        </div>
      ) : (
        <div className="sheet-actions">
          <button className="btn primary" onClick={() => ref.current?.close()}>ปิด</button>
        </div>
      )}
    </dialog>
  )
}
