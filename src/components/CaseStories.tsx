import { LEVEL_TEXT } from '../lib/format'
import { scoreStory, STORIES } from '../lib/stories'
import { REASON_TEXT, RULES, type Level } from '../risk/score'

const OUTCOME: Record<Level, string> = {
  low: 'โอนสำเร็จทันที',
  medium: `พักเงินไว้ ${RULES.holdMinutes} นาที แล้วให้ยืนยันอีกครั้งภายใน ${RULES.reconfirmMinutes} นาที หรือยกเลิกได้`,
  high: `พักเงินไว้ให้เจ้าหน้าที่ตรวจภายใน ${RULES.reviewMinutes / 60} ชั่วโมง ผู้ใช้ยกเลิกได้`,
  blocked: 'ไม่ส่งเงิน',
}

export function CaseStories() {
  return (
    <section className="card prose">
      <h2>สามเหตุการณ์ตัวอย่าง</h2>
      <p className="muted small">เรื่องสมมติ ผลด้านล่างคำนวณจากกติกาชุดเดียวกับที่ตัดสินในเดโม</p>
      <ul className="stories">
        {STORIES.map((story) => {
          const r = scoreStory(story)
          return (
            <li key={story.id} className="story">
              <h3>{story.title}</h3>
              <p>{story.scene}</p>
              <p><span className={`badge lv-${r.level}`}>{LEVEL_TEXT[r.level]}</span></p>
              {r.reasons.length > 0 && (
                <ul className="small">
                  {r.reasons.map((code) => <li key={code}>{REASON_TEXT[code]}</li>)}
                </ul>
              )}
              <p><strong>เกิดอะไรขึ้น:</strong> {OUTCOME[r.level]}</p>
              <p className="muted small">{story.lesson}</p>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
