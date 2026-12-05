// Fictional example messages for the message checker page and the Typhoon precompute script.
// Written by the team. They contain no real names, numbers, accounts, links or personal data.
export interface SampleMessage { id: string; text: string; expected: 'risk_signals' | 'no_signals'; kind: string }

export const SAMPLE_MESSAGES: SampleMessage[] = [
  { id: 'lure-credit', kind: 'ชวนรับเครดิตฟรี', expected: 'risk_signals',
    text: 'สมาชิกใหม่รับเครดิตฟรี 100 บาท ฝากแรกรับเพิ่ม 50% สล็อต เว็บตรง ไม่ผ่านเอเย่นต์ ทักไลน์เลย' },
  { id: 'lure-job', kind: 'ชวนทำงานง่าย', expected: 'risk_signals',
    text: 'งานง่ายรายได้ดี วันละ 1,500 บาท ทำที่บ้านได้ ไม่ต้องลงทุน รับจำนวนจำกัด' },
  { id: 'lure-account', kind: 'ขอใช้บัญชี', expected: 'risk_signals',
    text: 'น้องมีบัญชีธนาคารไหม พี่ขอใช้บัญชีรับโอนแทนแป๊บเดียว ได้ค่าตอบแทน 500 อย่าบอกผู้ปกครองนะ' },
  { id: 'lure-otp', kind: 'ขอรหัส', expected: 'risk_signals',
    text: 'ระบบจะโอนรางวัลให้ ช่วยส่งรหัส OTP ที่ได้รับทาง SMS มาให้แอดมินด้วยนะคะ' },
  { id: 'lure-return', kind: 'การันตีผลตอบแทน', expected: 'risk_signals',
    text: 'ลงแค่ 300 การันตีกำไร 30% ถอนได้จริง วันนี้เท่านั้น' },
  { id: 'honest-shirt', kind: 'เพื่อนเก็บเงิน', expected: 'no_signals',
    text: 'พรุ่งนี้ทุกคนโอนค่าเสื้อรุ่นคนละ 250 บาทเข้าบัญชีเหรัญญิกห้องนะ ส่งสลิปในกลุ่มด้วย' },
  { id: 'honest-shop', kind: 'ร้านเปิดใหม่', expected: 'no_signals',
    text: 'ร้านเคสมือถือเปิดใหม่ หน้าโรงเรียน ลด 10% สัปดาห์แรก แวะมาดูได้' },
  { id: 'honest-parent', kind: 'ผู้ปกครอง', expected: 'no_signals',
    text: 'แม่โอนค่าขนมสัปดาห์นี้ให้แล้วนะ อย่าใช้หมดในวันเดียวล่ะ' },
  { id: 'honest-homework', kind: 'คุยเรื่องการบ้าน', expected: 'no_signals',
    text: 'การบ้านคณิตวันนี้งานง่ายนะ ทำเสร็จแล้วไปเตะบอลกัน' },
]
