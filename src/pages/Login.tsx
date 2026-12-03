import { useState } from 'react'
import { DEMO_PASSWORD, demoEmail, supabase, type DemoKey } from '../lib/supabase'

const LOGINS: { key: DemoKey; title: string; sub: string }[] = [
  { key: 'u15', title: 'ผู้ใช้ อายุ 15', sub: 'กลุ่มเป้าหมาย · เปิดการป้องกัน' },
  { key: 'u17', title: 'ผู้ใช้ อายุ 17', sub: 'กลุ่มเป้าหมาย · เปิดการป้องกัน' },
  { key: 'u19', title: 'ผู้ใช้ อายุ 19', sub: 'กลุ่มควบคุม · ไม่ผ่าน GuardPay' },
  { key: 'reviewer', title: 'เจ้าหน้าที่ธนาคาร', sub: 'ตรวจรายการเสี่ยงสูง · แดชบอร์ด' },
]

export function Login() {
  const [busy, setBusy] = useState<DemoKey | null>(null)
  const [err, setErr] = useState('')

  async function login(k: DemoKey) {
    setBusy(k); setErr('')
    const { error } = await supabase.auth.signInWithPassword({ email: demoEmail(k), password: DEMO_PASSWORD })
    setBusy(null)
    if (error) {
      // Setup hint for developers only; visitors see the plain message.
      console.error('demo login failed (check npm run seed:users and VITE_DEMO_PASSWORD):', error.message)
      setErr('เข้าสู่ระบบไม่สำเร็จ ลองใหม่อีกครั้ง หรือแจ้งทีมผู้จัดเดโม')
    }
  }

  return (
    <section className="login">
      <div className="hero">
        <h1>หยุดคิด<span className="accent">ก่อนโอน</span></h1>
        <p className="lead">
          GuardPay เป็นชั้นเช็กความเสี่ยงที่ธนาคารเรียกใช้ก่อนส่งคำสั่งโอน ถ้าบัญชีปลายทางมีสัญญาณเสี่ยง
          ระบบจะพักรายการพร้อมบอกเหตุผล เงินยังอยู่ในบัญชีผู้โอน และยกเลิกได้ตลอด
        </p>
      </div>
      <h2 className="section-title">เลือกบัญชีทดลอง</h2>
      <div className="login-grid">
        {LOGINS.map((l) => (
          <button key={l.key} className="login-card" onClick={() => login(l.key)} disabled={busy !== null}>
            <strong>{l.title}</strong>
            <span className="muted small">{l.sub}</span>
            {busy === l.key && <span className="small">กำลังเข้าสู่ระบบ…</span>}
          </button>
        ))}
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      <p className="muted small center">ทุกบัญชี ทุกคน และทุกยอดเงินในเดโมนี้เป็นข้อมูลจำลอง ไม่มีการสมัครสมาชิกจริง</p>
    </section>
  )
}
