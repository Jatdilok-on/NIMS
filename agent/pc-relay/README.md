# NIMS PC Relay Server (Node.js + MongoDB)

ใช้แทน Cloudflare Worker + D1 สำหรับกรณีที่ต้องการตั้ง **PC / VPS ที่มีอินเทอร์เน็ต** เป็นตัวกลางรับ-ส่งผล Ping จาก Site Agent หลายสาขา

## 1. สิ่งที่ต้องมีบน PC Relay
1. **Node.js 18+** และ **MongoDB** (รันที่ `127.0.0.1:27017`)
2. **HTTPS Reverse Proxy (Caddy หรือ IIS):** รับพอร์ต `443` (`https://relay.yourdomain.com`) แล้วส่งต่อเข้ามาที่ `http://127.0.0.1:4100`

## 2. วิธีติดตั้งและรัน
```powershell
cd agent\pc-relay
npm install
copy .env.example .env
# แก้ BRIDGE_SECRET ใน .env ให้ตรงกับฝั่ง NIMS Relay Bridge
npm start
```

## 3. วิธีใช้งานร่วมกับ NIMS
- ในหน้าเว็บ NIMS → **Sites → Site Agents → + Add Site Agent → โหมด Remote**
- ช่อง **Relay URL:** ใส่ URL ของ PC Relay (เช่น `https://relay.yourdomain.com`) แทน URL ของ Cloudflare
- ฝั่ง `nims-relay-bridge.mjs` ใส่ `RELAY_URL=https://relay.yourdomain.com` และ `BRIDGE_SECRET` ให้ตรงกัน — ใช้ได้เลยทันทีโดยไม่ต้องแก้โค้ด NIMS
