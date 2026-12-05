// Copies ONLY the items a team member approved in scripts/typhoon/out/pending.json into
// src/scam/typhoon-reviewed.json (the file the website shows). Refuses items that call anything "safe".
import { readFileSync, writeFileSync } from 'node:fs'
import { SAMPLE_MESSAGES } from '../../src/scam/samples'

const pending = JSON.parse(readFileSync('scripts/typhoon/out/pending.json', 'utf8'))
const ids = new Set(SAMPLE_MESSAGES.map((s) => s.id))
const approved = []
for (const it of pending.items) {
  const ok = it.review?.approved === true && String(it.review?.reviewer ?? '').trim() !== ''
  if (!ok) continue
  const r = it.result as { verdict?: string; points?: unknown }
  const problems = [
    !ids.has(it.id) && 'unknown sample id',
    it.error && 'has an error',
    !(r && (r.verdict === 'risk_signals' || r.verdict === 'no_signals') && Array.isArray(r.points)) && 'result is not {verdict, points[]}',
    /ปลอดภัย/.test(JSON.stringify(r).replace(/ไม่ได้แปลว่าปลอดภัย/g, '')) && 'uses the word ปลอดภัย',
  ].filter(Boolean)
  if (problems.length) { console.log(`skip ${it.id}: ${problems.join(', ')}`); continue }
  approved.push({ id: it.id, result: { verdict: r.verdict, points: r.points }, review: it.review })
}
writeFileSync('src/scam/typhoon-reviewed.json', JSON.stringify({
  note: 'Typhoon results for the fictional sample messages, approved by a team member.',
  model: pending.model, generated_at: pending.generated_at, items: approved,
}, null, 2) + '\n')
console.log(`Wrote ${approved.length} approved item(s) to src/scam/typhoon-reviewed.json`)
