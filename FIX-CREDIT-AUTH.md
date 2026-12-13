# แก้ไขระบบเครดิต / Auth (SecureVPN)

## สาเหตุที่เครดิตเด้งกลับเป็น 20
1. ฟังก์ชัน `buyPlan` ใน `packages.html` หักยอดแค่ใน localStorage
2. ไม่ได้อัปเดตตาราง `profiles.balance` ใน Supabase
3. พอ logout → login ใหม่ ระบบดึงยอดจาก DB (ยังเป็น 20) มาทับ session

## สิ่งที่แก้แล้ว
### 1. `supabase-schema.sql`
- เพิ่มตาราง `signup_bonus_logs` + unique บน `user_id`
- เพิ่มคอลัมน์ `signup_ip`, `device_id` ใน `profiles`
- เพิ่ม RPC `purchase_package` (หักเครดิต + อัปเดต plan แบบ atomic)
- RLS สำหรับ `signup_bonus_logs`

### 2. `js/store.js`
- เพิ่มฟังก์ชัน `purchasePackage()` เรียก RPC หรืออัปเดต profiles โดยตรง
- บันทึกยอดใหม่ลง local session หลัง DB สำเร็จ

### 3. `packages.html`
- `buyPlan` เปลี่ยนเป็น async เรียก `purchasePackage()`

### 4. `js/auth.js`
- `claimNewUserFreeCredit` **ไม่เขียนทับ balance** ถ้าเคยมี log แล้ว
- แจก 20 บาทเฉพาะครั้งแรกที่ยังไม่มี log และ IP/Device ยังไม่เคยรับ
- `syncEmailUserWithSupabase` ใช้ยอดจาก DB เป็นหลักเสมอ

## วิธีติดตั้ง
1. เปิด Supabase → SQL Editor → วางเนื้อหา `supabase-schema.sql` ทั้งไฟล์ → Run
2. Deploy ไฟล์เว็บที่แก้แล้วขึ้น GitHub Pages (ทับของเดิม)
3. ทดสอบ:
   - สมัครใหม่ → ได้ 20
   - ซื้อแพ็ก 19 → เหลือ 1
   - ออกจากระบบ → เข้าใหม่ → ยังเหลือ 1 (ไม่เด้งกลับ 20)

## หมายเหตุ
- บัญชีที่เคยซื้อไปแล้วแต่ DB ยังเป็น 20: แอดมินต้องแก้ยอดในตาราง `profiles` ด้วยมือ หรือให้ลูกค้าติดต่อ
- ถ้า RPC ยังไม่มี (ยังไม่รัน SQL) ระบบจะ fallback อัปเดต `profiles` โดยตรงผ่าน RLS
