// "ลองคิดแบบเครื่องมือคัดกรอง": 1,000 dots, one per destination account, for readers who know screening tests.
import { useEffect, useState } from 'react'
import { screen, type Confusion } from '../lib/screening'

interface Dataset { key: string; label: string; n: number; confusion: Confusion }

const PREVALENCES = [0.01, 0.05, 0.1, 0.25]
const COLS = 40
const pct = (x: number) => `${(x * 100).toFixed(1)}%`
const getJson = (url: string) => fetch(url).then((r) => (r.ok ? r.json() : Promise.reject(new Error(url))))

async function loadDatasets(): Promise<Dataset[]> {
  const [rules, ml] = await Promise.all([getJson('/eval-summary.json'), getJson('/ml-eval.json')])
  return [
    { key: 'base', label: 'ชุดแรก (ง่ายกว่า)', n: rules.n, confusion: rules.confusion },
    { key: 'test', label: 'ชุดทดสอบที่ยากขึ้น', n: ml.splits.test.n, confusion: ml.results.test.rules_after.confusion },
    { key: 'shifted', label: 'คนร้ายเปลี่ยนวิธี', n: ml.splits.shifted.n, confusion: ml.results.shifted.rules_after.confusion },
  ]
}

export function ScreeningPicture() {
  const [data, setData] = useState<Dataset[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [key, setKey] = useState('base')
  const [prevalence, setPrevalence] = useState(0.01)

  useEffect(() => { loadDatasets().then(setData).catch(() => setFailed(true)) }, [])

  if (failed) return <section className="card"><p className="muted">โหลดผลประเมินไม่สำเร็จ</p></section>
  if (!data) return <section className="card"><p className="muted">กำลังโหลดผลประเมิน…</p></section>

  const set = data.find((d) => d.key === key) ?? data[0]
  const s = screen(set.confusion, prevalence)
  const groups = [
    { cls: 'dot-caught', n: s.caught, label: 'บัญชีเสี่ยงที่เตือนได้' },
    { cls: 'dot-missed', n: s.missed, label: 'บัญชีเสี่ยงที่หลุดไป' },
    { cls: 'dot-false', n: s.falseAlarm, label: 'บัญชีสุจริตที่ถูกเตือนผิด' },
    { cls: 'dot-passed', n: s.passed, label: 'บัญชีสุจริตที่ผ่านตามปกติ' },
  ]
  const dots = groups.flatMap((g) => Array<string>(g.n).fill(g.cls))
  const summary = groups.map((g) => `${g.label} ${g.n}`).join(', ')

  return (
    <section className="card prose screening">
      <h2>ถ้ามีบัญชีปลายทาง 1,000 บัญชี จะเกิดอะไรขึ้น</h2>
      <p className="muted small">
        อ่านแบบเครื่องมือคัดกรอง ใช้กติกาชุดเดียวกับที่ตัดสินในเดโม กับผู้โอนทุกช่วงอายุ
        “เตือน” หมายถึงรายการถูกพักหรือส่งให้เจ้าหน้าที่ตรวจ ไม่ได้ตัดสินว่าบัญชีนั้นทำผิด
      </p>

      <fieldset className="choices">
        <legend>ข้อมูลจำลองที่ใช้วัด</legend>
        {data.map((d) => (
          <button key={d.key} type="button" className="btn small chip" aria-pressed={d.key === set.key} onClick={() => setKey(d.key)}>
            {d.label}
          </button>
        ))}
      </fieldset>
      <fieldset className="choices">
        <legend>สมมติว่ามีบัญชีเสี่ยงกี่ % (ยังไม่มีใครวัดค่าจริงให้เรา)</legend>
        {PREVALENCES.map((p) => (
          <button key={p} type="button" className="btn small chip" aria-pressed={p === prevalence} onClick={() => setPrevalence(p)}>
            {p * 100}%
          </button>
        ))}
      </fieldset>

      <svg className="dots" viewBox={`0 0 ${COLS * 10} ${Math.ceil(dots.length / COLS) * 10}`} role="img" aria-label={`จาก 1,000 บัญชี: ${summary}`}>
        {dots.map((cls, i) => (
          <circle key={i} className={cls} cx={(i % COLS) * 10 + 5} cy={Math.floor(i / COLS) * 10 + 5} r={3.6} />
        ))}
      </svg>

      <ul className="dot-legend">
        {groups.map((g) => (
          <li key={g.cls}>
            <svg width="14" height="14" viewBox="0 0 10 10" aria-hidden="true"><circle className={g.cls} cx="5" cy="5" r="3.6" /></svg>
            <span>{g.label}</span>
            <strong>{g.n}</strong>
          </li>
        ))}
      </ul>

      <div className="metrics">
        <div className="metric">
          <span className="muted small">ความไว (sensitivity)</span>
          <strong>{pct(s.sensitivity)}</strong>
          <span className="small">บัญชีเสี่ยง 100 บัญชี เตือนได้ราว {Math.round(s.sensitivity * 100)}</span>
        </div>
        <div className="metric">
          <span className="muted small">ความจำเพาะ (specificity)</span>
          <strong>{pct(s.specificity)}</strong>
          <span className="small">บัญชีสุจริต 100 บัญชี ผ่านตามปกติราว {Math.round(s.specificity * 100)}</span>
        </div>
        <div className="metric">
          <span className="muted small">ค่าทำนายผลบวก (PPV)</span>
          <strong>{pct(s.ppv)}</strong>
          <span className="small">เตือน 100 ครั้ง เป็นบัญชีเสี่ยงจริงราว {Math.round(s.ppv * 100)}</span>
        </div>
      </div>

      <h3>ผลของทั้งสามชุด</h3>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>ชุดข้อมูลจำลอง</th><th className="num">บัญชี</th><th className="num">ความไว</th><th className="num">ความจำเพาะ</th></tr></thead>
          <tbody>
            {data.map((d) => {
              const r = screen(d.confusion, prevalence)
              return (
                <tr key={d.key}>
                  <td>{d.label}</td>
                  <td className="num">{d.n.toLocaleString('th-TH')}</td>
                  <td className="num">{pct(r.sensitivity)}</td>
                  <td className="num">{pct(r.specificity)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="notice small">
        <strong>ข้อจำกัด:</strong> ข้อมูลทั้งสามชุดทีมสร้างเอง จึงไม่ใช่ความแม่นยำในโลกจริง และไม่ได้แสดงว่าลดการเล่นพนันได้
        เมื่อสมมติให้คนร้ายเปลี่ยนวิธี กติกาจับได้น้อยลงมาก จึงต้องทดสอบและปรับกับข้อมูลจริงก่อนใช้
      </p>
    </section>
  )
}
