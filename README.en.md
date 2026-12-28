> 🌐 **Language:** [🇹🇭 ภาษาไทย](README.md) | **🇺🇸 English** | **Version:** `v1.5.1`

# NIMS – Network Infrastructure Management System

An on-premise web application for centralized multi-site network infrastructure management covering Network Diagrams, IP Address Management (IPAM), Device Inventory, AES-256-GCM Credentials Vault, Project Documents, Maintenance History, Role-Based Access Control (RBAC), and Audit Logs.

---

## Key Capabilities

- **Multi-Site Organization Management**
  - Manage unlimited sites with per-site RBAC permissions and an 8-tab Workspace per site (Overview, Diagrams, Device Inventory, IPAM, Access & Vault, Documents, Maintenance History, Site Settings).
  - Quick View modal for site details, Google Maps link, and VPN / credentials summary.

- **NOC Dashboard & Analytics**
  - Organization-wide or site-filtered KPIs (total sites, devices, diagrams, documents, and breakdown across **17 device categories**).
  - Live device status (`ONLINE`, `OFFLINE`, `MAINTENANCE`, `UNKNOWN`), bar/donut charts, monthly growth trends, and scoped Recent Activity (all logs visible to `SUPER_ADMIN`).

- **Device Inventory & Import/Export**
  - Supports **17 device types**: `SWITCH`, `ACCESS_POINT`, `AP_CLIENT`, `WLC`, `SERVER`, `PLC`, `ESXI`, `VM`, `NAS`, `UPS`, `IP_CAM`, `PC`, `NVR`, `TV`, `PRINTER`, `BARCODE`, `HANDHELD` (including import aliases such as `PDA`, `HHT`, `Hardheld`).
  - Per-site duplicate IP & MAC detection plus Global Search.
  - Excel / CSV import (supports Thai UTF-8 and Windows-874/TIS-620 CSV encoding), multi-category import in a single file, and auto-detected target site by column or filename.
  - Single-page listing with Bulk Edit / Bulk Delete and export to `.xlsx`, `.csv`, and `.pdf`.

- **IP Address Management (IPAM)**
  - Manage VLANs and Subnets with automatic CIDR Mask, Network, Broadcast, and Usable IP Range calculations plus an interactive IP Grid.
  - Real-time Site Agent status badges directly on IP tables (`ONLINE` blinking green, `OFFLINE` solid red, `MAINTENANCE`, `UNKNOWN`) with CSV/Excel/PDF export.
  - Automatic inventory IP mapping into subnets, unassigned-IP detection, Auto-Create `/24` Subnets & Sync, and inline `Edit Subnet`.

- **Network Diagram Engine**
  - Upload and preview `PNG`, `JPG`, `SVG`, multi-page `PDF`, `.drawio`, `.xml`, and Visio `.vsdx` (server-side SVG conversion), with version history and rollback.
  - Built-in interactive diagram editor (`@xyflow/react`) to place real inventory devices or standard shapes, draw LAN/Fiber/Wireless links with port/VLAN/speed metadata, pin floor plan backgrounds, auto-route orthogonal cables, sync status live with inventory, and export full-bounds high-resolution `PNG` (excluding MiniMap/Controls), `.drawio`, or `.json`.

- **Credentials Vault (Access Management)**
  - Encrypts usernames and passwords with **AES-256-GCM** using a separate `CREDENTIALS_ENCRYPTION_KEY`, logs every reveal/copy event, supports Copy All & HTTP LAN clipboard fallback, and enforces `403` restrictions on `IP_VIEWER` at the backend.

- **Project Documents & Maintenance History**
  - Categorized document storage with file versioning and downloads, alongside maintenance/firmware upgrade logs.

