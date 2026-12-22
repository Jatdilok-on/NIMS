# คู่มือระบบ Create Documents Project (Acceptance Form)

ระบบสร้าง **ใบตรวจรับงานโครงการ (IT Equipments & Software Acceptance)** บนหน้าเว็บ `/documents` เพื่อกรอกข้อมูลหน้างาน แนบรูปภาพ วาดกรอบกำกับ ดึงตาราง IP Address และพิมพ์เป็นเอกสาร A4 ส่งมอบลูกค้าได้ทันที

---

## 1. ความสามารถหลัก

- **หัวข้อและข้อย่อยซ้อนหลายระดับ:** เพิ่ม/ลบหัวข้อหลัก (`1, 2, 3...`), ข้อย่อย (`1.1, 1.2...`), และข้อย่อยซ้อน (`1.1.1, 1.1.2...`) พร้อมตั้งสถานะ `ผ่าน / ไม่ผ่าน / N/A` และหมายเหตุ
- **แนบรูปภาพ & วาดกรอบกำกับ (Image Annotator):**
  - อัปโหลดรูปภาพหรือกดคลิกในช่องข้อย่อยแล้ว **`Ctrl+V`** วางรูปจาก Clipboard ได้ทันที
  - วาดกรอบสี่เหลี่ยมสีแดง, เส้นชี้, และป้ายข้อความบนรูปภาพก่อนแนบ
  - ย่อขนาดรูปฝั่งเบราว์เซอร์อัตโนมัติ (`1280px` สำหรับรูปงาน, `900px` PNG สำหรับลายเซ็น)
- **ตาราง IP Address List แบบยืดหยุ่น:**
  - ปุ่ม **`ดึง IP จาก Site`** ดึงอุปกรณ์และ IP จริงของ Site เข้าตารางอัตโนมัติ หรือกด **`+ เพิ่มแถว`** กรอกเอง
  - ช่องมาตรฐาน 3 ช่อง (`Name`, `Model`, `IP`) พร้อมช่อง **`+ เพิ่มหัวข้อ`** เพื่อเพิ่มคอลัมน์เองได้ไม่จำกัด (เช่น `S/N`, `Location`, `Description`)
- **ลายเซ็นและโลโก้ลูกค้า:**
  - อัปโหลดโลโก้ลูกค้าและรูปลายเซ็นผู้ปฏิบัติงาน/ผู้ส่งมอบ/ผู้ตรวจรับ พร้อมวางตำแหน่งบนเส้นประ (`ลงชื่อ: ..........`) อย่างคมชัด
- **ตัวอย่างก่อนปริ้น & ส่งออก PDF (A4 Portrait):**
  - จัดหน้า A4 อัตโนมัติ แยกหน้าตามหัวข้อหลัก ตาราง IP แบ่งหน้าละ 22 แถว และรูปภาพจัดวางหน้าละ 2 รูป

---

## 2. การจัดเก็บข้อมูล (MongoDB)

ข้อมูลทั้งหมดของเอกสารตรวจรับจะถูกบันทึกไว้ใน MongoDB Collection **`acceptance_documents`** (`backend/prisma/schema.prisma`):

- **ฟิลด์หลัก:** `siteId`, `title`, `documentNo`, `customerName`, `projectOwner`, `acceptanceDate`, `handedOverBy`, `proposalRef`, `createdById`, `createdByName`
- **`payloadJson` (JSON):** เก็บก้อนข้อมูลทั้งหมดของเอกสาร ได้แก่:
  - `topics` (หัวข้อหลัก-ข้อย่อย และผลตรวจรับ)
  - `photoEntries` (รูปภาพ Base64 Data URL + คำอธิบายใต้ภาพ)
  - `ipRows` และ `ipExtraColumns` (รายการ IP และคอลัมน์ที่เพิ่มเอง)
  - `additionalNotes`, `recommendations`, `customerLogoDataUrl`
  - `amwSigners`, `customerSigners` (รายชื่อและรูปลายเซ็น Base64 PNG)
- **Backup & Restore:** `acceptance_documents` ถูกรวมไว้ในระบบ Full Backup / Database Backup และ Restore อัตโนมัติ

---

## 3. สิทธิ์การใช้งาน (RBAC) และ Audit Log

- **สิทธิ์ราย Site (`canManageAcceptance`):**
  - กำหนดได้ในหน้า **Users & RBAC → Site Permissions** ใต้หมวด **Documents & Projects → `Create Documents Project`**
  - ผู้ใช้ที่มีสิทธิ์ `canManageAcceptance`: เห็นปุ่ม **Create Documents Project**, แก้ไข, และลบเอกสารตรวจรับใน Site นั้นได้
  - ผู้ใช้ที่ไม่มีสิทธิ์ `canManageAcceptance`: ปุ่ม **Create Documents Project** และปุ่มลบจะถูกซ่อน และเมื่อกดเปิดเอกสารจะเข้าสู่โหมด **ดู / ปริ้นอย่างเดียว (Read-Only A4 Preview)**
  - ฝั่ง Backend บังคับตรวจ `hasSitePermission(..., 'canManageAcceptance')` บน `POST`, `PUT`, `DELETE /api/documents/acceptance`
- **Audit Log (`/audit-logs` → Vault & Docs):**
  - บันทึกทุกการสร้าง (`CREATE_ACCEPTANCE_DOCUMENT`), แก้ไข (`UPDATE_ACCEPTANCE_DOCUMENT` พร้อมระบุหัวข้อที่เปลี่ยนและจำนวนหัวข้อ/รูป/IP), และลบ (`DELETE_ACCEPTANCE_DOCUMENT`)
