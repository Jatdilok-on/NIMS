> 🌐 **Language:** [🇹🇭 ภาษาไทย](PRESENTATION_FLOW.md) | **🇺🇸 English**

# NIMS – System Overview, Architecture, Server Stack & End-to-End Workflows

**NIMS (Network Infrastructure Management System)** is a centralized **on-premise** infrastructure and server management platform combining Device Inventory, IPAM, Interactive Network Diagrams, an AES-256-GCM Credentials Vault, Project Documents, **Real-Time Site Ping Agents**, **Server / ESXi / VM Resource Monitoring + Multi-Channel Alerting**, **Read-Only NAS Backup Security Monitoring**, and an **IT Service Troubleshooting Runbook** in one unified system.

---

## 1. Before vs. After (Problems Solved by NIMS)

| Legacy Challenge (Before) | NIMS Solution (After) |
| :--- | :--- |
| Device lists and IPs scattered across Excel sheets, images, and PDFs | Centralized database with automatic duplicate IP/MAC detection (IPAM + **17 Device Categories**) |
| Static network diagrams with no live status visibility | **Interactive Network Diagrams** bound to live Inventory with blinking Up/Down LEDs and animated cable links |
| No centralized CPU / RAM / Disk / NIC visibility for Servers, ESXi, and VMs | **Server / ESXi / VM Resource Monitor** with Real-time LIVE charts, telemetry logs + CSV export, and alerts to **Telegram / Discord / LINE / Email (SMTP)** |
| Hard to verify NAS backups safely without using admin credentials | **NAS Backup Security Monitor (NBSM)** operating 100% offline & Read-Only (blocks `root`/`admin`) with SHA-256 integrity verification |
| Central NIMS server has no internet access and customer firewalls block inbound ports | **Outbound-Only Site Agent + Notebook Bridge + Cloudflare Relay** architecture — zero inbound firewall ports or router changes required |
| Shared device passwords with no audit trail | **AES-256-GCM Credentials Vault** + **5-Tier RBAC** + **Immutable Audit Logs** + **API Traffic Monitor** |

---

## 2. Runtime Stack, Servers & Databases

### 2.1 Application & Server Stack
Designed for **On-Premise Windows Server** (or Linux) running directly on **Node.js Runtime** without requiring internet access (Docker Compose also supported):

| Component | Technology / Software | Role & Port |
| :--- | :--- | :--- |
| **HTTPS Reverse Proxy** | **Caddy Web Server** (`caddy_windows_amd64`) | Serves primary HTTPS on port **`3000`** (`tls internal`) and routes traffic to Frontend & Backend API |
| **Web Frontend Server** | **Next.js 15** (React 19 + TypeScript + Tailwind CSS + React Flow) | Serves Web Portal, NOC Dashboard, IPAM, Diagram Editor, and Monitor workspaces |
| **Backend API Server** | **Node.js + Express + TypeScript** | Handles REST API, Auth, RBAC, AES-256-GCM Vault, Visio/Excel/PDF engines, and Agent telemetry (internal port **`4000`**) |
| **Process & Auto-Start** | **Windows Task Scheduler** (`NIMS Production Server`, `NIMS HTTPS Proxy`) + `scripts/run-nims.mjs` | Automatically starts Frontend, Backend, and Caddy on server boot |
| **Cloud Relay (Cross-Network)** | **Cloudflare Workers** + **Cloudflare D1** | Outbound HTTPS 443 relay for `/api/agents/runtime/*` and `/bridge/*` |
| **Bridge & Probe Agents** | **Zero-Dependency Scripts** (`nims-relay-bridge.mjs`, `nims-agent.mjs`, Windows/Linux/ESXi Server Agents) | Runs persistently via Windows Task Scheduler or Linux `systemd` |

### 2.2 Database & Storage Design
1. **Primary On-Premise Database:**
   - **MongoDB Community Server** configured as a **Single-Node Replica Set (`rs0`)** bound to `127.0.0.1:27017` (firewalled from external access).
   - Accessed via **Prisma ORM (`@prisma/client`)** across `Sites`, `Devices` (17 categories), `Subnets`, `IPAllocations`, `Diagrams` (versioned), `Documents`, `Credentials`, `MaintenanceRecords`, `SiteAgents`, `ServerMonitorHosts`, `NasMonitorProfiles`, `Users`, `Roles`, `UserSitePermissions`, and `AuditLogs`.
   - **Secret Protection:** User passwords hashed with `bcrypt`; device credentials encrypted per-field with **AES-256-GCM** using `CREDENTIALS_ENCRYPTION_KEY` stored only in `.env`.
