# GuardPay: งาน deploy คืนนี้ (สำหรับ Claude บนคอม DESKTOP-RV4R369)

วางไฟล์นี้ในแชท Claude ที่เปิดโฟลเดอร์ `D:\MINDGUARD` แล้วสั่งว่า "ทำตามไฟล์นี้"

## บริบท

- Repo: https://github.com/StoopidDev/MindGuard-Hackathon-GuardPay
- งานใหม่อยู่บน branch `claude/kind-curie-gc2p0l` (5 commit ต่อจาก `51c3bce` ที่อยู่บน `main`) ยังไม่ได้ merge
- Supabase project ref: `docebwyxcuemhmanojrv` (มีอยู่แล้ว **ห้ามสร้างโปรเจกต์ใหม่**)
- เว็บจริง: https://guardpay-virid.vercel.app/ (Vercel deploy เองเมื่อ push ขึ้น `main`)
- พิตช์ 6 ธ.ค. 2569 ต้องเสร็จคืนนี้

งานที่อยู่บน branch (เขียนและเทสต์บน cloud แล้ว: `npm test` 70 ข้อผ่าน, typecheck และ build ผ่าน):
1. ขั้น 1: นับ `youth_fan_in` + `many_senders` เป็นสัญญาณกลุ่มเดียว (แก้ใน `supabase/functions/_shared/score.ts`)
2. ขั้น 2: `confirm_transfer` ตรวจรายชื่อทางการซ้ำก่อนส่งเงิน (migration `20261205000001_confirm_rechecks_official_list.sql`)
3. ขั้น 3-4: ข้อมูลสังเคราะห์ + logistic regression (`scripts/ml/`, `supabase/functions/_shared/model.ts`, `model.json`, `docs/DATA.md`, `docs/MODEL_CARD.md`)
4. ขั้น 5: AI shadow mode, ตาราง `ai_scores` (migration `20261205000002_ai_scores_shadow.sql`), `score-transfer` บันทึกคะแนนหลังตัดสิน, หน้า reviewer และแดชบอร์ดแสดงผล
5. ขั้น 6: หน้า "นำไปใช้จริงอย่างไร" และอัปเดตหน้าข้อจำกัด
6. ขั้น 8: หน้า "ตรวจข้อความชวน" (กติกาในเบราว์เซอร์อย่างเดียว ยังไม่มีผล Typhoon ที่อนุมัติ)

## กติกา (ห้ามละเมิด)

- ตอบเป็นภาษาไทย
- commit และ PR **ห้ามใส่ Claude เป็น co-author** ไม่มี `Co-Authored-By`, `Claude-Session` หรือ "Generated with Claude Code"
- ห้ามแสดงหรือ commit ค่าใน `.env`
- **ถามเจ้าของงานก่อน** ทุกครั้งที่จะเปลี่ยนฐานข้อมูลจริง, deploy function หรือ push ขึ้น `main`
- ห้ามแก้ migration เดิม ถ้าต้องแก้ schema ให้สร้างไฟล์ใหม่
- ห้ามแต่งตัวเลข ทุกตัวเลขต้องมาจากสคริปต์ที่รันจริง

## ขั้นตอน

### 1. ดึงโค้ดและทดสอบ
```powershell
cd D:\MINDGUARD
git status
git fetch origin
git checkout claude/kind-curie-gc2p0l
npm install
npm test
npm run typecheck
```
- ก่อน checkout ถ้า `git status` มีไฟล์ที่แก้ค้างอยู่ (นอกจากโฟลเดอร์ `handoff/`) ให้หยุดแล้วถามเจ้าของงาน
- เทสต์ต้องผ่าน 70 ข้อ ถ้าไม่ผ่านให้หยุดและรายงาน

### 2. ตรวจ migration ก่อน push
```powershell
npx supabase@latest migration list
```
ฝั่ง remote ควรขาดแค่ `20261205000001` และ `20261205000002`
- **ถ้าขาด `20261203000001`-`20261203000005` ด้วย: หยุด อย่ารัน `db push`** แปลว่า migration เดิมถูก apply ผ่าน SQL editor โดยไม่มีประวัติ ถ้ารันต่อจะสร้างตารางซ้ำแล้วล้ม ให้ถามเจ้าของงานก่อนว่าจะใช้ `npx supabase@latest migration repair --status applied <version>` กับ 5 ไฟล์เดิม หรือจะ apply 2 ไฟล์ใหม่ผ่าน SQL editor
- ถ้าบอกว่ายังไม่ได้ link ให้รัน `npx supabase@latest link --project-ref docebwyxcuemhmanojrv` (อาจต้อง `npx supabase@latest login` ก่อน)

### 3. อัปเดต Supabase (ถามเจ้าของงานก่อน)
```powershell
npx supabase@latest db push
npx supabase@latest functions deploy score-transfer
```
- ถ้า deploy function ล้มเพราะ import JSON ให้ดูบรรทัด `import modelJson from '../_shared/model.json' with { type: 'json' }` ใน `supabase/functions/score-transfer/index.ts` ทางแก้คือแปลง `model.json` เป็นไฟล์ `.ts` ที่ export ค่าคงที่ และคงให้ `tests/ml.test.ts` ผ่าน
- เช็กว่า secret `ALLOWED_ORIGINS` ยังอยู่: `npx supabase@latest secrets list`

