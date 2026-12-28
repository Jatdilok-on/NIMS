> 🌐 **Language:** **🇹🇭 ภาษาไทย** | [🇺🇸 English](README.en.md) | **Version:** `v1.5.1`

# NIMS – ระบบบริหารจัดการโครงสร้างพื้นฐานเครือข่าย (Network Infrastructure Management System)

เว็บแอปพลิเคชันสำหรับบริหารจัดการระบบเครือข่ายหลายสาขาแบบรวมศูนย์ (On-Premise) ครอบคลุมตั้งแต่ผังเครือข่าย (Network Diagrams), การจัดการ IP Address (IPAM), คลังอุปกรณ์ (Device Inventory), ห้องนิรภัยเก็บรหัสผ่านแบบเข้ารหัส, เอกสารโครงการ, ประวัติการบำรุงรักษา, สิทธิ์การใช้งาน (RBAC) และ Audit Log

---

## ความสามารถหลักของระบบ

- **บริหารจัดการหลายสาขา (Multi-Site Organization)**
  - จัดการ Site ได้ไม่จำกัดพร้อมกำหนดสิทธิ์การเข้าถึงแยกราย Site และ Workspace 8 แท็บต่อ Site (ภาพรวม, ผังเครือข่าย, คลังอุปกรณ์, IPAM, จัดการรหัสผ่าน, เอกสารโครงการ, ประวัติซ่อมบำรุง, ตั้งค่า Site)
  - มีหน้าต่าง Quick View สำหรับดูรายละเอียด Site, ลิงก์ Google Map และข้อมูล VPN / รหัสผ่านได้อย่างรวดเร็ว

- **แดชบอร์ดและสถิติภาพรวม (NOC Dashboard & Analytics)**
  - แสดง KPI ภาพรวมทั้งองค์กรหรือกรองแยกตาม Site (จำนวน Site, อุปกรณ์ทั้งหมด, ผังเครือข่าย, เอกสาร และอุปกรณ์แยกทั้ง **17 ประเภท**)
  - แสดงสถานะอุปกรณ์ (`ONLINE`, `OFFLINE`, `MAINTENANCE`, `UNKNOWN`), กราฟแท่ง, กราฟวงกลม, แนวโน้มการเพิ่มรายเดือน และ Recent Activity ที่จำกัดให้เห็นเฉพาะกิจกรรมของตนเอง (ยกเว้น `SUPER_ADMIN` ที่ดูได้ทั้งหมด)

- **คลังอุปกรณ์และการนำเข้า/ส่งออก (Device Inventory & Import/Export)**
  - รองรับอุปกรณ์ **17 ประเภท**: `SWITCH`, `ACCESS_POINT`, `AP_CLIENT`, `WLC`, `SERVER`, `PLC`, `ESXI`, `VM`, `NAS`, `UPS`, `IP_CAM`, `PC`, `NVR`, `TV`, `PRINTER`, `BARCODE`, `HANDHELD` (รองรับ Alias เช่น `PDA`, `HHT`, `Hardheld` ตอน Import)
  - ตรวจจับ IP และ MAC ซ้ำซ้อนภายในแต่ละ Site พร้อมค้นหาทั้งระบบ (Global Search)
  - นำเข้าจาก `.xlsx` / `.csv` (รองรับไฟล์ CSV ภาษาไทยทั้ง UTF-8 และ Windows-874/TIS-620) สามารถแยก Device Type หลายชนิดในไฟล์เดียว และตรวจจับ Target Site อัตโนมัติจากคอลัมน์หรือชื่อไฟล์
  - รองรับแก้ไข/ลบหลายรายการพร้อมกัน (Bulk Edit / Bulk Delete), แสดงผลทั้งหมดในหน้าเดียว และส่งออกเป็น `.xlsx`, `.csv`, `.pdf`

