# คู่มือการเชื่อมต่อ Social Login (Facebook & LINE) กับ Supabase

1. สร้างโปรเจกต์บน [Supabase](https://supabase.com/)
2. ไปที่ **Authentication > Providers**
3. เปิดใช้งาน **Facebook** และกรอก `App ID` กับ `App Secret` จาก Meta for Developers
4. สำหรับ **LINE Login** ให้ตั้งค่า Custom OAuth / OpenID Connect หรือใช้ Edge Function เชื่อมต่อกับ LINE Developers Console
5. นำ `SUPABASE_URL` และ `SUPABASE_ANON_KEY` มาใส่ใน `js/auth.js` เพื่อเปลี่ยนจากโหมดจำลองเป็นระบบฐานข้อมูลจริง
