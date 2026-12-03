import { useCallback, useEffect, useMemo, useState } from 'react'
import { errorText, scoreTransfer, supabase, type Account, type Profile, type Recipient, type Tx } from '../lib/supabase'
import { baht, countdown, demoTime, LEVEL_TEXT, parseBaht, STATUS_TEXT } from '../lib/format'
import { useClock } from '../lib/clock'
import { ResultSheet } from '../components/ResultSheet'

const PENDING = new Set(['held', 'awaiting_confirm', 'awaiting_reconfirm', 'awaiting_review'])

export function Home({ profile }: { profile: Profile }) {
  const { now, version, bump } = useClock()
  const [accounts, setAccounts] = useState<Account[]>([])
  const [recipients, setRecipients] = useState<Recipient[]>([])
  const [txs, setTxs] = useState<Tx[]>([])
  const [to, setTo] = useState('')
  const [amount, setAmount] = useState('')
  const [key, setKey] = useState(() => crypto.randomUUID())
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [sheetId, setSheetId] = useState<string | null>(null)

  const load = useCallback(async () => {
    await supabase.rpc('process_due_transactions')
    const [a, r, t] = await Promise.all([
      supabase.from('accounts').select('id,name,masked_no,available,held').order('name'),
      supabase.rpc('list_recipients'),
      supabase.from('transactions').select('*').order('created_at', { ascending: false }).limit(30),
    ])
    setAccounts((a.data ?? []) as Account[])
    setRecipients((r.data ?? []) as Recipient[])
    setTxs((t.data ?? []) as Tx[])
  }, [])
  useEffect(() => { void load() }, [load, version])

  const main = accounts.find((a) => a.name === 'บัญชีหลัก') ?? accounts[0]
  const own = accounts.filter((a) => a.id !== main?.id)
  const nameOf = useMemo(() => {
    const m = new Map<string, string>()
    for (const r of recipients) m.set(r.id, r.name)
    for (const a of accounts) m.set(a.id, `${a.name} (ของฉัน)`)
    return (id: string) => m.get(id) ?? 'บัญชีปลายทาง'
  }, [recipients, accounts])

  // A new idempotency key only when the form changes, so a double click or retry never debits twice.
  useEffect(() => { setKey(crypto.randomUUID()) }, [to, amount])

  async function send(e: React.FormEvent) {
    e.preventDefault()
    setErr('')
    const satang = parseBaht(amount)
    if (!main || !to) return setErr('เลือกบัญชีปลายทาง')
    if (satang === null) return setErr('ใส่จำนวนเงินเป็นบาท ทศนิยมไม่เกิน 2 ตำแหน่ง')
    if (satang > main.available) return setErr('ยอดเงินคงเหลือไม่พอ')
    setBusy(true)
    try {
      const res = await scoreTransfer({
        sender_account_id: main.id, recipient_account_id: to, amount: satang,
        age_band: profile.age_band!, idempotency_key: key,
      })
      setSheetId(res.transaction.id)
      setAmount('')
      await load()
    } catch (e) {
      setErr(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  async function act(fn: string, args: Record<string, unknown>) {
    setErr('')
    const { error } = await supabase.rpc(fn, args)
    if (error) setErr(errorText(error.message))
    bump()
  }

  const sheetTx = txs.find((t) => t.id === sheetId) ?? null

  return (
    <div className="stack">
      <section className="balance-card">
        <div className="muted small">{main?.name ?? 'บัญชี'} · {main?.masked_no}</div>
        <div className="balance">฿ {main ? baht(main.available) : '—'}</div>
        <div className="balance-sub">
          <span>ยอดที่ธนาคารกันไว้ (ยังไม่ส่ง): <strong>฿ {main ? baht(main.held) : '—'}</strong></span>
          {own.map((a) => <span key={a.id}>{a.name}: ฿ {baht(a.available)}</span>)}
        </div>
        {profile.age_band === '15-17'
          ? <div className="pill on">การป้องกัน GuardPay เปิดอยู่ (ช่วงอายุ 15-17 ปิดเองไม่ได้)</div>
          : <div className="pill off">กลุ่มควบคุม 18+: ไม่ผ่านการตรวจ GuardPay ยกเว้นปลายทางที่ติดรายชื่อทางการ</div>}
      </section>

      <section className="card">
        <h2>โอนเงิน</h2>
        <form onSubmit={send} className="form">
          <label>
            ไปยัง
            <select value={to} onChange={(e) => setTo(e.target.value)} required>
              <option value="">— เลือกบัญชีปลายทาง (จำลอง) —</option>
              <optgroup label="บัญชีปลายทาง">
                {recipients.map((r) => <option key={r.id} value={r.id}>{r.name} · {r.masked_no}</option>)}
              </optgroup>
              {own.length > 0 && (
                <optgroup label="บัญชีของฉัน">
                  {own.map((a) => <option key={a.id} value={a.id}>{a.name} · {a.masked_no}</option>)}
                </optgroup>
              )}
            </select>
          </label>
          <label>
            จำนวนเงิน (บาท)
            <input inputMode="decimal" placeholder="เช่น 500" value={amount} onChange={(e) => setAmount(e.target.value)} required />
          </label>
          <button className="btn primary" disabled={busy}>{busy ? 'กำลังตรวจสอบ…' : 'ตรวจสอบและโอน'}</button>
        </form>
        {err && <p className="error" role="alert">{err}</p>}
      </section>

      <section className="card">
        <h2>รายการของฉัน</h2>
        {txs.length === 0 ? <p className="muted">ยังไม่มีรายการ</p> : (
          <ul className="txlist">
            {txs.map((t) => {
              const deadline = t.status === 'held' ? t.hold_until : t.decision_deadline
              return (
                <li key={t.id} className="tx">
                  <div className="tx-main">
                    <button className="linklike" onClick={() => setSheetId(t.id)}>{nameOf(t.recipient_account_id)}</button>
                    <span className="muted small">{demoTime(t.demo_created_at)}</span>
                  </div>
                  <div className="tx-amount">฿ {baht(t.amount)}</div>
                  <div className="tx-status">
                    <span className={`badge lv-${t.level}`}>{LEVEL_TEXT[t.level]}</span>
                    <span className={`badge st-${t.status}`}>{STATUS_TEXT[t.status]}</span>
                    {PENDING.has(t.status) && deadline && (
                      <span className="small muted">
                        {t.status === 'held' ? 'ครบช่วงทบทวนใน ' : 'เหลือเวลา '}{countdown(new Date(deadline).getTime() - now)}
                      </span>
                    )}
                  </div>
                  <div className="tx-actions">
                    {t.status === 'awaiting_reconfirm' && (
                      <button className="btn small primary" onClick={() => act('confirm_transfer', { p_tx: t.id })}>ยืนยันโอน</button>
                    )}
                    {PENDING.has(t.status) && (
                      <button className="btn small ghost" onClick={() => act('cancel_transfer', { p_tx: t.id })}>ยกเลิก</button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {sheetTx && (
        <ResultSheet tx={sheetTx} recipientName={nameOf(sheetTx.recipient_account_id)} now={now}
                     onClose={() => setSheetId(null)}
                     onChoice={async (choice) => {
                       if (sheetTx.warning_variant) await act('log_choice', { p_tx: sheetTx.id, p_choice: choice })
                       else if (choice === 'cancel') await act('cancel_transfer', { p_tx: sheetTx.id })
                       if (choice !== 'cancel') setSheetId(null)
                     }}
                     onConfirm={() => act('confirm_transfer', { p_tx: sheetTx.id })} />
      )}
    </div>
  )
}