- **การจัดการ IP Address (IPAM)**
  - จัดการ VLAN และ Subnet คำนวณ Mask, Network, Broadcast, ช่วง IP ใช้งานอัตโนมัติ พร้อมตาราง IP Grid แบบ Interactive
  - แสดงสถานะจาก Site Agent แบบเรียลไทม์บนตาราง IP (`ONLINE` ไฟเขียวกระพริบ, `OFFLINE` แดงทึบ, `MAINTENANCE`, `UNKNOWN`) พร้อมส่งออก CSV/Excel/PDF
  - เชื่อมโยง IP ของอุปกรณ์จาก Device Inventory เข้าสู่ Subnet ให้อัตโนมัติ มีระบบตรวจจับ IP ที่ยังไม่มี Subnet รองรับ และปุ่ม Auto-Create `/24` Subnets & Sync รวมถึงแก้ไขข้อมูล Subnet (`Edit Subnet`) ได้โดยตรง

- **เครื่องมือจัดการและวาดผังเครือข่าย (Network Diagram Engine)**
  - รองรับการอัปโหลดและพรีวิวไฟล์ `PNG`, `JPG`, `SVG`, `PDF` (หลายหน้า), `.drawio`, `.xml` และ Visio `.vsdx` (แปลงเป็น SVG อัตโนมัติฝั่ง Server) รวมถึงเก็บประวัติเวอร์ชันและกู้คืนเวอร์ชันเดิมได้
  - ตัวแก้ไขผังเครือข่ายบนเว็บ (`@xyflow/react`) ลากวางอุปกรณ์จริงจาก Inventory หรือ Shape มาตรฐาน เชื่อมสาย LAN/Fiber/Wireless ระบุพอร์ต/VLAN/ความเร็ว ตั้งภาพพื้นหลัง (Floor Plan) แบบตรึงพิกัด เดินเส้นหลบอุปกรณ์อัตโนมัติ (Orthogonal Routing) Sync สถานะกลับสู่ Inventory แบบเรียลไทม์ และส่งออกเป็น `PNG` ความละเอียดสูงแบบเต็มผัง (ไม่ติด MiniMap/Controls), `.drawio` หรือ `.json`

- **ห้องนิรภัยเก็บรหัสผ่าน (Access Management / Credentials Vault)**
  - เข้ารหัสชื่อผู้ใช้และรหัสผ่านด้วย **AES-256-GCM** แยกคีย์ `CREDENTIALS_ENCRYPTION_KEY` บันทึกประวัติทุกครั้งที่มีการกดดูหรือคัดลอก (รองรับ Copy All และคัดลอกบน `http://` LAN ได้) และบังคับบล็อกสิทธิ์ `IP_VIEWER` (`403`) จากฝั่ง Backend

- **เอกสารโครงการ (Project Documents) และประวัติบำรุงรักษา (Maintenance History)**
  - จัดเก็บเอกสารแยกหมวดหมู่ มีระบบอัปเดตเวอร์ชันและดาวน์โหลดย้อนหลัง รวมถึงบันทึกประวัติงานซ่อมบำรุง/อัปเกรดเฟิร์มแวร์
  - **Create Documents Project (`Acceptance Form`):** สร้าง/แก้ไข/พิมพ์ใบตรวจรับงานโครงการ (A4 Portrait) รองรับหัวข้อหลัก-ข้อย่อยซ้อน (`1.1.1`), แนบ/วางรูป `Ctrl+V` + วาดกรอบ, ดึง IP จาก Site พร้อมเพิ่มคอลัมน์เอง (`S/N`, `Location`), ใส่โลโก้และลายเซ็น, Pop-up ยืนยันก่อนลบ, บันทึก **Audit Log** ทุกการแก้ไข, และควบคุมสิทธิ์ราย Site ด้วย `canManageAcceptance` (ถ้าไม่มีสิทธิ์จะดูและปริ้น A4 ได้อย่างเดียว) ([docs/ACCEPTANCE_FORM.md](docs/ACCEPTANCE_FORM.md))

