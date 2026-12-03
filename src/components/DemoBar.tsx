import { useState } from 'react'
import { errorText, supabase } from '../lib/supabase'
import { useClock } from '../lib/clock'

export function DemoBar() {
  const { now, offsetMs, bump } = useClock()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [open, setOpen] = useState(false) // only matters on narrow screens, where the controls fold away

  async function run(fn: () => PromiseLike<{ error: unknown }>, done: string) {
    setBusy(true); setMsg('')
    const { error } = await fn()
    setBusy(false)
    setMsg(error ? errorText((error as Error).message) : done)
    bump()
  }

  const advanced = offsetMs > 0
  return (
    <div className={open ? 'demobar open' : 'demobar'} role="region" aria-label="แถบควบคุมเดโม">
      <span className="demobar-label">เดโม</span>
      <span className="small">
        เวลาจำลอง <strong>{new Date(now).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</strong>
        {advanced && <span className="muted"> (+{Math.round(offsetMs / 60000).toLocaleString('th-TH')} นาที)</span>}
      </span>
      <button className="btn small ghost demobar-toggle" aria-expanded={open} aria-controls="demo-actions"
              onClick={() => setOpen(!open)}>{open ? 'ซ่อน' : 'ควบคุม'}</button>
      <div className="demobar-actions" id="demo-actions">
        <button className="btn small" disabled={busy}
                onClick={() => run(() => supabase.rpc('demo_advance', { p_minutes: 60 }), 'ข้ามเวลา 60 นาทีแล้ว')}>+60 นาที</button>
        <button className="btn small" disabled={busy}
                onClick={() => run(() => supabase.rpc('demo_advance', { p_minutes: 24 * 60 }), 'ข้ามเวลา 24 ชม. แล้ว')}>+24 ชม.</button>
        <button className="btn small ghost" disabled={busy}
                onClick={() => { if (confirm('ล้างรายการทั้งหมดและคืนยอดเริ่มต้น?')) void run(() => supabase.rpc('demo_reset'), 'รีเซ็ตข้อมูลแล้ว') }}>รีเซ็ต</button>
      </div>
      {msg && <span className="small muted" aria-live="polite">{msg}</span>}
    </div>
  )
}
