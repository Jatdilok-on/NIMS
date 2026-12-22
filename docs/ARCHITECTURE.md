> 🌐 **Language:** **🇹🇭 ภาษาไทย** | [🇺🇸 English](ARCHITECTURE.en.md)

# NIMS – สถาปัตยกรรมระบบและการออกแบบฐานข้อมูล

## 1. สถาปัตยกรรมระดับสูง (High-Level Architecture)

NIMS (Network Infrastructure Management System) ถูกออกแบบมาเพื่อติดตั้งแบบ **On-Premise** (บน Windows Server หรือ Linux Server) ผ่าน Node.js + MongoDB โดยตรง (หรือเลือกใช้ Docker Compose) โดยไม่ต้องพึ่งพาอินเทอร์เน็ตตลอดเวลา

```
+-------------------------------------------------------------------+
|               Client Browsers (Desktop / iPhone / Android)        |
|        Next.js App Router + React + TypeScript + Tailwind CSS     |
|   - UI รองรับหลายอุปกรณ์ (Dark / Light Mode, ครบ 4 ภาษา)        |
|   - ตัวแก้ไขผังเครือข่าย Interactive (React Flow)                 |
|   - มอนิเตอร์ Server / ESXi / VM และตรวจสอบ Backup NAS แบบเรียลไทม์ |
|   - ตัวพรีวิว PDF หลายหน้า, รูปภาพ, Visio (.vsdx) และ Draw.io      |
+---------------------------------+---------------------------------+
                                  | HTTPS / REST API (HttpOnly Cookie + CSRF)
                                  v
+-------------------------------------------------------------------+
|                   Backend API Server (Node.js + Express + TS)     |
|  - Auth Middleware (JWT ใน HttpOnly Cookie + ตรวจ Session ใน DB)  |
|  - RBAC + สิทธิ์ระดับ Site (Role + UserSitePermission)            |
|  - AES-256-GCM Vault Service (แยก Key ไว้ใน Env)                  |
|  - IPAM CIDR Calculator & ตัวตรวจ IP/MAC ซ้ำ                      |
|  - Excel/CSV/PDF Import-Export Engine                             |
|  - Visio (.vsdx) & Draw.io Parser/Converter                       |
|  - Server Telemetry Evaluator & Multi-Channel Notifier (SMTP/Bot) |
|  - NAS Backup Read-Only Monitor & SHA-256 Integrity Engine        |
|  - Immutable Audit Logger (ไม่บันทึกข้อมูลรหัสผ่านลง Log)         |
|  - ระบบ Backup & Restore อัตโนมัติและกดสำรองเอง                  |
+----------------+--------------------------------+-----------------+
                 | Prisma ORM                     | Local FS / NAS
                 v                                v
+--------------------------------+   +------------------------------+
|           MongoDB              |   |    Storage Root / NAS        |
|  - แยกข้อมูลตาม Site           |   |  - /sites/<CODE>/diagrams    |
|  - Unique & Secondary Indexes  |   |  - /sites/<CODE>/documents   |
|  - เปิด Replica Set (rs0)      |   |  - /backups                  |
+--------------------------------+   +------------------------------+
```

## 2. สถาปัตยกรรมความปลอดภัยและสิทธิ์การใช้งาน (Security & RBAC)

### การแยกเก็บรหัสผ่านและความลับ
1. **รหัสผ่านเข้าสู่ระบบของผู้ใช้**: Hash ด้วย `bcryptjs` (cost factor 12) + Random Salt เฉพาะบุคคล
2. **ข้อมูลรหัสผ่านอุปกรณ์ (`credentials` table)**:
   - ทั้ง `usernameEncrypted` และ `passwordEncrypted` ถูกเข้ารหัสด้วย **AES-256-GCM** พร้อม Random IV ขนาด 12-byte และ Authentication Tag ขนาด 16-byte แยกแต่ละฟิลด์
   - คีย์ `CREDENTIALS_ENCRYPTION_KEY` เก็บแยกไว้เฉพาะใน `.env` ของ Server เท่านั้น ไม่เก็บรวมใน MongoDB
   - ข้อมูลรหัสผ่านจะ **ไม่ถูกส่งออก** ใน Inventory API, Global Search, ไฟล์ Export Excel/CSV/PDF, Application Log หรือ Audit Log เด็ดขาด
   - ทุกครั้งที่มีการกดดูหรือคัดลอก ระบบจะบันทึกประวัติลง `audit_logs` (`VIEW_CREDENTIAL` / `COPY_PASSWORD`) ทันที