- **ระบบผู้ใช้งาน, สิทธิ์ (RBAC), สถานะออนไลน์เรียลไทม์, ความปลอดภัย และ Audit / API Logs**
  - รองรับ Role 5 ระดับ: `SUPER_ADMIN`, `SITE_ADMIN`, `NETWORK_ENGINEER`, `VIEWER`, `IP_VIEWER` พร้อมกำหนดสิทธิ์ราย Site แบบ **2 ฝั่ง (Master-Detail)** ไม่ต้องเลื่อนตารางแนวนอน ครอบคลุมทุกโมดูล (รวม **`Create Documents Project`**, **`View NAS`**, และ **`View Server`**) — โดย `VIEWER` / `IP_VIEWER` จะไม่เห็นเมนู **Project Documents** จนกว่า `SUPER_ADMIN` จะเปิดสิทธิ์ให้ราย Site รองรับ Bulk Assign และการบังคับสิทธิ์ฝั่ง UI + API
  - **Searchable Dropdown & Filter ทั้งระบบ (`SearchableSelect`):** ช่องเลือก Site, อุปกรณ์, Role, สถานะ และตัวกรองทุกโมดูลรองรับการพิมพ์ค้นหาแบบ Real-time พร้อมตัวนับจำนวนรายการและปุ่มล้างค่า
  - **Realtime User Presence (`/users`):** แสดงสถานะผู้ใช้กำลังใช้งาน **`ONLINE` (ไฟเขียวกระพริบ)** / **`OFFLINE`** แบบเรียลไทม์ พร้อมจำนวน Session ที่เปิดอยู่, เวลาใช้งานล่าสุด และ IP ล่าสุด
  - **Audit Logs แยกหมวด & API Traffic Monitor (`/audit-logs`):** จำแนกหมวดหมู่ Log (เข้าสู่ระบบ/สิทธิ์, สถานะอุปกรณ์ `ONLINE ↔ OFFLINE`, อุปกรณ์/IPAM/ผัง, รหัสผ่าน/เอกสาร/ซ่อมบำรุง, ผู้ใช้/ระบบ), กรองแยกตาม Site พร้อมสรุปรายละเอียด และแท็บ **API Traffic Logs** สำหรับ `SUPER_ADMIN` ดูการเรียก API แบบเรียลไทม์
  - รองรับการเพิ่มผู้ใช้งานจำนวนมากด้วยการ Import Excel / CSV และบังคับเปลี่ยนรหัสผ่านเมื่อเข้าสู่ระบบครั้งแรก (`First-Login Password Change`)
  - รองรับเปลี่ยนภาษาหน้าเว็บครบ **4 ภาษา** (`ไทย`, `English`, `中文`, `日本語`) ครอบคลุมทุกโมดูลหลัก, ธีมสีหลายรูปแบบ, ฟอนต์ **`Anuphan` + `JetBrains Mono`** แบบ Offline Bundled และ **หน้า Login พื้นหลังเคลื่อนไหว Smart Network Warehouse** (รถ AMR/RGV/SRM/SHU + AP Wi-Fi + Data Packets ลื่นทั้ง Desktop และ iPhone Safari)
  - เสริมความปลอดภัยระดับ Production ด้วย HttpOnly Cookie Authentication, การตรวจจับ Origin ป้องกัน CSRF, CSP/XSS Sanitization และการจำกัดขนาด/ชนิดไฟล์อัปโหลด

