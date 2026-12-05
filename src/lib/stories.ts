// Three made-up cases for the "how it would be used" page. The level of each case is not written here:
// the page scores it with the same rules as the demo, so a story cannot drift away from the real behaviour.
import { scoreTransfer, type RecipientProfile, type ScoreResult } from '../risk/score'

export interface Story {
  id: string
  title: string
  scene: string
  amountSatang: number
  profile: RecipientProfile
  lesson: string
}

export const STORIES: Story[] = [
  {
    id: 'invited',
    title: 'ถูกชวนให้โอนไป “รับเครดิตฟรี”',
    scene: 'นักเรียนอายุ 16 ได้ข้อความชวน แล้วกำลังจะโอน 500 บาทเข้าบัญชีที่ไม่รู้จัก',
    amountSatang: 50000,
    profile: { account_age_days: 5, youth_senders_24h: 12, unique_senders_24h: 18,
               round_night_ratio: 0.3, median_minutes_to_move_out: 3, on_official_list: false },
    lesson: 'เงินยังไม่ออกจากระบบ เด็กยกเลิกเองได้ และมีผู้ใหญ่ที่เป็นเจ้าหน้าที่ตรวจก่อนเงินไปถึงปลายทาง',
  },
  {
    id: 'friend',
    title: 'คืนค่าข้าวให้เพื่อน',
    scene: 'นักเรียนอายุ 16 โอน 120 บาทให้เพื่อนที่ใช้บัญชีมานานแล้ว',
    amountSatang: 12000,
    profile: { account_age_days: 700, youth_senders_24h: 1, unique_senders_24h: 2,
               round_night_ratio: 0.1, median_minutes_to_move_out: 2880, on_official_list: false },
    lesson: 'การใช้เงินตามปกติไม่ควรถูกรบกวน',
  },
  {
    id: 'new-shop',
    title: 'ร้านใหม่ที่เด็กซื้อกันเยอะ (ยังเตือนผิด)',
    scene: 'นักเรียนอายุ 17 ซื้อเสื้อรุ่น 350 บาทจากร้านที่เพิ่งเปิดบัญชี และเพื่อนในโรงเรียนกำลังซื้อกันเยอะ',
    amountSatang: 35000,
    profile: { account_age_days: 6, youth_senders_24h: 8, unique_senders_24h: 14,
               round_night_ratio: 0.1, median_minutes_to_move_out: 600, on_official_list: false },
    lesson: 'ระบบเตือนผิดได้ ผลคือรายการช้าลง ไม่ได้ถูกปฏิเสธ ผู้ใช้ยืนยันโอนต่อได้หลังครบเวลา',
  },
]

export function scoreStory(story: Story): ScoreResult {
  return scoreTransfer({
    ageBand: '15-17', amountSatang: story.amountSatang, recentTotalSatang: 0, sameOwner: false, profile: story.profile,
  })
}
