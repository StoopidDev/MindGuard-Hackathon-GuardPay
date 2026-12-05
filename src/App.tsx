import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { configured, supabase, type Profile } from './lib/supabase'
import { ClockProvider } from './lib/clock'
import { ageLabel } from './lib/format'
import { Login } from './pages/Login'
import { Home } from './pages/Home'
import { Reviewer } from './pages/Reviewer'
import { Dashboard } from './pages/Dashboard'
import { Limits } from './pages/Limits'
import { HowItWorks } from './pages/HowItWorks'
import { MessageCheck } from './pages/MessageCheck'
import { DemoBar } from './components/DemoBar'
import { ThemeToggle } from './components/ThemeToggle'

type Tab = 'home' | 'review' | 'dashboard' | 'howto' | 'message' | 'limits'

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [tab, setTab] = useState<Tab>('home')
  const [ready, setReady] = useState(false)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true) })
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  // Keyed on the user, not the session object: Supabase emits a new session when the window is refocused or the
  // token refreshes, and that must not throw the viewer back to the first tab.
  const userId = session?.user.id
  useEffect(() => {
    if (!userId) { setProfile(null); return }
    supabase.from('profiles').select('*').eq('id', userId).maybeSingle()
      .then(({ data }) => {
        setProfile(data as Profile | null)
        setTab(data?.role === 'reviewer' ? 'review' : 'home')
      })
  }, [userId])

  const tabs: [Tab, string][] = profile?.role === 'reviewer'
    ? [['review', 'คิวตรวจ'], ['dashboard', 'แดชบอร์ด'], ['message', 'ตรวจข้อความชวน'], ['howto', 'นำไปใช้จริงอย่างไร'], ['limits', 'ข้อจำกัด']]
    : [['home', 'โอนเงิน'], ['message', 'ตรวจข้อความชวน'], ['howto', 'นำไปใช้จริงอย่างไร'], ['limits', 'ข้อจำกัด']]

  return (
    <ClockProvider enabled={Boolean(session)}>
      <div className="banner" role="note">ต้นแบบ ใช้ข้อมูลจำลอง · ไม่ใช่แอปธนาคารจริง ไม่มีเงินจริง</div>
      <header className="topbar">
        <div className="brand">
          <img src="/favicon.svg" alt="" width={28} height={28} />
          <div>
            <strong>GuardPay</strong>
            <span className="muted small">หยุดคิดก่อนโอน · ชั้นเช็กความเสี่ยงในแอปธนาคารจำลอง</span>
          </div>
        </div>
        <div className="topbar-right">
          <ThemeToggle />
          {profile && (
            <button className="btn ghost" onClick={() => supabase.auth.signOut()}>ออกจากระบบ</button>
          )}
        </div>
      </header>

      {!configured ? (
        <main className="container"><div className="card">
          <h2>ยังไม่ได้ตั้งค่า Supabase</h2>
          <p>คัดลอก <code>.env.example</code> เป็น <code>.env</code> แล้วใส่ <code>VITE_SUPABASE_URL</code> และ <code>VITE_SUPABASE_ANON_KEY</code> (ดู README)</p>
        </div></main>
      ) : !ready ? null : !session || !profile ? (
        <main className="container">
          <Login />
          {session && !profile && <p className="muted center">กำลังโหลดโปรไฟล์…</p>}
        </main>
      ) : (
        <>
          <nav className="tabs" aria-label="เมนู">
            {tabs.map(([k, label]) => (
              <button key={k} className={tab === k ? 'tab active' : 'tab'} onClick={() => setTab(k)}>{label}</button>
            ))}
            <span className="who muted small">{profile.age_band ? `ผู้ใช้ทดลอง · ช่วงอายุ ${ageLabel(profile.age_band)}` : profile.display_name}</span>
          </nav>
          <main className="container">
            {tab === 'home' && profile.role === 'user' && <Home profile={profile} />}
            {tab === 'review' && profile.role === 'reviewer' && <Reviewer />}
            {tab === 'dashboard' && profile.role === 'reviewer' && <Dashboard />}
            {tab === 'message' && <MessageCheck />}
            {tab === 'howto' && <HowItWorks />}
            {tab === 'limits' && <Limits />}
          </main>
          <DemoBar />
        </>
      )}
    </ClockProvider>
  )
}