2. **File Storage & Backup:**
   - Diagram files (`.png`, `.pdf`, `.vsdx`, `.drawio`) and Project Documents stored per `Site` on Local Disk / NAS and served through RBAC-checked endpoints.
   - Built-in **ZIP Backup & Restore** (Full DB + Storage or DB Only) with SHA-256 manifest.
3. **Ephemeral Cloud Relay Queue (Cross-Network Mode Only):**
   - **Cloudflare D1 (SQLite)** stores only `relay_targets` and `relay_reports` keyed by **SHA-256 hash of the Agent Token** — raw tokens and credentials never leave the LAN.

```mermaid
flowchart TB
    USR["Users (Desktop / Mobile Browser)"] -->|"HTTPS :3000"| CADDY["Caddy HTTPS Reverse Proxy"]
    CADDY -->|"Web Portal"| FE["Next.js 15 Frontend"]
    CADDY -->|"/api/*"| BE["Node.js + Express Backend (:4000)"]
    BE -->|"Prisma ORM"| MONGO[("MongoDB Replica Set rs0 (127.0.0.1:27017)")]
    BE -->|"Read / Write"| DISK["Local Storage / NAS (Diagrams, Docs, Backups)"]
```

---

## 3. Network Topology Architecture

Supports both deployment modes simultaneously on one NIMS Server:
1. **Same LAN Mode:** Sites on the same LAN/VPN report directly to the NIMS Server.
2. **Cross-Network / Air-Gapped Mode:** Remote customer sites behind NAT report via **Notebook Bridge (`nims-relay-bridge.mjs`) + Cloudflare Workers & D1 Relay** using outbound HTTPS 443 only.

```mermaid
flowchart LR
    subgraph REMOTE["Remote Site (Behind Customer NAT / Separate Network)"]
        R_DEV["Switch / AP / PLC / Server / CCTV"]
        R_AGT["Remote Site Agent (nims-agent.mjs)"]
        R_DEV <-->|"Ping (ICMP / TCP)"| R_AGT
    end

    subgraph CLOUD["Cloudflare Free Tier (Public HTTPS 443)"]
        CF_W["Cloudflare Worker (nims-relay)"]
        CF_D1["Cloudflare D1 SQLite"]
        CF_W <--> CF_D1
    end

    subgraph OFFICE["Internal Office LAN (Air-Gapped NIMS Server)"]
        NB["Bridge Notebook (nims-relay-bridge.mjs)"]
        NIMS_SRV["NIMS Server (Caddy + Next.js + Express + MongoDB)"]
        LAN_AGT["Local Site Agent (Same LAN)"]
        LAN_DEV["LAN Devices"]
    end

    R_AGT -->|"1. HTTPS GET / POST (Outbound 443)"| CF_W
    NB -->|"2. HTTPS GET / POST (Outbound 443)"| CF_W
    NB -->|"3. LAN HTTPS"| NIMS_SRV
    LAN_DEV <-->|"Ping"| LAN_AGT
    LAN_AGT -->|"LAN HTTPS"| NIMS_SRV
```

---

## 4. End-to-End Workflows

### 4.1 Core Web Portal Workflow

```mermaid
flowchart TD
    U["Admin / Network Engineer"] --> LOGIN["1. Sign In (JWT HttpOnly Cookie + RBAC)"]
    LOGIN --> DASH["2. NOC Dashboard (Live KPIs, Online/Offline, Quick Filters)"]
    DASH --> SITE["3. Site Workspace (8 Tabs per Site)"]
    SITE --> INV["Device Inventory (17 Categories + Excel/CSV Import)"]
    SITE --> IPAM["IPAM (Subnet Calculator + Auto IP Sync)"]
    SITE --> DIAG["Network Diagram (Interactive Editor + Live Status LEDs)"]
    SITE --> VAULT["Credentials Vault (AES-256-GCM + Audit Log)"]
    SITE --> AGT["Site Agents (Token + 1-Click Installer)"]
```