- **คู่มือเช็กอุปกรณ์เบื้องต้นสำหรับ IT Service (Device Check Runbook `/runbook`)**
  - คู่มือไล่เช็กปัญหา 4 ขั้นตอน (**ขั้นที่ 1:** แยกขอบเขต 10 วิ → **ขั้นที่ 2:** Ping 4 ด่าน → **ขั้นที่ 3:** แยกตามประเภทระบบ **SRM เครน**, **AMR รถ AGV**, **SHU รถ Shuttle**, **RGV รถบนราง**, **PLC Main**, **Access Point**, **AP Client/Bridge** → **ขั้นที่ 4:** แบบฟอร์มสร้าง Ticket ส่งต่อทีม Network)
  - มี **แผนภาพลำดับการเช็กแบบภาพเคลื่อนไหว (Animated Triage Map)** ที่คลิกทดสอบจุดเสียได้ (สลับได้ทั้งทิศ `Ping จากคอมฯ` และ `เดินดูหน้างาน`) พร้อม **รูปประกอบการแก้ไขเคสแบบภาพเคลื่อนไหวจำลองอุปกรณ์จริง** ซิงค์ 1-ต่อ-1 กับแผนภาพ, ภาพสีไฟ LED 4 สถานะ, ปุ่มเลือกตามอาการ, ดึง IP จริงใน Site + คัดลอกคำสั่ง `ping -n 5 <IP>`, และ **พิมพ์คู่มือ (A4)** ได้ตรงแถวทั้งโหมดสว่างและโหมดมืด
  - **แบบฟอร์มเช็ค 4 ด่าน & ส่งต่อทีม Network**: ปรับชื่อ 4 ด่านอัตโนมัติตามประเภทอุปกรณ์ที่เลือก, ดึง `IP / VLAN / Location` จากคลัง NIMS เข้า Ticket, เลือกลักษณะอาการ (`ดับสนิท` / `หลุดเป็นช่วงๆ` / `ช้า-ดีเลย์`), และวิเคราะห์จุดเสียอัตโนมัติพร้อมคัดลอกส่งต่อได้ในคลิกเดียว
  - Role `NETWORK_ENGINEER`, `SITE_ADMIN`, `SUPER_ADMIN` สามารถ **เพิ่ม / แก้ไข / ลบคู่มือ** และ **แนบภาพถ่ายหน้างานจริง** ผ่านหน้าเว็บได้ทันที (เก็บรวมอยู่ใน Backup/Restore อัตโนมัติ)

- **ระบบมอนิเตอร์สถานะอุปกรณ์แบบเรียลไทม์ (Site Ping Agents & Cross-Network Relay)**
  - ติดตั้ง Agent (`nims-agent.mjs`) ผ่านหน้า **Sites → Site Agents → + Add Site Agent** ได้ทั้งแบบ **LAN Direct** และ **Remote (Cross-Network)** พร้อมตัวดาวน์โหลด 1-Click Installer ทั้งฝั่ง Agent และฝั่ง Relay Bridge
  - Ping อุปกรณ์ภายในแต่ละ Site อัตโนมัติ พร้อมแสดงไฟ LED กระพริบ Up/Down, Latency (`ms`), แสงวิ่งบนสาย Link Cable ในหน้า Network Diagram, จุดสถานะบนหน้า IPAM และรีเซ็ตสถานะ Ping ค้างอัตโนมัติเมื่อหยุด/ลบ Agent
  - สำหรับ **Site คนละวงเน็ต (Cross-Network)** ใช้ **Notebook Bridge (`agent/relay/nims-relay-bridge.mjs`) + Cloudflare Workers & D1 Relay** สำหรับกรณี Server ออกเน็ตไม่ได้และไม่ต้องการเปิด Port Firewall
  - ดูผังสถาปัตยกรรม, Flow การทำงานทั้งหมด, ตารางสิทธิ์ RBAC และตัวเลขการรองรับ (Capacity) ได้ที่ [docs/PRESENTATION_FLOW.md](docs/PRESENTATION_FLOW.md)

