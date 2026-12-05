import { useCallback, useEffect, useState } from 'react'
import { errorText, supabase, type Level, type Status } from '../lib/supabase'
import { ageLabel, baht, demoTime, LEVEL_TEXT, REASON_SHORT, STATUS_TEXT } from '../lib/format'
import { LevelChart } from '../components/LevelChart'
import type { ReasonCode } from '../risk/score'
import { useClock } from '../lib/clock'
import type { AiRow } from '../components/AiShadow'

type MethodKey = 'rules_before' | 'rules_after' | 'ai'
interface M { precision: number; recall: number; false_positive_rate: number; flagged_rate_by_kind: Record<string, { rate: number }> }
interface MlEval { model_version: string; threshold: number; splits: Record<string, { seed: number; n: number }>
                   results: Record<'test' | 'shifted', Record<MethodKey, M>> }
const METHOD_TEXT: Record<MethodKey, string> = { rules_before: 'กติกาเดิม', rules_after: 'กติกาหลังแก้ (ใช้ตัดสินจริง)', ai: 'AI ต้นแบบ (shadow)' }
const HONEST_KINDS: [string, string][] = [['legit_new_shop', 'ร้านเปิดใหม่'], ['legit_club', 'ชมรมเก็บเงิน'],
  ['legit_busy_fast_out', 'ร้านขายดีย้ายเงินออกเร็ว'], ['legit_night_friend', 'เพื่อนโอนกลางคืน']]

interface Row {
  id: string; recipient_masked: string; amount: number; age_band: string; score: number; reason_codes: string[]
  level: Level; status: Status; score_latency_ms: number | null; warning_variant: string | null; demo_created_at: string
}
interface Exp { variant: string; shown: number; cancel: number; delay: number; continue: number }
interface Stats { latency: { n: number; p50: number | null; p95: number | null }; levels: Record<string, number>; experiment: Exp[] }
interface Eval { n: number; precision: number; recall: number; false_positive_rate: number; at?: string; generated_at?: string }

const pct = (x: number) => `${(x * 100).toFixed(1)}%`