- **Users, RBAC, Realtime User Presence, Security & Audit / API Logs**
  - 5 role levels (`SUPER_ADMIN`, `SITE_ADMIN`, `NETWORK_ENGINEER`, `VIEWER`, `IP_VIEWER`) with per-site module permissions (including **`View NAS`** / `canViewNasMonitor` and **`View Server`** / `canViewServerMonitor`) and Bulk Assign enforced across UI and API.
  - **System-Wide Searchable Dropdowns & Filters (`SearchableSelect`):** Site pickers, device selectors, role/status filters, and modal selectors across all modules support live keyword search, match counts, and one-click clear.
  - **Realtime User Presence (`/users`):** Live **`ONLINE` (blinking green)** / **`OFFLINE`** indicators per user with active session count, last active timestamp, and last known IP.
  - **Categorized Audit Logs & API Traffic Monitor (`/audit-logs`):** Category split tabs (Auth/RBAC, Device `ONLINE ↔ OFFLINE` transitions, Inventory/IPAM/Diagrams, Vault/Docs/Maint, Users/Sites/System), site filtering, readable event details, and a **Super Admin-only API Traffic Monitor** inspecting live `/api/*` requests with method/status filters and secret redaction.
  - Bulk user import via Excel/CSV and forced first-login password change.
  - Complete **4-language UI** (`ไทย`, `English`, `中文`, `日本語`), multiple color themes, and offline-bundled **`Anuphan` + `JetBrains Mono`** fonts (zero external internet needed on LAN servers).
  - Production-hardened with HttpOnly Cookie Auth, CSRF Origin Validation, CSP/XSS Sanitization, and upload size/MIME validation.

- **IT Service Device Check Runbook (`/runbook`)**
  - Guided 4-step first-line troubleshooting SOP (**Step 1:** 10s Scope Isolation → **Step 2:** 4-Stage Sequential Ping → **Step 3:** Per-system guides for **SRM Cranes**, **AMR Vehicles**, **SHU Shuttles**, **RGV Rail Cars**, **PLC Main**, **Access Points**, **AP Clients/Bridges** → **Step 4:** Escalation Ticket Builder).
  - Includes an **animated clickable triage flow diagram** (switchable between `Ping Order: Source → End` and `Floor Check: Unit → Switch`) paired with **realistic animated hardware case illustrations** synchronized 1-to-1 with each stage, LED field cheat sheet, quick symptom selector, live site device IP lookup with 1-click `ping -n 5 <IP>` copy, and clean A4 printing across light & dark themes.
  - **4-Stage Escalation Ticket Builder**: dynamically adapts stage labels to the selected equipment guide, auto-populates `IP / VLAN / Location`, supports symptom patterns (`Hard Down`, `Flapping`, `High Latency`), provides smart isolation even when stages are skipped, and copies a structured summary in 1 click.
  - `NETWORK_ENGINEER`, `SITE_ADMIN`, and `SUPER_ADMIN` can easily **Add / Edit / Delete guides** and **attach field reference photos** directly from the UI (automatically backed up with `storage/`).

- **Real-Time Monitoring (Site Ping Agents & Cross-Network Relay)**
  - Deploy `nims-agent.mjs` via **Sites → Site Agents → + Add Site Agent** in either **LAN Direct** or **Remote (Cross-Network)** mode with 1-Click installers for both the Probe Agent and Step 1 Relay Bridge.
  - Automatically pings devices per site with live Up/Down LEDs, latency (`ms`), animated diagram link cables, IPAM live indicators, and automatic stale-ping reset when an agent is stopped or deleted.
  - Supports **Cross-Network** deployments using **Notebook Bridge (`agent/relay/nims-relay-bridge.mjs`) + Cloudflare Workers & D1 Relay** for air-gapped servers without opening inbound firewall ports.
  - See architecture diagrams, flows, RBAC matrix, and capacity specs in [docs/PRESENTATION_FLOW.en.md](docs/PRESENTATION_FLOW.en.md).

- **Server / ESXi / VM Resource Monitor (`/server-monitor`)**
  - Real-time **LIVE** tracking of **CPU Utilization**, **RAM Usage**, **Disk Free Space / Datastores**, and **Network Adapter (%)** with configurable screen refresh (`2s` / `3s` / `5s` / `10s`), per-host poll intervals (`2s – 30m`), and live AreaCharts.
  - Multi-platform collectors: **Windows Server / VM** (PowerShell + background `.bat` service), **Linux Server / VM** (Bash + `systemd`), **VMware ESXi Host** (PowerCLI), and **Local Self-Monitoring**.
  - **Server Telemetry Logs** tab with host, health (`HEALTHY`, `WARNING`, `CRITICAL`), and time-window filters (`15m`, `1h`, `24h`, `7d`) plus **CSV export**.
  - Configurable `Warning` / `Critical` thresholds (global defaults + **per-host custom threshold overrides** with `Custom Alert` card badges, threshold-aligned Disk/CPU/RAM bars, `<% AND <GB` disk evaluation, and detailed **Audit Logs** on every change).
  - Multi-channel **60-second batched alerting** via **Telegram Bot**, **Discord Webhook**, **LINE Messaging API**, and **Responsive HTML Email (SMTP)** (multi-recipient support, Port `25`, STARTTLS `587`, SSL/TLS `465`, `Total / Used / Free` formatting, and per-channel test buttons).

