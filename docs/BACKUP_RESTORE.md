> 🌐 **Language:** **🇹🇭 ภาษาไทย** | [🇺🇸 English](BACKUP_RESTORE.en.md)

# คู่มือการสำรองและกู้คืนข้อมูล (NIMS Backup & Restore Guide)

## 1. สิ่งที่อยู่ภายในไฟล์สำรองข้อมูล (Backup Archive)

ไฟล์สำรองข้อมูลของ NIMS จะถูกจัดเก็บเป็นไฟล์ `.zip` (`nims-backup-<timestamp>.zip`) ในโฟลเดอร์ `BACKUP_ROOT` (Local Disk หรือ Mounted NAS):
- `database.json` — ข้อมูล Snapshot ทั้งหมดของระบบ (Sites, อุปกรณ์, IPAM, รหัสผ่าน Vault แบบเข้ารหัส, ผังเครือข่าย, เอกสาร, ประวัติซ่อมบำรุง, ผู้ใช้, สิทธิ์, **Server Monitor**, **NAS Monitor** และตั้งค่าระบบ)
- `storage/` — โฟลเดอร์เก็บไฟล์อัปโหลดทั้งหมด (ผัง Diagram, เอกสารโครงการ, โลโก้ และภาพประกอบ Runbook) แยกตาม Site
- `manifest.json` — เวลาที่สร้างและค่า **SHA-256 Checksum** สำหรับตรวจสอบความสมบูรณ์ของ Snapshot

> หมายเหตุ: รหัสผ่านอุปกรณ์ภายใน `database.json` ยังคงถูกเข้ารหัสด้วย **AES-256-GCM** เสมอ ดังนั้นควรสำรองค่า `CREDENTIALS_ENCRYPTION_KEY` จากไฟล์ `.env` แยกไว้ในที่ปลอดภัยด้วย

## 2. การสำรองข้อมูลแบบอัตโนมัติและกดสำรองเอง

1. เข้าสู่ระบบด้วยบัญชี **Super Admin** แล้วเปิดหน้า **ตั้งค่าระบบและสำรองข้อมูล** (`/settings`)
2. กำหนดค่า:
   - **Backup Location** (เช่น `C:\nims-production-offline\backups` หรือ Path ของ NAS ที่ Mount ไว้)
   - **Scheduled Backup Frequency**: `Daily (02:00 AM)`, `Weekly`, `Monthly` หรือ `Manual Only`
   - **Backup Retention Count**: จำนวนชุด Backup ย้อนหลังที่ต้องการเก็บไว้ (ไฟล์ที่เก่าเกินจะถูกลบอัตโนมัติ)
3. กดปุ่ม **Run Manual Backup Now** เพื่อสำรองทันที (เลือกได้ทั้ง **Full Backup: Database + Storage Files** หรือ **Database Only**) และสามารถดาวน์โหลดไฟล์ `.zip` เก็บแยกได้

## 3. การกู้คืนข้อมูล (Restoring from a Backup)

### กู้คืนผ่านหน้าเว็บ (Super Admin)
- กดปุ่ม **Restore** ท้ายรายการ Backup ย้อนหลังในหน้า `/settings` หรือ
- กด **Upload & Restore (.zip)** เพื่ออัปโหลดไฟล์ `.zip` จากภายนอกมากู้คืน

### การสำรองฐานข้อมูล MongoDB โดยตรง (ทางเลือกเสริมสำหรับฐานข้อมูลขนาดใหญ่)
```bash
mongodump --uri="mongodb://127.0.0.1:27017/nims" --archive="nims_mongo_$(date +%F).gz" --gzip
```
คำสั่งกู้คืน:
```bash
mongorestore --uri="mongodb://127.0.0.1:27017/nims" --archive="nims_mongo_YYYY-MM-DD.gz" --gzip --drop
```
