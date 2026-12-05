import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { errorText, scoreTransfer, supabase, type Account, type Profile, type Recipient, type Tx } from '../lib/supabase'
import { baht, countdown, demoTime, LEVEL_TEXT, parseBaht, STATUS_TEXT } from '../lib/format'
import { useClock } from '../lib/clock'
import { ResultSheet } from '../components/ResultSheet'
import { Icon } from '../components/Icon'

const PENDING = new Set(['held', 'awaiting_confirm', 'awaiting_reconfirm', 'awaiting_review'])
const QUICK_AMOUNTS = [100, 500, 1000]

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
  const [toErr, setToErr] = useState('')
  const [amountErr, setAmountErr] = useState('')
  const amountRef = useRef<HTMLInputElement>(null)
  const destRef = useRef<HTMLFieldSetElement>(null)
  const [sheetId, setSheetId] = useState<string | null>(null)
  const [acting, setActing] = useState<string | null>(null)
  const [actErr, setActErr] = useState('')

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
    setErr(''); setToErr(''); setAmountErr('')
    const satang = parseBaht(amount)
    if (!main) return setErr('ยังโหลดข้อมูลบัญชีไม่เสร็จ ลองใหม่อีกครั้ง')
    if (!to) {
      destRef.current?.querySelector('input')?.focus()
      return setToErr('เลือกบัญชีปลายทาง')
    }
    const badAmount = satang === null ? 'ใส่จำนวนเงินเป็นบาท ทศนิยมไม่เกิน 2 ตำแหน่ง'
      : satang > main.available ? 'ยอดเงินคงเหลือไม่พอ' : ''
    if (satang === null || badAmount) {
      amountRef.current?.focus()
      return setAmountErr(badAmount)
    }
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

  async function call(fn: string, args: Record<string, unknown>): Promise<string | null> {
    const { error } = await supabase.rpc(fn, args)
    bump()
    return error ? errorText(error.message) : null
  }

  // Buttons in the lists; the result sheet shows its own errors.
  async function act(fn: string, tx: Tx) {
    if (acting) return
    setActing(tx.id); setActErr('')
    const error = await call(fn, { p_tx: tx.id })
    setActErr(error ?? '')
    // Show the outcome of a confirm: it can complete, or be blocked if the destination was listed meanwhile.
    if (!error && fn === 'confirm_transfer') setSheetId(tx.id)
    setActing(null)
  }

  const sheetTx = txs.find((t) => t.id === sheetId) ?? null
  const waiting = txs.filter((t) => PENDING.has(t.status))
  const history = txs.filter((t) => !PENDING.has(t.status))
  const protectedUser = profile.age_band === '15-17'

  function destination(a: { id: string; name: string; masked_no: string }) {
    return (
      <label key={a.id} className="dest-card">
        <input type="radio" name="destination" value={a.id} checked={to === a.id}
               onChange={() => { setTo(a.id); setToErr('') }} />
        <span className="dest-text">
          <span>{a.name}</span>
          <span className="muted small">{a.masked_no}</span>
        </span>
      </label>
    )
  }

  function row(t: Tx) {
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
            <strong className="small tx-left">
              {t.status === 'held' ? 'ครบช่วงทบทวนใน ' : 'เหลือเวลา '}{countdown(new Date(deadline).getTime() - now)}
            </strong>
          )}
        </div>
        {PENDING.has(t.status) && (
          <div className="tx-actions">
            {t.status === 'awaiting_reconfirm' && (
              <button className="btn small primary" disabled={acting !== null} onClick={() => act('confirm_transfer', t)}>ยืนยันโอน</button>
            )}
            <button className="btn small ghost" onClick={() => setSheetId(t.id)}>ดูรายละเอียด</button>
            <button className="btn small danger" disabled={acting !== null} onClick={() => act('cancel_transfer', t)}>ยกเลิก</button>
          </div>
        )}
      </li>
    )
  }

  return (
    <div className="stack">
      <section className="balance-card">
        <div className="muted small">{main?.name ?? 'บัญชี'} · {main?.masked_no}</div>
        <div className="balance">฿ {main ? baht(main.available) : '—'}</div>
        <div className="balance-sub">
          <span>ยอดที่ธนาคารกันไว้ (ยังไม่ส่ง): <strong>฿ {main ? baht(main.held) : '—'}</strong></span>
          {own.map((a) => <span key={a.id}>{a.name}: ฿ {baht(a.available)}</span>)}
        </div>
        <div className={protectedUser ? 'pill on' : 'pill off'}>
          <Icon name={protectedUser ? 'shieldOn' : 'shieldOff'} size={18} />
          <span>{protectedUser
            ? 'การป้องกัน GuardPay เปิดอยู่ (ช่วงอายุ 15-17 ปิดเองไม่ได้)'
            : 'กลุ่มควบคุม 18+: ไม่ผ่านการตรวจ GuardPay ยกเว้นปลายทางที่ติดรายชื่อทางการ'}</span>
        </div>
      </section>

      {actErr && <p className="error" role="alert">{actErr}</p>}
      {waiting.length > 0 && (
        <section className="card waiting">
          <h2>รอดำเนินการ <span className="muted small">({waiting.length}) · เงินยังไม่ถูกส่ง</span></h2>
          <ul className="txlist">{waiting.map(row)}</ul>
        </section>
      )}

      <section className="card">
        <h2>โอนเงิน</h2>
        <form onSubmit={send} className="form" noValidate>
          <fieldset className="dest" ref={destRef} aria-describedby={toErr ? 'to-error' : undefined}>
            <legend>ไปยัง (บัญชีจำลอง)</legend>
            <div className="dest-grid">{recipients.map(destination)}</div>
            {own.length > 0 && (
              <>
                <span className="muted small">บัญชีของฉัน</span>
                <div className="dest-grid">{own.map(destination)}</div>
              </>
            )}
            {toErr && <p id="to-error" className="error" role="alert">{toErr}</p>}
          </fieldset>
          <div className="amount">
            <label>
              จำนวนเงิน (บาท)
              <input ref={amountRef} inputMode="decimal" placeholder="เช่น 500" value={amount}
                     aria-invalid={Boolean(amountErr)} aria-describedby={amountErr ? 'amount-error' : undefined}
                     onChange={(e) => { setAmount(e.target.value); setAmountErr('') }} />
            </label>
            {amountErr && <p id="amount-error" className="error" role="alert">{amountErr}</p>}
            <div className="row" role="group" aria-label="จำนวนเงินด่วน">
              {QUICK_AMOUNTS.map((v) => (
                <button key={v} type="button" className="btn small chip" aria-pressed={amount === String(v)}
                        onClick={() => { setAmount(String(v)); setAmountErr('') }}>฿{v.toLocaleString('th-TH')}</button>
              ))}
            </div>
          </div>
          <button className="btn primary" disabled={busy}>{busy ? 'กำลังตรวจสอบ…' : 'ตรวจสอบและโอน'}</button>
        </form>
        {err && <p className="error" role="alert">{err}</p>}
      </section>

      <section className="card">
        <h2>ประวัติรายการ</h2>
        {history.length === 0
          ? <p className="muted">ยังไม่มีรายการ</p>
          : <ul className="txlist">{history.map(row)}</ul>}
      </section>

      {sheetTx && (
        <ResultSheet tx={sheetTx} recipientName={nameOf(sheetTx.recipient_account_id)} now={now}
                     onClose={() => setSheetId(null)}
                     onChoice={async (choice) => {
                       let error: string | null = null
                       if (sheetTx.warning_variant) error = await call('log_choice', { p_tx: sheetTx.id, p_choice: choice })
                       else if (choice === 'cancel') error = await call('cancel_transfer', { p_tx: sheetTx.id })
                       if (!error && choice !== 'cancel') setSheetId(null)
                       return error
                     }}
                     onConfirm={async () => {
                       // Confirming is the "continue" choice of the warning experiment (first choice only counts).
                       if (sheetTx.warning_variant) await call('log_choice', { p_tx: sheetTx.id, p_choice: 'continue' })
                       return call('confirm_transfer', { p_tx: sheetTx.id })
                     }} />
      )}
    </div>
  )
}