- **NAS Backup Security Monitor (NBSM `/nas-monitor`)**
  - **100% Offline & Read-Only Architecture:** Rejects `root`/`admin` accounts, never deletes/modifies backup files or snapshots on the NAS, encrypts read-only credentials with **AES-256-GCM**, and automatically authenticates Windows SMB/UNC shares (`\\IP\share`) via `net use` when running under Scheduled Tasks.
  - **Backup Job Monitoring (Server → NAS / NAS → NAS):** Scans destination NAS shares, filters filenames by wildcard pattern (`ERP_*`, `*.zip`, `.txt`), extracts date/time from filenames, displays matched files, and supports per-job check schedules (**Interval**: 5 min – 24 hours, or **Daily Time**: `HH:mm`).
  - **Storage Health & Folder Explorer:** Reads real SMB share capacity (`fs.statfsSync`) with configurable 70% / 80% / 90% thresholds, tracks RAID/SMART/disk temperature, browses subfolders with modified timestamps, and runs bounded read-only **SHA-256** integrity checks.
  - **Offline Reports & Alerts:** Generates Daily/Weekly/Monthly/Failure/Storage/Incident/Integrity reports in **PDF, CSV, and Excel (`.xlsx`)** 100% offline with full Audit Log recording.

- **System Settings, Backup & Retention (`/settings`)**
  - Portable `.zip` backups supporting **Full Backup (MongoDB + Storage Files)** or **Database Only** (including all **Server Monitor** and **NAS Monitor** tables) with optional **notes** and a SHA-256 manifest, for both manual and scheduled jobs (daily/weekly/monthly).
  - Supports **manual backup deletion**, **configurable retention policies (`backupRetentionCount` / `auditRetentionDays`) + one-click Prune**, and live **MongoDB Replica Set (`rs0`)**, storage usage, and **disk free space** telemetry.

- **1-Step Field Troubleshooting Runbook (`/runbook`)**
  - Streamlined **ASRS 6-Point Check** (`WMS → WCS → Switch / Main PLC → AP → Edge AP → Edge PLC`) with 2-way interactive sync to **Flow Diagrams** and upgraded **3D Isometric Canvas / 2D SVG** simulations (3 APs, animated Wi-Fi waves, soft shadows & neon glow).
  - Fetches **all Site Device IPs** with live device count badge, 1-click Ping copy, and **inline Site Diagram preview** (`Web Editor` read-only, `PDF`, `VSDX`, `DRAWIO`, and images) without leaving the Runbook.

- **Bulk Inventory Editing, Notification Center & Hybrid External Login**
  - **Bulk Inventory Actions:** Multi-select devices to bulk-update **Type**, **Status**, **VLAN** (set or clear), or bulk-delete, plus global search across Server Monitor hosts and NAS Backup jobs.
  - **RBAC Notification Bell:** Unified top-bar alert center scoped to each user's site/module permissions, paired with Thai Buddhist-era (`HH:mm:ss DD-MM-YYYY`) timestamps.
  - **Hybrid External Auth (`EXTERNAL_AUTH_URL`):** Optional delegated login against an external portal (e.g. Data Center `POST /Account/Login`) with automatic local fallback and auto-provisioning as **`IP_VIEWER`** across all existing and newly created Sites.

---

## Project Structure

- `backend/` — Node.js + Express + TypeScript + Prisma ORM + MongoDB REST API (Port `4000`)
- `frontend/` — Next.js App Router + React + TypeScript + Tailwind CSS + React Flow (Port `3000`)
- `agent/` — Zero-dependency Site Ping Agent ([agent/README.en.md](agent/README.en.md)) and Cloudflare Workers + D1 Relay Bridge ([agent/relay/README.en.md](agent/relay/README.en.md))
- `scripts/` — Management & production scripts:
  - `run-nims.mjs` — Direct Node.js runner (no Docker required)
  - `deploy-windows-server.ps1` — Registers and launches the `"NIMS Production Server"` Windows Scheduled Task
  - `harden-windows-lan.ps1` / `harden-lan.bat` — LAN production Firewall/NTFS/TLS hardening and Caddy reverse proxy (`Caddyfile.lan.example`)