- **ระบบมอนิเตอร์ Server / ESXi / VM แบบเรียลไทม์ (Resource Monitor `/server-monitor`)**
  - ติดตาม **`CPU Utilization`**, **`RAM Usage`**, **`Disk Free Space / Datastores`** และ **`Network Adapter (%)`** แบบ **Real-time LIVE** (รีเฟรชหน้าจอได้ทุก `2` / `3` / `5` / `10` วินาที, ปรับรอบดึงข้อมูลรายเครื่องได้ตั้งแต่ `2 วินาที – 30 นาที` และดูกราฟ Real-time AreaChart)
  - รองรับ Multi-Platform: **Windows Server / VM** (PowerShell + Service พื้นหลัง `.bat`), **Linux Server / VM** (Bash + `systemd` พร้อมดึงค่า **Network Adapters RX/TX/Speed** จาก `/sys/class/net/*`), **VMware ESXi Host** (PowerCLI), และ **Local Self-Monitoring** (เครื่อง NIMS เอง)
  - แท็บ **Log สถานะ Server (CPU/RAM/Disk/NIC)** กรองตามเครื่อง / สถานะ (`HEALTHY`, `WARNING`, `CRITICAL`) / ช่วงเวลา (`15m`, `1h`, `24h`, `7d`) พร้อมส่งออก **CSV**
  - ตั้งเกณฑ์แจ้งเตือน (`Warning` / `Critical`, Duration, Cooldown) ทั้งแบบ **ค่ากลาง** และ **ตั้งเกณฑ์เฉพาะเครื่อง (Per-Host Custom Thresholds)** พร้อมป้าย **`เกณฑ์เฉพาะเครื่อง`** บนการ์ด, สีหลอดตรงตามเกณฑ์จริง (`<% AND <GB` สำหรับ Disk), และบันทึก **Audit Log** พร้อมรายละเอียดทุกครั้งที่มีการแก้ไข
  - ส่ง Alert อัตโนมัติแบบรวมรอบ **60 วินาที (Alert Batching)** เข้า **Telegram Bot**, **Discord Webhook**, **LINE Messaging API** และ **Email (SMTP)** รูปแบบ **Responsive HTML** (รองรับหลายผู้รับ, Port `25`, STARTTLS `587`, SSL/TLS `465`, แสดงพื้นที่ `ทั้งหมด / ใช้ไป / ว่างเหลือ` พร้อมปุ่มทดสอบส่งทุกช่องทาง)

- **ระบบตรวจสอบ Backup NAS (NAS Backup Security Monitor — NBSM `/nas-monitor`)**
  - **ทำงานแบบ 100% Offline & Read-Only:** ห้ามใช้บัญชี `root`/`admin`, ไม่มีสิทธิ์แก้ไข/ลบไฟล์ Backup หรือ Snapshot บนตัว NAS และเข้ารหัสข้อมูลบัญชี Read-Only ด้วย **AES-256-GCM** พร้อมเชื่อมต่อ SMB/UNC Share (`\\IP\share`) อัตโนมัติผ่าน `net use` เมื่อเข้าถึงจาก Windows Server
  - **ติดตามงาน Backup (Server → NAS / NAS → NAS):** สแกนโฟลเดอร์ปลายทางบน NAS, กรองชื่อไฟล์ด้วย Wildcard (`ERP_*`, `*.zip`, `.txt`), แกะวันเวลาจากชื่อไฟล์อัตโนมัติ, แสดงรายชื่อไฟล์ล่าสุดที่พบ และตั้งรอบเวลาเช็กอัตโนมัติราย Job ได้ทั้งแบบ **ความถี่ (ทุก 5 นาที – 24 ชั่วโมง)** หรือ **เวลาประจำวัน (กี่โมง)**
  - **สุขภาพ Storage & ตัวดูโฟลเดอร์ (Folder Explorer):** ดึงความจุจริง (Total / Used / Free / %) จาก SMB Share ผ่าน `fs.statfsSync` พร้อมเกณฑ์แจ้งเตือน 70% / 80% / 90%, อัปเดตค่า RAID/SMART/อุณหภูมิดิสก์, เปิดดูโฟลเดอร์ย่อยพร้อมวันที่แก้ไขล่าสุด และตรวจสอบความสมบูรณ์ของไฟล์ด้วย **SHA-256**
  - **รายงาน Offline & การแจ้งเตือน:** ออกรายงานรายวัน/รายสัปดาห์/รายเดือน/ความล้มเหลว/Storage/ความปลอดภัย/SHA-256 ในรูปแบบ **PDF, CSV, Excel (`.xlsx`)** แบบ Offline 100% พร้อมบันทึก Audit Log ทุกการเปลี่ยนแปลง

