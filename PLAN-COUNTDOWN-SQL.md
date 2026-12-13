# นับเวลาแพ็กเกจคงเหลือ

## รันใน Supabase SQL Editor
1. รันคำสั่งนี้ (หรือรัน supabase-schema.sql ทั้งไฟล์):

```sql
alter table public.profiles
  add column if not exists plan_expires_at timestamptz;
```

2. รันฟังก์ชัน `purchase_package` ชุดใหม่จาก `supabase-schema.sql`
   (จะตั้ง/ต่ออายุ `plan_expires_at` อัตโนมัติตอนซื้อแพ็ก)

## พฤติกรรม
- แพ็ก 1 วัน = +1 วัน
- แพ็ก 7 วัน = +7 วัน
- แพ็ก 1 เดือน = +30 วัน
- ถ้ายังไม่หมดอายุ ซื้อซ้ำจะ **ต่อเวลา** จากวันหมดอายุเดิม
- แดชบอร์ดแสดงนับถอยหลังแบบวัน + ชั่วโมง:นาที:วินาที

## หมายเหตุบัญชีเก่า
แพ็กที่ซื้อก่อนอัปเดตจะยังไม่มี `plan_expires_at`
แอดมินตั้งค่าเองได้ เช่น:

```sql
update public.profiles
set plan_expires_at = now() + interval '1 day'
where email = 'user@email.com';
```