export function Dashboard() {
  const { version } = useClock()
  const [rows, setRows] = useState<Row[]>([])
  const [stats, setStats] = useState<Stats | null>(null)
  const [ev, setEv] = useState<Eval | null>(null)
  const [err, setErr] = useState('')
  const [ml, setMl] = useState<MlEval | null>(null)
  const [ai, setAi] = useState<Map<string, AiRow>>(new Map())

  const load = useCallback(async () => {
    const [t, s, e, a] = await Promise.all([
      supabase.rpc('dashboard_transactions'),
      supabase.rpc('dashboard_stats'),
      supabase.from('eval_runs').select('*').order('at', { ascending: false }).limit(1),
      supabase.rpc('reviewer_ai_scores'),
    ])
    setAi(new Map(((a.data ?? []) as AiRow[]).map((r) => [r.tx_id, r])))
    fetch('/ml-eval.json').then((r) => (r.ok ? r.json() : null)).then(setMl).catch(() => setMl(null))
    if (t.error) setErr(errorText(t.error.message))
    setRows((t.data ?? []) as Row[])
    setStats(s.data as Stats)
    if (e.data && e.data.length) setEv(e.data[0] as Eval)
    else {
      // Fallback: the summary written by `npm run eval` and shipped with the build.
      const r = await fetch('/eval-summary.json').catch(() => null)
      if (r?.ok) setEv(await r.json())
    }
  }, [])
  useEffect(() => { void load() }, [load, version])

  return (
    <div className="stack">
      <p className="notice">
        ผลทั้งหมดในหน้านี้วัดกติกากับ<strong>ข้อมูลที่ทีมสร้างขึ้นเอง</strong> ไม่ได้แสดงความแม่นยำในโลกจริง และไม่ได้แสดงว่าการพนันลดลง
      </p>

      <section className="metrics">
        <Metric label="Precision" value={ev ? pct(Number(ev.precision)) : '—'} hint="ในรายการที่ระบบพัก มีกี่ % ที่เสี่ยงจริง (ข้อมูลสังเคราะห์)" />
        <Metric label="Recall" value={ev ? pct(Number(ev.recall)) : '—'} hint="บัญชีเสี่ยงที่ระบบจับได้ (ข้อมูลสังเคราะห์)" />
        <Metric label="False positive rate" value={ev ? pct(Number(ev.false_positive_rate)) : '—'} hint="บัญชีสุจริตที่ถูกพักผิด" />
        <Metric label="Latency p50 / p95" value={stats?.latency?.n ? `${Math.round(stats.latency.p50 ?? 0)} / ${Math.round(stats.latency.p95 ?? 0)} ms` : '—'}
                hint={`จาก ${stats?.latency?.n ?? 0} คำขอ score-transfer`} />
      </section>
      {ev && <p className="muted small">ชุดประเมิน: บัญชีปลายทางสังเคราะห์ {Number(ev.n).toLocaleString('th-TH')} บัญชี (scripts/eval.ts)</p>}

      {ml && (
        <section className="card">
          <h2>เทียบกติกากับ AI <span className="badge">ข้อมูลสังเคราะห์</span></h2>
          <p className="muted small">
            ชุดทดสอบที่ทีมสร้างเอง (scripts/ml/evaluate.ts) ทีมเดียวกันเขียนทั้งข้อมูล กติกา และโมเดล AI จึงได้เปรียบโดยการออกแบบ
            ไม่ได้แสดงความแม่นยำในโลกจริง AI ทำงานแบบ shadow mode ไม่มีผลต่อการตัดสิน · โมเดล {ml.model_version} เกณฑ์ {ml.threshold} (เลือกจากชุด validation)
          </p>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>ชุดข้อมูล</th><th>วิธี</th><th>Precision</th><th>Recall</th><th>FPR</th></tr></thead>
              <tbody>
                {(['test', 'shifted'] as const).flatMap((split) => (Object.keys(METHOD_TEXT) as MethodKey[]).map((k) => {
                  const m = ml.results[split][k]
                  return (
                    <tr key={split + k}>
                      <td>{split === 'test' ? `ทดสอบ (n=${ml.splits.test.n.toLocaleString('th-TH')})` : `กระจายเปลี่ยน (n=${ml.splits.shifted.n.toLocaleString('th-TH')})`}</td>
                      <td>{METHOD_TEXT[k]}</td>
                      <td className="num">{pct(m.precision)}</td><td className="num">{pct(m.recall)}</td><td className="num">{pct(m.false_positive_rate)}</td>
                    </tr>
                  )
                }))}
              </tbody>
            </table>
          </div>
          <h3 className="small">บัญชีสุจริตที่ถูกพักผิด แยกชนิด (ชุดทดสอบ)</h3>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>ชนิด</th>{(Object.keys(METHOD_TEXT) as MethodKey[]).map((k) => <th key={k}>{METHOD_TEXT[k]}</th>)}</tr></thead>
              <tbody>
                {HONEST_KINDS.map(([kind, label]) => (
                  <tr key={kind}><td>{label}</td>
                    {(Object.keys(METHOD_TEXT) as MethodKey[]).map((k) => <td key={k} className="num">{pct(ml.results.test[k].flagged_rate_by_kind[kind]?.rate ?? 0)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="card">
        <h2>สัดส่วนระดับความเสี่ยง</h2>
        <p className="muted small">จากรายการในเดโมทั้งหมด นับใหม่เมื่อกดรีเซ็ต</p>
        <LevelChart counts={stats?.levels ?? {}} />
      </section>

      <section className="card">
        <h2>การทดลองข้อความเตือน <span className="badge">จำลอง</span></h2>
        <p className="muted small">แต่ละรายการระดับกลาง/สูงได้ข้อความแบบ GuardPay (เหตุผล + อธิบายการพัก) หรือแบบทั่วไป (ประโยคเดียว) ตาม hash ของรหัสรายการ นับเฉพาะการเลือกครั้งแรก</p>
        <div className="table-wrap">
        <table className="table">
          <thead><tr><th>แบบข้อความ</th><th>แสดง</th><th>ยกเลิก</th><th>ไว้ทีหลัง</th><th>ดำเนินต่อ</th><th>ยกเลิก + ไว้ทีหลัง</th></tr></thead>
          <tbody>
            {(stats?.experiment ?? []).map((x) => {
              const n = Number(x.shown)
              return (
                <tr key={x.variant}>
                  <td>{x.variant === 'guardpay' ? 'GuardPay (มีเหตุผล)' : 'ทั่วไป'}</td>
                  <td>{n}</td><td>{x.cancel}</td><td>{x.delay}</td><td>{x.continue}</td>
                  <td>{n ? pct((Number(x.cancel) + Number(x.delay)) / n) : '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        </div>
      </section>

      <section className="card">
        <h2>รายการที่ให้คะแนนแล้ว</h2>
        <p className="muted small">คะแนน = กลุ่มสัญญาณที่พบ / 4 × 100 (เยาวชนหลายบัญชีโอนเข้า กับ ผู้โอนจำนวนมาก นับเป็นกลุ่มเดียว) · AI = shadow mode ไม่มีผลต่อระดับ</p>
        {err && <p className="error">{err}</p>}
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>เวลา (จำลอง)</th><th>ปลายทาง</th><th>ยอด</th><th>อายุ</th><th>คะแนน</th><th>สัญญาณ</th><th>ระดับ</th><th>สถานะ</th><th>AI (ทดลอง)</th><th>ms</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{demoTime(r.demo_created_at)}</td>
                  <td><code>{r.recipient_masked}</code></td>
                  <td className="num">{baht(r.amount)}</td>
                  <td>{ageLabel(r.age_band)}</td>
                  <td className="num">{r.score}</td>
                  <td className="small">{r.reason_codes.map((c) => REASON_SHORT[c as ReasonCode] ?? c).join(', ') || '—'}</td>
                  <td><span className={`badge lv-${r.level}`}>{LEVEL_TEXT[r.level]}</span></td>
                  <td>{STATUS_TEXT[r.status]}</td>
                  <td className="num">{ai.get(r.id) ? `${(Number(ai.get(r.id)!.probability) * 100).toFixed(0)}%` : '—'}</td>
                  <td className="num">{r.score_latency_ms ?? '—'}</td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={10} className="muted">ยังไม่มีรายการ</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}

function Metric({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="metric">
      <span className="muted small">{label}</span>
      <strong>{value}</strong>
      <span className="muted small">{hint}</span>
    </div>
  )
}
