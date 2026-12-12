# Live Support Chat — วิธีติดตั้ง

## 1) SQL
รันไฟล์ `support-chat.sql` ทั้งหมดใน Supabase SQL Editor (ไฟล์นี้มีขั้นตอนย้ายชื่อ table แชตแบบเก่าให้อัตโนมัติ โดยเก็บข้อมูลเดิมไว้ใน `support_messages_legacy`)

## 2) เปิด Realtime
Supabase → Database → Publications → supabase_realtime
เพิ่มตาราง:
- support_messages
- support_threads

หรือ SQL:
```sql
alter publication supabase_realtime add table public.support_threads;
alter publication supabase_realtime add table public.support_messages;
```

## 3) Deploy เว็บ
- js/support-chat.js (ต้อง deploy เวอร์ชันใหม่เพื่อให้ลูกค้าใช้ `open_support_thread` และ `send_support_message`)
- js/admin.js
- admin.html
- หน้าลูกค้าที่มี script support-chat.js

## การใช้งาน
- ลูกค้า: ปุ่มแชตมุมขวาล่าง (ต้องล็อกอิน)
- แอดมิน: แท็บ "แชตลูกค้า" ใน admin console
