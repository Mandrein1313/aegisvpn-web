# SecureVPN Full (เว็บ + หน้า Login/Register พร้อมใช้งานบน GitHub Pages)

โปรเจกต์เว็บไซต์ให้บริการ VPN รองรับการอัปโหลดขึ้น GitHub Repository และเปิดใช้งานผ่าน GitHub Pages ได้ทันที

## โครงสร้างไฟล์
- `index.html` — หน้าแรก + วิดเจ็ตจำลองการเชื่อมต่อ VPN
- `login.html` — หน้าเข้าสู่ระบบ / สมัครสมาชิก (รองรับ Email, ปุ่มจำฉันไว้, ลืมรหัสผ่าน, Facebook & LINE Login)
- `dashboard.html` — หน้าสมาชิก เช็กยอดเงินคงเหลือ และสถานะแพ็กเกจ
- `packages.html` — หน้าเลือกซื้อแพ็กเกจ VPN
- `topup.html` — หน้าเติมเครดิต
- `history.html` — หน้าประวัติการทำรายการ
- `account.html` — หน้าข้อมูลบัญชีผู้ใช้
- `admin.html` — หน้าผู้ดูแลระบบ
- `tos.html`, `privacy.html`, `aup.html` — หน้าข้อตกลงและนโยบายการใช้งาน
- `js/store.js`, `js/auth.js`, `js/main.js` — ระบบจัดการข้อมูลสมาชิกและลอจิกหน้าเว็บ

- `admin-login.html` & `js/admin.js` — ระบบ Admin ใช้ Supabase Auth และตรวจ `profiles.role = admin` ทุกครั้งที่เข้า `admin.html`; ไม่มีรหัสผ่าน/PIN ฝังใน JavaScript
- หน้า Admin มีแท็บคำขอเติมเงิน ตรวจสอบรายการและอนุมัติ/ปฏิเสธผ่าน RPC ฝั่งฐานข้อมูล
- หน้า `topup.html` แสดงใบรับคำขอและสถานะคำขอเติมเงินของลูกค้า

## ตั้งค่า Admin และระบบเติมเงิน
- บัญชี Admin ที่อนุญาตในหน้าเว็บ: `ministudio548@gmail.com`
- ต้องเข้าสู่ระบบด้วยบัญชีนี้ผ่าน Supabase Auth และมี `public.profiles.role = 'admin'`
- รัน `supabase-schema.sql` ใน Supabase SQL Editor ก่อน deploy เพื่อสร้าง/อัปเดตตารางคำขอเติมเงินและ financial transaction ledger
- ลูกค้าส่งคำขอเติมเงินแล้วเครดิตยังไม่เพิ่มทันที; Admin ต้องตรวจสอบเงินเข้าจริงจากบัญชีรับเงินก่อนกดอนุมัติ
- ห้ามใส่ Supabase service_role key ในเว็บไซต์ ให้ใช้เฉพาะ anon/publishable key ฝั่ง browser
- เปลี่ยนรหัสผ่าน Supabase Auth ที่เคยเปิดเผยในภาพ และเปิด MFA หากทำได้