- **ตั้งค่าระบบ สำรองและกู้คืนข้อมูล (System Settings, Backup & Retention `/settings`)**
  - สร้างไฟล์สำรองแบบ ZIP (เลือกได้ทั้ง **Full Backup: MongoDB + Storage Files** หรือ **Database Only** พร้อมระบุ **Notes** ครอบคลุมข้อมูล **Server Monitor** และ **NAS Monitor** ครบทุกตาราง) และมี SHA-256 Manifest ทั้งแบบกดสำรองเองและตั้งเวลาอัตโนมัติ (รายวัน/รายสัปดาห์/รายเดือน)
  - รองรับ **ลบ Backup ย้อนหลังรายไฟล์**, **ตั้ง Retention Policy (`backupRetentionCount` / `auditRetentionDays`) + กด Prune เคลียร์อัตโนมัติ**, และแสดงสถานะ **MongoDB Replica Set (`rs0`)**, พื้นที่ใช้งานจริง และพื้นที่ว่างดิสก์ (`Disk Free Space`) แบบเรียลไทม์

- **คู่มือเช็กอุปกรณ์หน้างาน 1 ขั้นตอน (IT Service Runbook `/runbook`)**
  - ปรับเป็น **6 จุดหลัก ASRS** (`WMS → WCS → Switch / Main PLC → AP → Edge AP → Edge PLC`) แยกปุ่ม **`SRM`**, **`AMR (AGV)`**, **`RGV`**, **`SHU (Shuttle)`**, **`CVY / Lift (LAN ตรง)`** ชัดเจน พร้อมคลิกซิงก์ 2 ทางกับ **ผังลำดับการเช็ก** และ **ภาพจำลอง 3D Warehouse (`Three.js`) / 2D SVG** (แสดง AP 3 ตัว + คลื่น Wi-Fi Roaming + โมเดลรถ/ราง/บาร์โค้ดแยกตามอุปกรณ์)
  - ดึง **IP จริงทุกเครื่องใน Site** พร้อมตัวเลขรวม, ปุ่มคัดลอกคำสั่ง Ping และกางดู **ผังเครือข่าย (Diagrams)** แบบ Inline ได้ทันที (รองรับทั้ง `Web Editor` Read-Only, `PDF`, `VSDX`, `DRAWIO`, และรูปภาพ)

- **การจัดการคลังอุปกรณ์แบบกลุ่ม, แจ้งเตือน & Hybrid Login**
  - **Bulk Edit Inventory:** ติ๊กเลือกหลายอุปกรณ์เพื่อแก้ **Type**, **Status**, **VLAN** (กำหนดหรือล้างค่า) และลบพร้อมกันได้ในคลิกเดียว พร้อมแถบค้นหารวมทั่วระบบ (รวม Server Monitor & NAS Monitor)
  - **กระดิ่งแจ้งเตือน (Notification Center):** รวมแจ้งเตือนทั้งหมดข้างปุ่มเปลี่ยนภาษาตามสิทธิ์ RBAC ของผู้ใช้ พร้อมเวลาไทย/พ.ศ. (`HH:mm:ss DD-MM-YYYY`)
  - **Hybrid Data Center Login (`EXTERNAL_AUTH_URL`):** รองรับล็อกอินด้วยบัญชี Data Center (เช่น `POST /Account/Login`) พร้อมสร้าง User ใหม่เป็น **`IP_VIEWER`** ให้เห็นทุก Site อัตโนมัติ (รวม Site ใหม่ที่ Admin สร้างเพิ่มภายหลัง) และยังคงใช้บัญชี Local สำรองได้ตามปกติ
  - **เข้าใช้งานจากภายนอกผ่าน Cloud VPS (Outbound Reverse Tunnel + IIS SSL):** รองรับเปิดท่อ **`chisel` (`wss://:443` / `:58434`)** จากเครื่อง Production ออกไปหา **Cloud VPS (IIS + ARR + URL Rewrite + SSL)** โดย **ไม่ต้องเปิด Port / ไม่ต้องแก้ Firewall ลูกค้า**, ข้อมูล MongoDB/ไฟล์อยู่บนเครื่อง Production 100%, และ Login/RBAC ทำงานเหมือนวง LAN ทุกประการ

---

## โครงสร้างโปรเจกต์