### การควบคุมสิทธิ์ตาม Role และราย Site (RBAC)
ทุก API Endpoint จะตรวจสอบ 3 ชั้นเสมอ:
1. Session ที่ยืนยันตัวตนแล้ว (`users.isActive === true` และ Session Token ถูกต้อง)
2. ระดับ Role หลัก (`SUPER_ADMIN`, `SITE_ADMIN`, `NETWORK_ENGINEER`, `VIEWER`, `IP_VIEWER`)
3. สิทธิ์ราย Site และรายโมดูล (`user_site_permissions` รวมถึง `canViewNasMonitor` และ `canViewServerMonitor`)

| ความสามารถ | Super Admin | Site Admin | Network Engineer | Viewer | IP Viewer |
|---|---|---|---|---|---|
| จัดการทุก Site / ผู้ใช้ / ตั้งค่าระบบ / Backup | ได้ | ไม่ได้ | ไม่ได้ | ไม่ได้ | ไม่ได้ |
| จัดการ Site ที่ได้รับสิทธิ์ | ได้ | ได้ | ดูอย่างเดียว | ดูอย่างเดียว | ดูอย่างเดียว |
| ดูคลังอุปกรณ์ / IPAM / ผังเครือข่าย | ได้ | ได้ | ได้ | ได้ | ได้ |
| แก้ไขคลังอุปกรณ์ / IPAM / ผังเครือข่าย | ได้ | ได้ | ได้ | ไม่ได้ | ไม่ได้ |
| ดู/อัปโหลดเอกสารโครงการ | ได้ | ได้ | ดู (+แก้ไขตามสิทธิ์) | ดูอย่างเดียว | ดูอย่างเดียว (ไม่มีความลับ) |
| ดู / คัดลอกรหัสผ่านและวิธีเข้าถึง | ได้ | ตามสิทธิ์ราย Site | ตามสิทธิ์ราย Site | ไม่ได้ (เว้นแต่เปิดสิทธิ์) | **ห้ามเด็ดขาด (`403`)** |
| ดูหน้า NAS / Server Monitor | ได้ | ตามสิทธิ์ราย Site | ตามสิทธิ์ราย Site | ตามสิทธิ์ราย Site | ตามสิทธิ์ราย Site |
| ดู Audit Logs | ได้ | เฉพาะ Site ที่ได้รับสิทธิ์ | ไม่ได้ | ไม่ได้ | ไม่ได้ |

Role `IP_VIEWER` จะถูกบล็อกระดับ Backend API (`403 Forbidden`) จาก `/api/credentials/*` และข้อมูลความลับทุกชนิดโดยสมบูรณ์

## 3. โครงสร้าง Collections ใน MongoDB (Prisma ORM)

- **Identity & RBAC**: `users`, `roles`, `permissions`, `role_permissions`, `user_site_permissions`, `sessions`
- **Organization & Sites**: `sites`, `projects`, `maintenance_records`, `site_agents`
- **Device Inventory (Supertype + Subtypes)**: `device_types`, `devices`, `switches`, `access_points`, `ap_clients`, `controllers`, `servers`
- **IPAM**: `vlans`, `subnets`, `ip_addresses`
- **Access Vault**: `credentials`, `access_instructions`
- **Diagrams & Documents**: `diagrams`, `diagram_versions`, `documents`, `document_versions`, `acceptance_documents`
- **Server & NAS Monitoring**: `server_monitor_hosts`, `server_telemetry_samples`, `server_monitor_alerts`, `server_monitor_configs`, `nas_monitor_profiles`, `nas_backup_jobs`, `nas_storage_snapshots`, `nas_integrity_runs`
- **Governance & Operations**: `audit_logs`, `api_traffic_logs`, `backup_jobs`, `system_settings`
