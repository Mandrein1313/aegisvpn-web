# Live Support Chat — วิธีติดตั้ง

## 1) SQL
รันไฟล์ `support-chat.sql` ใน Supabase SQL Editor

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
- js/support-chat.js
- js/admin.js
- admin.html
- หน้าลูกค้าที่มี script support-chat.js

## การใช้งาน
- ลูกค้า: ปุ่มแชตมุมขวาล่าง (ต้องล็อกอิน)
- แอดมิน: แท็บ "แชตลูกค้า" ใน admin console
