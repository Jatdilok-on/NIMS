> 🌐 **Language:** **🇹🇭 ภาษาไทย** | [🇺🇸 English](API.en.md)

# เอกสารอ้างอิง NIMS REST API

Base URL: `/api` (เรียกผ่าน Next.js proxy `/api/*` หรือตรงที่ `http://localhost:4000/api`)

## การยืนยันตัวตนและ Security Headers

- **Session Cookie**: `POST /api/auth/login` จะตั้งค่า `HttpOnly` JWT cookie (`nims_session`) และ CSRF cookie (`nims_csrf`)
- **ป้องกัน CSRF**: ทุกคำขอที่เปลี่ยนแปลงข้อมูลผ่าน Cookie (`POST`, `PUT`, `PATCH`, `DELETE`) ต้องส่ง Header `X-CSRF-Token: <ค่าของ_nims_csrf>`
- **Bearer Auth**: Client ภายนอกสามารถส่ง `Authorization: Bearer <jwt>` แทนได้

## ภาพรวม Endpoints

### ตั้งค่าระบบเริ่มต้นและสถานะเซิร์ฟเวอร์ (Setup & Health)
- `GET /api/health` — ตรวจสอบสถานะการทำงานของ Backend
- `GET /api/setup/status` — `{ needsSetup, organizationName }`
- `POST /api/setup/init` — สร้างบัญชี Super Admin คนแรก (ถูกล็อกด้วย `403` ทันทีเมื่อมีผู้ใช้ตั้งแต่ 1 คนขึ้นไป)

### การเข้าสู่ระบบ (Auth)
- `POST /api/auth/login` — เข้าสู่ระบบ (`{ username, password }`)
- `POST /api/auth/logout` — ยกเลิก Session ปัจจุบันและล้าง Cookies
- `GET /api/auth/me` — ข้อมูลผู้ใช้ปัจจุบันและสิทธิ์ราย Site
- `POST /api/auth/change-password` — เปลี่ยนรหัสผ่านของตนเอง

### แดชบอร์ด (Dashboard)
- `GET /api/dashboard/summary?siteId=<optional>` — สรุป KPI, สถานะอุปกรณ์, ข้อมูลกราฟ และกิจกรรมล่าสุด

### จัดการ Site และโครงการ (Sites & Projects)
- `GET /api/sites?search=` — แสดงรายการ Site ที่มีสิทธิ์เข้าถึง
- `GET /api/sites/:id` — รายละเอียด Site, จำนวนอุปกรณ์ และสิทธิ์ที่คำนวณแล้ว
- `POST /api/sites` — สร้าง Site ใหม่ (`SUPER_ADMIN`)
- `PUT /api/sites/:id` — แก้ไขข้อมูล Site (`canManageSite`)
- `DELETE /api/sites/:id` — ลบ Site (`SUPER_ADMIN`)
- `GET /api/sites/:id/projects` & `POST /api/sites/:id/projects`

### คลังอุปกรณ์และค้นหาทั้งระบบ (Device Inventory & Global Search)
- `GET /api/devices/global-search?q=` — ค้นหาอุปกรณ์และ Subnet จาก IP, MAC, SN, ชื่อ, รุ่น, สถานที่
- `GET /api/devices?siteId=&category=&status=&vlan=&location=&model=&ip=&search=&page=&pageSize=&sortBy=&sortOrder=`
- `GET /api/devices/:id` — รายละเอียดอุปกรณ์, ข้อมูลจำเพาะ, IPAM ที่ผูกไว้ และประวัติซ่อมบำรุง
- `POST /api/devices` — เพิ่มอุปกรณ์ (ตรวจ IP/MAC ซ้ำใน Site และผูก IPAM อัตโนมัติ)
- `PUT /api/devices/:id` — แก้ไขอุปกรณ์ (ตรวจ IP/MAC ซ้ำ และซิงค์ IPAM + Diagram)
- `DELETE /api/devices/:id` — ลบอุปกรณ์