- `start-nims.ps1` / `start-nims.bat` — Quick Windows launchers
- `docs/` — Documentation: [PRESENTATION_FLOW.en.md](docs/PRESENTATION_FLOW.en.md), [ARCHITECTURE.en.md](docs/ARCHITECTURE.en.md), [INSTALLATION.en.md](docs/INSTALLATION.en.md), [BACKUP_RESTORE.en.md](docs/BACKUP_RESTORE.en.md), [API.en.md](docs/API.en.md)
- `docker-compose.yml` — Docker Compose setup (MongoDB 7 + Backend + Frontend)
- `.env.example` — Environment template

---

## Quick Start (Node.js + MongoDB — No Docker Required)

1. Install **MongoDB Community Server** and enable Single-Node Replica Set (`rs0`) in `mongod.cfg` *(required by Prisma ORM)*:
   - Add `replication: { replSetName: "rs0" }` to `mongod.cfg` and restart the `MongoDB` service.
2. Install dependencies, initialize `.env` + Replica Set (`rs0`), push schema, and seed reference data:
   ```bash
   npm run install:all
   npm run setup:db
   ```
3. Run in **Development** mode:
   ```bash
   npm run dev
   ```
   Or build and run in **Production** mode:
   ```bash
   npm run build
   npm start
   ```
4. Open `http://localhost:3000/setup` to create the first **Super Admin** account.
5. Run backend test suite:
   ```bash
   npm test
   ```

---

## Windows Server Production Deployment & Patch Upgrade

### 0. NAS Backup Security Monitor (NBSM — 100% Offline & Read-Only)
- **Backup Job Monitoring (Server → NAS):** Scans NAS destination shares in read-only mode (e.g., `\\191.20.110.14\test-read`), supports filename wildcard patterns and date/time extraction, and runs per-job check intervals (5 min – 24 hours).
- **Storage Health & Folder Explorer:** Reads real SMB share capacity (`fs.statfsSync`), browses subfolders with modified timestamps, and performs bounded read-only SHA-256 integrity checks.
- **Offline Reports & RBAC:** Exports PDF / CSV / Excel reports offline and controls per-user/site visibility via the **`View NAS`** (`canViewNasMonitor`) permission flag.

### 1. First-Time Windows Server Setup (Startup Task)
```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\deploy-windows-server.ps1 -InstallStartupTask -OpenFirewall
```
*(Run `scripts\harden-windows-lan.ps1` afterward to tighten LAN Firewall rules, NTFS ACLs, or HTTPS proxy settings.)*

### 2. Upgrade Existing Production Server (`C:\nims-production-offline`)
Copy `nims-production-patch.zip` to `C:\nims-production-patch.zip` on the server, open **Windows PowerShell (Run as Administrator)**, and run:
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
*(Preserves `.env`, `node_modules`, `data/`, and MongoDB data. Once ports `3000`, `3001`, and `4000` show `Listen`, press `Ctrl+F5` in your browser.)*

### 3. Release Highlights (`v1.5.1`)
- **RBAC Creator / Uploader Attribution (`NETWORK_ENGINEER`+):** Displays `Uploaded by` / `Created by` across **Network Diagrams**, **Project Documents** (including **Acceptance Documents**), **Device Inventory**, **Access & Vault**, and **IP Management (Subnets / Used IPs)** — strictly stripped at both API and UI layers for `VIEWER` and `IP_VIEWER`.
- **Linux Server Monitor CPU Fix (`/proc/stat`):** Replaced `top -bn1` parsing with a 1-second `/proc/stat` kernel delta (`idle + iowait` vs `total`), eliminating false `100%` CPU spikes on idle Linux hosts.
- **Branded Favicon & Mobile Notification Bell:** Added NIMS NOC SVG favicon (`icon.svg`) and responsive mobile positioning for the header notification dropdown.

---

## Author & License

- **Developed & Maintained by:** AUTOMOTIONWORKS
- **Copyright & License:** © 2026 AUTOMOTIONWORKS. All Rights Reserved. See [LICENSE](LICENSE).