### 4.2 Cross-Network Site Agent Workflow (Air-Gapped Server)

```mermaid
sequenceDiagram
    autonumber
    participant S as "NIMS Server (LAN Only)"
    participant B as "Bridge Notebook"
    participant CF as "Cloudflare Worker + D1"
    participant RA as "Remote Site Agent"
    participant LD as "Target Field Devices"

    Note over S,B: Every 120s (or on device list change)
    B->>S: GET /api/agents/runtime/targets (x-relay-sync=1)
    S-->>B: Target device IPs
    B->>CF: POST /bridge/targets (x-bridge-secret, SHA-256 Token Hash)

    Note over RA,LD: Every 60s (configurable 10-3600s)
    RA->>CF: GET /api/agents/runtime/targets (Bearer Token)
    CF-->>RA: Target IP list
    RA->>LD: ICMP Ping / TCP Fallback
    LD-->>RA: Alive + Latency (ms)
    RA->>CF: POST /api/agents/runtime/report (UP/DOWN + Latency)
    CF-->>RA: Stored in D1 relay_reports

    Note over B,S: Every 15s
    B->>CF: GET /bridge/reports
    CF-->>B: Pending ping results
    B->>S: POST /api/agents/runtime/report
    S-->>B: Update MongoDB + Audit Log
    B->>CF: POST /bridge/reports/ack (Purge delivered queue)
```

### 4.3 Real-Time Status Evaluation & Diagram Visualization
1. **Ping Evaluation (`evaluateDevicePingOutcome`):**
   - Ping succeeds → device set to `ONLINE`, `consecutiveMisses` reset, `lastLatencyMs` & `lastPingAt` updated.
   - Ping fails → `consecutiveMisses` increments; once it reaches `Offline Misses` (default `3`), device transitions to `OFFLINE` and records `DEVICE_STATUS_TRANSITION` in Audit Logs *(devices in `MAINTENANCE` are never overwritten)*.
2. **Live UI Updates (every 10s):**
   - **Inventory / IPAM:** Blinking green (`ONLINE`) / solid red (`OFFLINE`) LEDs with latency (`ms`).
   - **Network Diagram:** Animated cable glow (`UP` green / `DOWN` blinking red) and live node inspector status.

### 4.4 Latest Monitoring & Productivity Modules (Server Monitor, NAS Backup Monitor & IT Runbook)

```mermaid
flowchart LR
    WIN["Windows Server / VM (PowerShell / Service)"] -->|"POST /api/server-monitor/ingest"| API["NIMS Server Monitor API"]
    LIN["Linux Server / VM (Bash / systemd)"] -->|"POST /api/server-monitor/ingest"| API
    ESXI["VMware ESXi Host (PowerCLI)"] -->|"POST /api/server-monitor/ingest"| API
    API -->|"Evaluate Warning / Critical"| DB[("MongoDB Telemetry Logs")]
    API -->|"Alert (Anti-Spam Cooldown)"| CH["Telegram / Discord / LINE / Email (SMTP)"]
    API -->|"Real-time LIVE (2s–10s) + CSV Export"| UI["Server Monitor UI"]
```

1. **Server / ESXi / VM Resource Monitor (`/server-monitor`):**
   - Tracks `CPU Utilization`, `RAM Usage`, `Disk Drives / Datastores` (Used / Total / Free % with threshold-aligned colors), `Network Adapters (%)`, and **Windows Version / OS Build / Latest KB Patch** in **Real-time LIVE** (`2s–10s` screen refresh, per-host `pollIntervalSec` `2s–30m`).
   - **Telemetry Logs Tab** with host, health (`HEALTHY`, `WARNING`, `CRITICAL`), and time-window filters plus **CSV export**.
   - Supports **Per-Host Custom Threshold Overrides** with `Custom Alert` card badges, threshold-aligned Disk/CPU/RAM bars (`<% AND <GB` disk logic), and detailed **Audit Logs** on every change.
   - **60-second Batched Alerts** across **4 Channels:** **Telegram Bot**, **Discord Webhook**, **LINE Messaging API**, and **Responsive HTML Email (SMTP)** (multi-recipient support, `Total / Used / Free` formatting, Port `25`, `587` STARTTLS, `465` SSL/TLS).
