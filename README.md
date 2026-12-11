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

- `admin-login.html` & `js/admin.js` — ระบบล็อกอินผู้ดูแลระบบ (รองรับ Username, Password และ PIN 6 หลัก) พร้อมการป้องกันหน้า `admin.html`
