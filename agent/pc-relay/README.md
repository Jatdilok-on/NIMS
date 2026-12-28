# NIMS PC Relay Server (SQLite Zero-Install / MongoDB)

ใช้แทน Cloudflare Worker + D1 สำหรับกรณีที่ต้องการตั้ง **PC / VPS ที่มีอินเทอร์เน็ต** เป็นตัวกลางรับ-ส่งผล Ping จาก Site Agent หลายสาขา

## 1. สิ่งที่ต้องมีบน PC Relay
- **Node.js 22.5+ (แนะนำ Node 24 LTS):** ใช้ `node:sqlite` ในตัว — **ไม่ต้องลง MongoDB, ไม่ต้องลง SQLite, ไม่ต้อง `npm install`** (สร้างไฟล์ `relay.db` ให้อัตโนมัติ; ถ้ารันบน Node 18/20 จะสลับเป็น `relay-store.json` ให้อัตโนมัติ)
- **HTTPS (พอร์ต `443`):** ใช้ **Caddy** / **IIS** + Port Forward `443` ใน Router (หรือใช้ **Cloudflare Tunnel (`cloudflared`)** ถ้าไม่อยากเปิดพอร์ตใน Router เลย)

## 2. วิธีรัน (ไม่ต้อง `npm install` เมื่อใช้ SQLite)
```powershell
cd agent\pc-relay
copy .env.example .env
# แก้ BRIDGE_SECRET ใน .env ให้ตรงกับฝั่ง NIMS Relay Bridge
node server.mjs
```

*(ถ้าอยากใช้ MongoDB ให้แก้ `STORAGE_MODE=mongodb` ใน `.env` แล้วรัน `npm install` ก่อน)*