2. **NAS Backup Security Monitor (`/nas-monitor`):**
   - **100% Offline & Read-Only** (`root`/`admin` blocked) monitoring of SMB/UNC backup jobs, Storage/RAID/SMART health, SHA-256 integrity, and offline PDF/CSV/Excel reports.
3. **IT Service Device Check Runbook (`/runbook`):**
   - Streamlined **1-step 6-point ASRS troubleshooting SOP** (`WMS → WCS → Switch / Main PLC → AP → Edge AP → Edge PLC`) with 2-way sync to upgraded **3D Isometric Canvas (Neon Glow)** and **2D SVG** simulations (SRM, AMR, SHU, RGV, PLC Main).
   - Fetches **all live Site IPs** with match counter, 1-click Ping copy, and **inline Site Diagram quick-preview** (`Web Editor` read-only, `PDF`, `VSDX`, `DRAWIO`, images).
4. **System-Wide Searchable Dropdowns, Bulk VLAN Edit & Notification Bell:**
   - Instant `SearchableSelect` filters, multi-select bulk **Type / Status / VLAN** editing in Inventory, global search across Server/NAS monitors, and an RBAC-scoped top-bar Notification Bell.
5. **Hybrid External Auth (Data Center Login + Local Fallback):**
   - Optional `EXTERNAL_AUTH_URL` delegated login with automatic local fallback, auto-provisioning new users as **`IP_VIEWER`** across all existing and newly created Sites.

---

## 5. Security Architecture & 5-Tier RBAC Matrix

1. **Zero Inbound Firewall Ports:** Neither the central server, bridge notebook, nor remote site agents require inbound firewall rules or customer router changes.
2. **Token & Secret Isolation:** Agent tokens (`nims_agt_...`, `nims_srv_...`) are stored only as **SHA-256 hashes** in MongoDB / Cloudflare D1.
3. **Data Protection:** `bcrypt` user passwords, **AES-256-GCM** encrypted Credentials Vault, **HttpOnly Cookie + CSRF**, and site-scoped RBAC on every API call.

| Role | Site Scope | View Inventory / Diagram / IPAM | Edit / Delete | Credentials Vault | Users / Backups |
| :--- | :--- | :---: | :---: | :---: | :---: |
| **`SUPER_ADMIN`** | All Sites | ✅ | ✅ | ✅ *(Audit Logged)* | ✅ |
| **`SITE_ADMIN`** | Assigned Sites | ✅ | ✅ *(By Flag)* | ✅ *(By Flag + Audit)* | Assigned Site Settings |
| **`NETWORK_ENGINEER`** | Assigned Sites | ✅ | ✅ *(By Flag)* | ✅ *(By Flag + Audit)* | ❌ |
| **`VIEWER`** | Assigned Sites | ✅ *(Read-Only)* | ❌ *(API Blocked)* | ✅ *(If Flag Enabled)* | ❌ |
| **`IP_VIEWER`** | Assigned Sites | ✅ *(Read-Only)* | ❌ *(API Blocked)* | 🚫 **Blocked 100% (`403`)** | ❌ |

> Per-user/site module flags **`View NAS`** (`canViewNasMonitor`) and **`View Server`** (`canViewServerMonitor`) provide granular visibility control, alongside live user presence (`ONLINE / OFFLINE`) on `/users`.

---

## 6. Capacity & Scalability

- **Direct LAN Mode:** Unlimited by cloud quotas; `POST /api/agents/runtime/report` handles up to **`5,000` devices per batch**, supporting **~100+ Sites** on a standard server.
- **Cross-Network Mode (Cloudflare Free Tier — \$0/month):** `100,000` Worker requests/day and `100,000` D1 writes/day → supports **~15–20 Remote Sites** at 60s intervals, or **~40–45 Sites** at 120s intervals (expandable to hundreds of sites on the \$5/month Paid tier).

---

## 7. Cost & Resource Summary