- `backend/` — Node.js + Express + TypeScript + Prisma ORM + MongoDB REST API (พอร์ต `4000`)
- `frontend/` — Next.js App Router + React + TypeScript + Tailwind CSS + React Flow (พอร์ต `3000`)
- `agent/` — Site Ping Agent แบบ Zero-Dependency ([agent/README.md](agent/README.md)) และชุด Cloudflare Workers + D1 Relay Bridge ([agent/relay/README.md](agent/relay/README.md))
- `scripts/` — สคริปต์จัดการระบบและ Production:
  - `run-nims.mjs` — รันระบบด้วย Node.js โดยตรง (ไม่ต้องใช้ Docker)
  - `deploy-windows-server.ps1` — ติดตั้งและสร้าง Windows Scheduled Task `"NIMS Production Server"` สำหรับ Production
  - `harden-windows-lan.ps1` / `harden-lan.bat` — ตั้งค่า Firewall/NTFS ACL/TLS/CORS สำหรับ LAN Production และรองรับ Proxy (`Caddyfile.lan.example`)
- `start-nims.ps1` / `start-nims.bat` — สคริปต์เปิดใช้งานด่วนบน Windows
- `docs/` — เอกสารเพิ่มเติม: [ACCEPTANCE_FORM.md](docs/ACCEPTANCE_FORM.md) *(คู่มือ Create Documents Project & Acceptance Form)*, [PRESENTATION_FLOW.md](docs/PRESENTATION_FLOW.md) *(ผังสถาปัตยกรรม, Flow การทำงาน & Capacity สำหรับนำเสนอ)*, [ARCHITECTURE.md](docs/ARCHITECTURE.md), [INSTALLATION.md](docs/INSTALLATION.md), [BACKUP_RESTORE.md](docs/BACKUP_RESTORE.md), [API.md](docs/API.md)
- `docker-compose.yml` — สำหรับรันด้วย Docker Compose (MongoDB 7 + Backend + Frontend)
- `.env.example` — เทมเพลตการตั้งค่า Environment

---

## การติดตั้งและเริ่มต้นใช้งาน (Node.js + MongoDB ไม่ต้องใช้ Docker)

1. ติดตั้ง **MongoDB Community Server** และเปิดโหมด Single-Node Replica Set (`rs0`) ในไฟล์ `mongod.cfg` *(จำเป็นสำหรับ Prisma ORM บน MongoDB)*:
   - เพิ่มค่า `replication: { replSetName: "rs0" }` ใน `mongod.cfg` แล้ว Restart Service `MongoDB`
2. ติดตั้ง Dependencies, สร้างไฟล์ `.env`, ตั้งค่า Replica Set (`rs0`), Push Schema และ Seed ข้อมูลตั้งต้น:
   ```bash
   npm run install:all
   npm run setup:db
   ```
3. รันระบบในโหมดพัฒนา (Development):
   ```bash
   npm run dev
   ```
   หรือ Build และรันในโหมดใช้งานจริง (Production):
   ```bash
   npm run build
   npm start
   ```
4. เปิดเบราว์เซอร์ไปที่ `http://localhost:3000/setup` เพื่อสร้างบัญชี **Super Admin** คนแรกอย่างปลอดภัย
5. รันชุดทดสอบ Backend (Unit & Integration Tests):
   ```bash
   npm test
   ```

---

## การติดตั้งบน Windows Server และการอัปเดตแพตช์ (Production & Patch Upgrade)

### 0. โมดูลตรวจสอบ Backup NAS (NBSM — 100% Offline & Read-Only)
- **คิว/งาน Backup (Server → NAS):** สแกนโฟลเดอร์ปลายทางบน NAS แบบ Read-Only (เช่น `\\191.20.110.14\test-read`), กรองชื่อไฟล์ (Wildcard เช่น `ERP_*` / `*.zip`), แกะวันเวลาจากชื่อไฟล์ และตั้งรอบเช็กอัตโนมัติได้ราย Job (ทุก 5 นาที – 24 ชั่วโมง)
- **สุขภาพ Storage & ตัวดูโฟลเดอร์:** ดึงความจุจริง (Total / Used / Free / %) จาก SMB/UNC Share, เปิดดูโฟลเดอร์ย่อยพร้อมวันที่แก้ไขล่าสุด และตรวจสอบความสมบูรณ์ของไฟล์ด้วย SHA-256
- **รายงาน & สิทธิ์การเข้าถึง (RBAC):** ออกรายงาน PDF / CSV / Excel แบบ Offline และกำหนดสิทธิ์ราย User/Site ด้วยช่อง **`View NAS`** ในหน้าผู้ใช้งานและสิทธิ์ (RBAC)