### 4. ตัวเลข eval ใหม่ + smoke
```powershell
npx tsx --env-file=.env scripts/eval.ts
npm run smoke
```
- eval จะเพิ่มแถวใน `eval_runs` ให้แดชบอร์ดแสดงตัวเลขใหม่ (n=2000: precision 0.824, recall 0.848, FPR 0.062) ถ้าได้ตัวเลขไม่ตรงนี้ให้รายงาน
- smoke จะรีเซ็ตข้อมูลเดโม ต้องจบด้วย `all checks passed`
- เช็กเพิ่มว่ามีแถวใน `ai_scores` หลัง smoke ด้วย SQL editor: `select count(*) from ai_scores;` (smoke รีเซ็ตตอนจบ ค่าอาจเป็น 0 ซึ่งปกติ ให้ลองโอนบนเว็บหนึ่งครั้งแล้วดูใหม่)

### 5. ขึ้นเว็บจริง (ถามเจ้าของงานก่อน และทำเมื่อข้อ 4 ผ่านเท่านั้น)
```powershell
git checkout main
git pull
git merge --ff-only claude/kind-curie-gc2p0l
git push
```
รอ Vercel deploy เสร็จ แล้วเปิดเว็บจริง

### 6. เดินเดโมบนเว็บจริง
1. กด **รีเซ็ต**
2. อายุ 15 → เพื่อนร่วมห้อง = โอนสำเร็จ
3. → เติมเครดิตเกม = **ระดับกลาง** พัก 60 นาที กด +60 นาที แล้วยืนยันหรือยกเลิก
4. → งานง่ายรายได้ดี = **ระดับสูง** ส่งเจ้าหน้าที่
5. → บัญชีที่ถูกจำกัดการรับเงิน = **ถูกจำกัด**
6. อายุ 19 → งานง่ายรายได้ดี = โอนสำเร็จ (กลุ่มควบคุม), บัญชีที่ถูกจำกัด = ยังถูกบล็อก
7. ล็อกอินเจ้าหน้าที่ → คิวตรวจต้องมีกล่อง "AI ประเมินความเสี่ยง X% (ทดลอง ไม่มีผลต่อการตัดสิน)" พร้อมปัจจัยหลัก
8. แดชบอร์ด → มีตาราง "เทียบกติกากับ AI" ติดป้าย "ข้อมูลสังเคราะห์" และคอลัมน์ AI ในตารางรายการ
9. แท็บ "ตรวจข้อความชวน" และ "นำไปใช้จริงอย่างไร" เปิดได้ ลองวางข้อความชวนตัวอย่างแล้วต้องได้ "เจอสัญญาณเสี่ยง"
10. กด **รีเซ็ต** อีกครั้งก่อนพิตช์

## สิ่งที่ต้องรู้ก่อนพิตช์ (ตัวเลขจากสคริปต์ที่รันจริง บนข้อมูลสังเคราะห์)

- ขั้น 1 วัดด้วย `scripts/eval.ts` (n=20000, seed 42): FPR 12.8% → 6.1%, recall 86.6% → 85.3%, precision 70.0% → 82.9%
- บนข้อมูลชุดใหม่ (`scripts/ml/evaluate.ts`) การแก้ขั้น 1 ลด recall มากกว่านั้น: test 0.755 → 0.608, shifted 0.505 → 0.164
- AI บน test: precision 0.829, recall 0.973, FPR 0.050; บน shifted: recall ลดเหลือ 0.663
- AI ชนะส่วนใหญ่เพราะทีมเดียวกันออกแบบข้อมูลและโมเดล **ห้ามอ้างว่าแม่นในโลกจริง** AI แพ้กติกาเรื่องเพื่อนโอนกลางคืน (พักผิด 18.3% vs 3.4%)
- พูดได้: "AI ต้นแบบฝึกด้วยข้อมูลสังเคราะห์ ทำงานแบบ shadow mode ธนาคารต้องฝึกซ้ำด้วยข้อมูลของตัวเองก่อนใช้จริง"
- ห้ามพูด: "AI แม่น X% ในโลกจริง", "ป้องกันการพนันได้", "ร่วมมือกับธนาคาร", "บัญชีนี้ปลอดภัย", "บัญชีพนัน"

## ยังไม่เสร็จ (ไม่ต้องทำคืนนี้ถ้าเวลาไม่พอ)

- Typhoon (ขั้น 8): ยังไม่ได้ตรวจชื่อโมเดลกับเอกสาร ยังไม่ได้รัน ถ้ามี key: ใส่ `TYPHOON_API_KEY` ใน `.env` (ห้ามขึ้นต้น `VITE_`) รัน `npx tsx scripts/typhoon/precompute.ts` ให้**คนในทีม**อ่าน `scripts/typhoon/out/pending.json` แล้วตั้ง `review.approved = true` และ `review.reviewer` เฉพาะรายการที่ถูก จากนั้นรัน `npx tsx scripts/typhoon/approve.ts` แล้ว commit `src/scam/typhoon-reviewed.json` เท่านั้น
- ขั้น 7 (IBM AML): ยังไม่ได้ทำ

## รายงานกลับ

ส่งสรุปให้เจ้าของงาน: ผล `npm test`, ผล `migration list`, ผล deploy, ผล eval และ smoke (ข้อที่ FAIL ถ้ามี), merge แล้วหรือยัง, และเดโมข้อไหนผ่านหรือไม่ผ่าน