| Item | Stack / Service | Cost |
| :--- | :--- | :---: |
| **Web Portal & API Server** | Node.js + Next.js + Express + Caddy (On-Premise) | **\$0** *(Open Source)* |
| **Primary Database** | MongoDB Community Server + Prisma ORM | **\$0** *(Existing Server)* |
| **Cloud Relay (Cross-Network)** | Cloudflare Workers + D1 Free Tier | **\$0/month** *(~15–45+ Sites)* |
| **Bridge & Probe Hosts** | Existing PC / Notebook / Mini-PC | **\$0** |
| **VPN / Public IP per Branch** | Not required (Outbound HTTPS 443 only) | **100% Saved** |

---

## 8. Resilience & Failure Handling

- **Power Loss / Reboot:** Windows Task Scheduler (`NIMS Production Server`, `NIMS HTTPS Proxy`, `NIMS-Relay-Bridge`, `NIMS-SiteAgent-*`, `NIMS Server Resource Agent`) and Linux `systemd` auto-restart on boot.
- **Temporary Internet Outage:** Agents retry automatically; queued D1 reports are only acknowledged (`ACK`) after HTTP 200 confirmation from the NIMS Server.
- **False-Alarm Prevention:** Configurable `Offline Misses` threshold (default `3`), `MAINTENANCE` lock, and server alert cooldowns.

---

## 9. Backup & Restore

Built-in `.zip` Backup & Restore (`/settings`, `SUPER_ADMIN` only) with `database.json`, `storage/`, and `manifest.json` (SHA-256 checksum), supporting scheduled (`Daily` / `Weekly` / `Monthly`) and manual backups (**Full** or **DB Only**) plus 1-click or upload restore.

---

## 10. Implemented Highlights & Future Roadmap

- **Implemented ✅:** Multi-channel alerting (**Telegram / Discord / LINE / Email SMTP**), real-time **Server / ESXi / VM Resource Monitor** (Windows Build/KB + Linux + ESXi + 72h Task Scheduler unlock), **Read-Only NAS Backup Monitor**, **1-Step 6-Point 3D/2D IT Runbook + Inline Diagram Preview**, **Bulk Inventory VLAN Edit**, **RBAC Notification Bell**, and **Hybrid External Login (`IP_VIEWER` All Sites)**.
- **Next Roadmap:** Automated monthly **Uptime & SLA PDF Reports** and extended **Switch/Firewall SNMP interface traffic** polling.

---

## 11. Key Takeaways

1. **Zero-Cost, Rapid Deployment:** On-premise stack + Cloudflare Free Tier with no branch VPNs or public IPs required.
2. **Zero Customer Router Changes:** Outbound-only HTTPS 443 communication keeps customer networks untouched.
3. **1-Click Agent Onboarding:** Downloadable `.bat` / `.ps1` / `.sh` scripts with automatic token binding and background service registration.
4. **Proactive Full-Stack Visibility:** Unified view from network topology & IPAM down to server CPU/RAM/Disk/Patches and NAS backup integrity.

---

## 12. Latest Updates (`v1.5.1` – Audit Attribution, Linux Telemetry & Remote Access)

- **Role-Gated Creator / Uploader Attribution (`NETWORK_ENGINEER`+):** Added `Created by` / `Uploaded by` across **Network Diagrams**, **Project Documents** & **Acceptance Documents**, **Device Inventory**, **Access & Vault**, and **IPAM (Subnets & Allocations)** — omitted from API responses and UI for `VIEWER` and `IP_VIEWER`.
- **Accurate Linux Agent CPU Telemetry (`/proc/stat`):** Switched the generated Linux monitor agent from `top -bn1` to a 1-second `/proc/stat` delta calculation, eliminating false `100%` CPU spikes when Linux hosts are idle.
- **Remote Access Architecture (Zero Customer Port-Forwarding):** Production server maintains an outbound `chisel.exe` WebSocket tunnel to a Cloud VPS (Windows IIS + SSL Reverse Proxy), keeping MongoDB and files 100% on-premise ([docs/NIMS_Remote_Access_Architecture.pdf](NIMS_Remote_Access_Architecture.pdf)).
- **Branded Favicon & Mobile Polish:** Added custom NIMS NOC SVG tab icon and fixed mobile notification dropdown bounds.