### 1. ติดตั้ง Production Server ครั้งแรก (Windows Startup Task)
```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\deploy-windows-server.ps1 -InstallStartupTask -OpenFirewall
```
*(หากต้องการ Lock Firewall / NTFS Permissions / TLS Proxy บนวง LAN เพิ่มเติม ให้รัน `scripts\harden-windows-lan.ps1` ตามด้วย)*

### 2. อัปเดตแพตช์ลง Server จริง (`C:\nims-production-offline`)
นำไฟล์ `nims-production-patch.zip` ไปวางไว้ที่ `C:\nims-production-patch.zip` บน Server จากนั้นเปิด **Windows PowerShell (Run as Administrator)** แล้วรัน:
```powershell
$wd = "C:\nims-production-offline"
Stop-ScheduledTask -TaskName "NIMS Production Server" -ErrorAction SilentlyContinue
Stop-ScheduledTask -TaskName "NIMS HTTPS Proxy" -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like "*nims*" -or $_.CommandLine -like "*next*" -or $_.CommandLine -like "*dist/index.js*" -or $_.CommandLine -like "*dist\index.js*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 2
Remove-Item (Join-Path $wd "frontend\.next") -Recurse -Force -ErrorAction SilentlyContinue
Remove-Item (Join-Path $wd "backend\dist") -Recurse -Force -ErrorAction SilentlyContinue
Expand-Archive -Path "C:\nims-production-patch.zip" -DestinationPath $wd -Force
Push-Location $wd; npm run setup:db; Pop-Location
Start-ScheduledTask -TaskName "NIMS Production Server"
Start-ScheduledTask -TaskName "NIMS HTTPS Proxy"
Start-Sleep -Seconds 4
Get-NetTCPConnection -LocalPort 3000,3001,4000 -State Listen -ErrorAction SilentlyContinue | Select-Object LocalAddress, LocalPort, State, OwningProcess
```
*(คำสั่งนี้จะเก็บ `.env`, `node_modules`, `data/` และฐานข้อมูลเดิมบน Server ไว้ครบ จากนั้นกด `Ctrl+F5` บนเบราว์เซอร์หลังพอร์ต `3000`, `3001`, `4000` แสดงสถานะ `Listen`)*

### 3. สรุปการอัปเดตเวอร์ชัน `v1.5.1`
- **Creator / Uploader Attribution (เฉพาะ `NETWORK_ENGINEER` ขึ้นไป):** แสดงชื่อผู้สร้าง/ผู้อัปโหลด (`Uploaded by` / `Created by`) ในหน้า **Network Diagrams**, **Project Documents** (รวม **Acceptance Documents**), **Device Inventory**, **Access & Vault** และ **IP Management (Subnets / Used IPs)** โดยซ่อนข้อมูลดังกล่าวจาก `VIEWER` และ `IP_VIEWER` ทั้งฝั่ง Backend API และ UI
- **Linux Server Monitor Agent (`/proc/stat` Fix):** เปลี่ยนวิธีคำนวณ CPU ในสคริปต์ Agent Linux จาก `top -bn1` เป็นการอ่าน `/proc/stat` ก่อน-หลัง `sleep 1` แก้ปัญหาค่า CPU โดด `100%` เมื่อเครื่อง Idle
- **Branded Favicon & Mobile Notification Bell:** เพิ่มไอคอน NIMS NOC (`icon.svg`) บนแท็บเบราว์เซอร์ และปรับตำแหน่งกล่อง Notification Bell บนหน้าจอมือถือให้ไม่ล้นจอ

---

## ผู้พัฒนาและลิขสิทธิ์ (Author & License)

- **Developed & Maintained by:** AUTOMOTIONWORKS
- **Copyright & License:** © 2026 AUTOMOTIONWORKS. All Rights Reserved. กรุณาดูรายละเอียดในไฟล์ [LICENSE](LICENSE)