### นำเข้าและส่งออกคลังอุปกรณ์ (Inventory Import & Export)
- `POST /api/inventory/import/preview` — อัปโหลดไฟล์ `.xlsx`, `.xls`, `.csv` เพื่อตรวจสอบคอลัมน์ (`IP(VLAN 1211)` ตรวจอัตโนมัติ) และตรวจซ้ำก่อนนำเข้า
- `POST /api/inventory/import/confirm` — ยืนยันการนำเข้าข้อมูลพร้อมข้ามรายการซ้ำและสรุปผล
- `GET /api/inventory/export?format=xlsx|csv|pdf&siteId=&category=` — ส่งออกรายการอุปกรณ์ (ไม่มีข้อมูลรหัสผ่าน)

### จัดการ IP Address (IPAM)
- `GET /api/ipam/vlans?siteId=` / `POST /api/ipam/vlans` / `DELETE /api/ipam/vlans/:id`
- `GET /api/ipam/subnets?siteId=` / `POST /api/ipam/subnets` / `DELETE /api/ipam/subnets/:id`
- `GET /api/ipam/subnets/:id/ips` — แสดงตาราง IP Grid ทั้ง Subnet พร้อมอุปกรณ์ที่ใช้งาน
- `POST /api/ipam/ips/allocate` — จอง/จัดสรร/ปล่อย IP Address
- `GET /api/ipam/lookup?ip=` — ค้นหาย้อนกลับจาก IP ไปหาอุปกรณ์และ Subnet

### ห้องนิรภัยเก็บรหัสผ่าน (Credentials Vault — บล็อก `403` สำหรับ `IP_VIEWER`)
- `GET /api/credentials?siteId=&search=` — รายการรหัสผ่านแบบซ่อนตัวอักษร + วิธีเข้าถึง
- `POST /api/credentials` — บันทึกรหัสผ่านเข้ารหัส **AES-256-GCM**
- `PUT /api/credentials/:id` — แก้ไขและเข้ารหัสใหม่
- `POST /api/credentials/:id/reveal` — ถอดรหัสเพื่อดูและบันทึก Audit Log (`VIEW_CREDENTIAL`)
- `POST /api/credentials/:id/copy` — ถอดรหัสเพื่อคัดลอกและบันทึก Audit Log (`COPY_USERNAME` / `COPY_PASSWORD`)
- `GET /api/credentials/:id/history` — ประวัติการเข้าดู/คัดลอกรหัสผ่าน
- `DELETE /api/credentials/:id`

### ผังเครือข่าย (Network Diagrams)
- `GET /api/diagrams?siteId=` / `GET /api/diagrams/:id` (ซิงค์สถานะอุปกรณ์ล่าสุดจาก Inventory อัตโนมัติ)
- `POST /api/diagrams` / `PUT /api/diagrams/:id` (บันทึกประวัติเวอร์ชันใน `diagram_versions`)
- `POST /api/diagrams/upload` — อัปโหลด `PNG`, `JPG`, `SVG`, `PDF`, `.drawio`, `.xml`, `.vsdx` (แปลง `.vsdx` เป็น SVG และ `.drawio` เข้า Editor)
- `GET /api/diagrams/:id/file` / `GET /api/diagrams/:id/preview-svg`
- `GET /api/diagrams/:id/export/drawio` — ส่งออกผังจาก Editor เป็นไฟล์ `.drawio` XML
- `POST /api/diagrams/:id/restore/:version` / `DELETE /api/diagrams/:id`

### เอกสารโครงการ (Project Documents)
- `GET /api/documents?siteId=&category=&search=`
- `POST /api/documents/upload` — อัปโหลดเอกสาร (Multipart)
- `POST /api/documents/:id/replace` — อัปเดตเวอร์ชันใหม่ (`document_versions`)
- `GET /api/documents/:id/download?version=&inline=1` — ดาวน์โหลดหรือพรีวิวบนเบราว์เซอร์
- `DELETE /api/documents/:id`
- `GET /api/documents/acceptance?siteId=` / `GET /api/documents/acceptance/:id` — รายการและรายละเอียดเอกสารตรวจรับงานโครงการ
- `GET /api/documents/acceptance/site-assets/:siteId` — ดึงรายการอุปกรณ์/IP ของ Site เข้าตาราง IP Address List
- `POST /api/documents/acceptance` / `PUT /api/documents/acceptance/:id` / `DELETE /api/documents/acceptance/:id` (ตรวจสิทธิ์ `canManageAcceptance` + บันทึก Audit Log)

### มอนิเตอร์ Server / ESXi / VM (`/api/server-monitor`)
- `POST /api/server-monitor/ingest` — ช่องทางรับ Telemetry จาก Agent (`Bearer nims_srv_...` หรือ `x-agent-token`)
- `GET /api/server-monitor/dashboard?siteId=` — KPI, รายการเครื่องที่ติดตาม, เครื่องที่ยังไม่ลงทะเบียน, แจ้งเตือนที่เปิดอยู่ และประวัติส่งข้อความ
- `GET /api/server-monitor/hosts/:id/history?limit=` — ประวัติ CPU/RAM/NIC สำหรับวาดกราฟ Real-time
- `GET /api/server-monitor/logs?hostId=&healthState=&from=&to=&page=&pageSize=&format=csv` — ดู Log ย้อนหลังและส่งออก CSV
- `POST /api/server-monitor/hosts` / `PATCH /api/server-monitor/hosts/:id` (รองรับ `alertOverridesJson` ตั้งเกณฑ์เฉพาะเครื่อง พร้อมบันทึก Audit Log รายละเอียด) / `DELETE /api/server-monitor/hosts/:id`
- `POST /api/server-monitor/hosts/:id/agent-script` (`windows` | `windows-service` | `linux` | `esxi`)
- `GET /api/server-monitor/config` / `PUT /api/server-monitor/config` / `POST /api/server-monitor/config/test-channel` (`TELEGRAM` | `DISCORD` | `LINE` | `EMAIL`)

### ตรวจสอบ Backup NAS (`/api/nas-monitor`)
- `GET /api/nas-monitor/dashboard?siteId=` — KPI, Snapshot พื้นที่จัดเก็บ และแจ้งเตือนความปลอดภัย
- `POST /api/nas-monitor/profiles` / `PATCH /api/nas-monitor/profiles/:id` / `DELETE /api/nas-monitor/profiles/:id`
- `GET /api/nas-monitor/jobs` / `POST /api/nas-monitor/jobs` / `POST /api/nas-monitor/jobs/:id/check-now`
- `POST /api/nas-monitor/storage/collect` / `POST /api/nas-monitor/integrity/run` / `POST /api/nas-monitor/integrity/test-path`
- `GET /api/nas-monitor/reports/export?type=&format=pdf|csv|xlsx`

### ซ่อมบำรุง, ผู้ใช้งาน, Audit Logs, สำรองข้อมูล และตั้งค่าระบบ
- `GET /api/maintenance?siteId=` / `POST /api/maintenance` / `DELETE /api/maintenance/:id`
- `GET /api/users` / `GET /api/users/roles` / `POST /api/users` / `PUT /api/users/:id` / `PUT /api/users/:id/site-permissions` / `DELETE /api/users/:id` (`SUPER_ADMIN`)
- `GET /api/audit-logs?siteId=&username=&action=&module=&result=&page=&pageSize=` (`SUPER_ADMIN`, `SITE_ADMIN`)
- `GET /api/backups` / `POST /api/backups/run` / `GET /api/backups/:id/download` / `POST /api/backups/:id/restore` / `POST /api/backups/upload-restore` (`SUPER_ADMIN`)
- `GET /api/settings/public` / `GET /api/settings` / `PUT /api/settings` / `POST /api/settings/logo` / `GET /api/settings/system-info`
