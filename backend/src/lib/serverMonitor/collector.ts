import { execFile } from 'child_process';
import os from 'os';
import { promisify } from 'util';
import { ServerTelemetryInput } from './evaluator';

const execFileAsync = promisify(execFile);

const prevLocalNicBytes = new Map<string, { rx: number; tx: number; ts: number }>();

/**
 * Collects live CPU, RAM, Disks, and Network Adapter telemetry from the host running NIMS.
 * Uses .NET DriveInfo + NetworkInterface (fast <100ms, avoids slow 30-95s WMI PerfFormattedData).
 */
export async function collectLocalServerTelemetry(): Promise<ServerTelemetryInput> {
  const totalMemBytes = os.totalmem();
  const freeMemBytes = os.freemem();
  const usedMemBytes = Math.max(0, totalMemBytes - freeMemBytes);
  const ramTotalGb = Number((totalMemBytes / 1024 ** 3).toFixed(2));
  const ramUsedGb = Number((usedMemBytes / 1024 ** 3).toFixed(2));
  const ramPct = totalMemBytes > 0 ? Number(((usedMemBytes / totalMemBytes) * 100).toFixed(1)) : 0;

  if (process.platform === 'win32') {
    const psScript = [
      "$cpu = (Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average;",
      "$osCap = (Get-CimInstance Win32_OperatingSystem -ErrorAction SilentlyContinue).Caption;",
      "$winReg = Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion' -ErrorAction SilentlyContinue;",
      "$winVer = if ($winReg.DisplayVersion) { $winReg.DisplayVersion } elseif ($winReg.ReleaseId) { $winReg.ReleaseId } else { '' };",
      "$osBuild = if ($winReg.CurrentBuildNumber) { if ($null -ne $winReg.UBR) { \"$($winReg.CurrentBuildNumber).$($winReg.UBR)\" } else { \"$($winReg.CurrentBuildNumber)\" } } else { '' };",
      "$kb = (Get-HotFix -ErrorAction SilentlyContinue | Sort-Object InstalledOn -Descending | Select-Object -First 1).HotFixID;",
      "$osParts = @(); if ($osCap) { $osParts += $osCap.Trim() }; if ($winVer -and $osBuild) { $osParts += \"$winVer (Build $osBuild)\" } elseif ($osBuild) { $osParts += \"Build $osBuild\" }; if ($kb) { $osParts += $kb };",
      "$osFull = ($osParts -join ' | ');",
      "$disks = @([System.IO.DriveInfo]::GetDrives() | Where-Object { $_.DriveType -eq 'Fixed' -and $_.IsReady } | ForEach-Object {",
      "  $tot = [math]::Round($_.TotalSize / 1GB, 2);",
      "  $free = [math]::Round($_.AvailableFreeSpace / 1GB, 2);",
      "  @{ mount=$_.Name.TrimEnd('\\'); totalGb=$tot; usedGb=[math]::Round($tot-$free,2); freeGb=$free; freePct=$(if($tot -gt 0){[math]::Round(($free/$tot)*100,1)}else{0}) }",
      "});",
      "$nics = @([System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() | Where-Object { $_.NetworkInterfaceType -ne 'Loopback' -and $_.Description -notmatch 'Filter|QoS|WFP|WAN Miniport|Teredo|Bluetooth' } | ForEach-Object {",
      "  $s = $_.GetIPv4Statistics();",
      "  $spd = if ($_.Speed -gt 0) { [math]::Round([double]$_.Speed / 1000000, 0) } else { 1000 };",
      "  @{ name=$_.Name; linkUp=($_.OperationalStatus -eq 'Up'); speedMbps=$spd; rxBytes=[double]$s.BytesReceived; txBytes=[double]$s.BytesSent }",
      "});",
      "@{ cpu=[double]$cpu; osVersion=$osFull; disks=$disks; nics=$nics } | ConvertTo-Json -Depth 4 -Compress",
    ].join(' ');

    try {
      const { stdout } = await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', psScript],
        { timeout: 10000 },
      );
      const parsed = JSON.parse(stdout.trim() || '{}') as {
        cpu?: number;
        osVersion?: string;
        disks?: Array<{ mount: string; totalGb: number; usedGb: number; freeGb: number; freePct: number }>;
        nics?: Array<{
          name: string;
          linkUp: boolean;
          speedMbps: number;
          rxBytes: number;
          txBytes: number;
        }>;
      };
      const nowMs = Date.now();
      const nics = (Array.isArray(parsed.nics) ? parsed.nics : []).map((n) => {
        const prev = prevLocalNicBytes.get(n.name);
        let rxMbps = 0;
        let txMbps = 0;
        if (prev && nowMs > prev.ts && n.rxBytes >= prev.rx && n.txBytes >= prev.tx) {
          const sec = (nowMs - prev.ts) / 1000;
          rxMbps = Number((((n.rxBytes - prev.rx) * 8) / (sec * 1_000_000)).toFixed(2));
          txMbps = Number((((n.txBytes - prev.tx) * 8) / (sec * 1_000_000)).toFixed(2));
        }
        prevLocalNicBytes.set(n.name, { rx: n.rxBytes, tx: n.txBytes, ts: nowMs });
        const utilPct =
          n.speedMbps > 0 ? Math.min(100, Number((((rxMbps + txMbps) / n.speedMbps) * 100).toFixed(1))) : 0;
        return {
          name: n.name,
          linkUp: n.linkUp,
          speedMbps: n.speedMbps,
          rxMbps,
          txMbps,
          utilPct,
        };
      });

      return {
        hostname: os.hostname(),
        osVersion: parsed.osVersion?.trim() || `${os.type()} ${os.release()}`,
        cpuPct: Number((parsed.cpu ?? 0).toFixed(1)),
        ramPct,
        ramUsedGb,
        ramTotalGb,
        disks: Array.isArray(parsed.disks) ? parsed.disks : [],
        nics,
      };
    } catch {
      // Fallback below
    }
  }

  // Cross-platform fallback using Node os module
  const load1m = os.loadavg()[0] || 0;
  const cpuCount = Math.max(1, os.cpus().length);
  const cpuPct = Math.min(100, Number(((load1m / cpuCount) * 100).toFixed(1)));
  return {
    hostname: os.hostname(),
    osVersion: `${os.type()} ${os.release()}`,
    cpuPct,
    ramPct,
    ramUsedGb,
    ramTotalGb,
    disks: [],
    nics: Object.entries(os.networkInterfaces())
      .filter(([, addrs]) => addrs?.some((a) => !a.internal))
      .map(([name]) => ({
        name,
        linkUp: true,
        speedMbps: 1000,
        rxMbps: 0,
        txMbps: 0,
        utilPct: 0,
      })),
  };
}

export function generateAgentScript(params: {
  osType: 'windows' | 'windows-service' | 'linux' | 'esxi';
  serverUrl: string;
  token: string;
  hostName: string;
  pollIntervalSec?: number;
}): { fileName: string; content: string } {
  const baseUrl = params.serverUrl.replace(/\/+$/, '');
  const ingestUrl = `${baseUrl}/api/server-monitor/ingest`;
  const defaultIntervalSec = Math.max(2, Math.min(3600, Math.round(params.pollIntervalSec ?? 60)));

  if (params.osType === 'linux') {
    return {
      fileName: `nims-server-agent-${params.hostName.replace(/[^a-zA-Z0-9_-]/g, '_')}.sh`,
      content: `#!/usr/bin/env bash
# NIMS Server / Linux VM Resource Monitor Agent
# Usage: chmod +x <script>.sh && nohup ./<script>.sh >/var/log/nims-server-agent.log 2>&1 &
INGEST_URL="${ingestUrl}"
TOKEN="${params.token}"
INTERVAL_SEC=${defaultIntervalSec}
HOSTNAME_VAL="$(hostname)"
OS_VER="$(uname -sr)"

while true; do
  read -r CPU_IDLE1 CPU_TOT1 <<< $(awk '/^cpu / { tot=0; for(i=2;i<=NF && i<=9;i++) tot+=$i; print ($5+$6), tot; exit }' /proc/stat 2>/dev/null)
  read -r RAM_TOT RAM_USED <<< $(free -m | awk '/Mem:/ {printf "%.2f %.2f", $2/1024, $3/1024}')
  RAM_PCT=$(awk -v u="$RAM_USED" -v t="$RAM_TOT" 'BEGIN { if (t>0) printf "%.1f", (u/t)*100; else print 0 }')
  DISKS_JSON=$(df -BG -x tmpfs -x devtmpfs --output=target,size,used,avail,pcent | tail -n +2 | awk '{
    gsub(/G/,"",$2); gsub(/G/,"",$3); gsub(/G/,"",$4); gsub(/%/,"",$5);
    freePct = 100 - $5;
    printf "%s{\\"mount\\":\\"%s\\",\\"totalGb\\":%s,\\"usedGb\\":%s,\\"freeGb\\":%s,\\"freePct\\":%.1f}", (NR>1?",":""), $1, $2, $3, $4, freePct
  }')
  NICS_JSON=""
  NIC_FIRST=1
  declare -A RX1 TX1
  NIC_LIST=()
  for P in /sys/class/net/*; do
    IFACE=$(basename "$P")
    case "$IFACE" in
      lo|docker*|br-*|veth*|virbr*|tun*|tap*) continue ;;
    esac
    [ -r "$P/statistics/rx_bytes" ] || continue
    RX1["$IFACE"]=$(cat "$P/statistics/rx_bytes" 2>/dev/null || echo 0)
    TX1["$IFACE"]=$(cat "$P/statistics/tx_bytes" 2>/dev/null || echo 0)
    NIC_LIST+=("$IFACE")
  done
  sleep 1
  read -r CPU_IDLE2 CPU_TOT2 <<< $(awk '/^cpu / { tot=0; for(i=2;i<=NF && i<=9;i++) tot+=$i; print ($5+$6), tot; exit }' /proc/stat 2>/dev/null)
  CPU_PCT=$(awk -v i1="$CPU_IDLE1" -v t1="$CPU_TOT1" -v i2="$CPU_IDLE2" -v t2="$CPU_TOT2" 'BEGIN { dt = t2 - t1; di = i2 - i1; if (dt > 0) { u = ((dt - di) / dt) * 100; if (u < 0) u = 0; if (u > 100) u = 100; printf "%.1f", u } else print 0 }')
  if [ \${#NIC_LIST[@]} -gt 0 ]; then
    for IFACE in "\${NIC_LIST[@]}"; do
      P="/sys/class/net/$IFACE"
      RX2=$(cat "$P/statistics/rx_bytes" 2>/dev/null || echo 0)
      TX2=$(cat "$P/statistics/tx_bytes" 2>/dev/null || echo 0)
      OPER=$(cat "$P/operstate" 2>/dev/null || echo "unknown")
      CARRIER=$(cat "$P/carrier" 2>/dev/null || echo 0)
      LINK_UP="false"
      if [ "$OPER" = "up" ] || [ "$CARRIER" = "1" ]; then LINK_UP="true"; fi
      SPD=$(cat "$P/speed" 2>/dev/null || echo 0)
      if ! [[ "$SPD" =~ ^[0-9]+$ ]] || [ "$SPD" -le 0 ]; then
        if [ "$LINK_UP" = "true" ]; then SPD=1000; else SPD=0; fi
      fi
      DRX=$((RX2 - RX1["$IFACE"])); [ "$DRX" -lt 0 ] && DRX=0
      DTX=$((TX2 - TX1["$IFACE"])); [ "$DTX" -lt 0 ] && DTX=0
      RX_MBPS=$(awk -v b="$DRX" 'BEGIN { printf "%.2f", (b*8)/1000000 }')
      TX_MBPS=$(awk -v b="$DTX" 'BEGIN { printf "%.2f", (b*8)/1000000 }')
      UTIL_PCT=$(awk -v r="$RX_MBPS" -v t="$TX_MBPS" -v s="$SPD" 'BEGIN { if (s>0) { u=((r+t)/s)*100; if (u>100) u=100; printf "%.1f", u } else print 0 }')
      [ "$NIC_FIRST" -eq 0 ] && NICS_JSON="$NICS_JSON,"
      NIC_FIRST=0
      NICS_JSON="$NICS_JSON{\\"name\\":\\"$IFACE\\",\\"linkUp\\":$LINK_UP,\\"speedMbps\\":$SPD,\\"rxMbps\\":$RX_MBPS,\\"txMbps\\":$TX_MBPS,\\"utilPct\\":$UTIL_PCT}"
    done
  fi
  PAYLOAD="{\\"hostname\\":\\"$HOSTNAME_VAL\\",\\"osVersion\\":\\"$OS_VER\\",\\"cpuPct\\":$CPU_PCT,\\"ramPct\\":$RAM_PCT,\\"ramUsedGb\\":$RAM_USED,\\"ramTotalGb\\":$RAM_TOT,\\"disks\\":[$DISKS_JSON],\\"nics\\":[$NICS_JSON]}"
  RESP=$(curl -sk -m 10 -X POST "$INGEST_URL" -H "Content-Type: application/json" -H "Authorization: Bearer $TOKEN" -d "$PAYLOAD" 2>/dev/null || true)
  NEXT_INT=$(printf '%s' "$RESP" | tr -d ' \\n\\r' | grep -o '"pollIntervalSec":[0-9]*' | head -n1 | cut -d: -f2)
  if [ -n "$NEXT_INT" ] && [ "$NEXT_INT" -ge 2 ] 2>/dev/null; then
    INTERVAL_SEC="$NEXT_INT"
  fi
  SLEEP_SEC=$((INTERVAL_SEC - 1))
  [ "$SLEEP_SEC" -lt 1 ] && SLEEP_SEC=1
  sleep "$SLEEP_SEC"
done
`,
    };
  }

  if (params.osType === 'esxi') {
    return {
      fileName: `nims-esxi-collector-${params.hostName.replace(/[^a-zA-Z0-9_-]/g, '_')}.ps1`,
      content: `# NIMS VMware ESXi Host Resource Collector (PowerCLI)
# Run on a management Windows host inside the same LAN (requires VMware.PowerCLI module)
param(
  [string]$EsxiHost = "192.168.1.10",
  [string]$EsxiUser = "readonly_monitor",
  [string]$EsxiPassword = "CHANGE_ME"
)
[System.Net.ServicePointManager]::ServerCertificateValidationCallback = { $true }
$IngestUrl = "${ingestUrl}"
$Token = "${params.token}"
$IntervalSec = ${defaultIntervalSec}

Connect-VIServer -Server $EsxiHost -User $EsxiUser -Password $EsxiPassword -Force | Out-Null
while ($true) {
  try {
    $vmHost = Get-VMHost -Name $EsxiHost | Select-Object -First 1
    $cpuPct = [math]::Round(($vmHost.CpuUsageMhz / [Math]::Max(1, $vmHost.CpuTotalMhz)) * 100, 1)
    $ramTotal = [math]::Round($vmHost.MemoryTotalGB, 2)
    $ramUsed = [math]::Round($vmHost.MemoryUsageGB, 2)
    $ramPct = [math]::Round(($ramUsed / [Math]::Max(0.1, $ramTotal)) * 100, 1)
    $disks = @(Get-Datastore -VMHost $vmHost | ForEach-Object {
      $tot = [math]::Round($_.CapacityGB, 2)
      $free = [math]::Round($_.FreeSpaceGB, 2)
      @{ mount=$_.Name; totalGb=$tot; usedGb=[math]::Round($tot-$free,2); freeGb=$free; freePct=$(if($tot -gt 0){[math]::Round(($free/$tot)*100,1)}else{0}) }
    })
    $nics = @(Get-VMHostNetworkAdapter -VMHost $vmHost -Physical | ForEach-Object {
      @{ name=$_.Name; linkUp=($_.BitRatePerSec -gt 0); speedMbps=[math]::Round($_.BitRatePerSec/1MB,0); rxMbps=0; txMbps=0; utilPct=0 }
    })
    $body = @{ hostname=$vmHost.Name; osVersion="VMware ESXi $($vmHost.Version)"; cpuPct=$cpuPct; ramPct=$ramPct; ramUsedGb=$ramUsed; ramTotalGb=$ramTotal; disks=$disks; nics=$nics } | ConvertTo-Json -Depth 4
    $resp = Invoke-RestMethod -Uri $IngestUrl -Method Post -Headers @{ Authorization="Bearer $Token" } -ContentType "application/json" -Body $body -TimeoutSec 10
    if ($resp.pollIntervalSec -and [int]$resp.pollIntervalSec -ge 2) {
      $IntervalSec = [int]$resp.pollIntervalSec
    }
  } catch { Write-Warning $_.Exception.Message }
  Start-Sleep -Seconds $IntervalSec
}
`,
    };
  }

  const psAgentContent = `# NIMS Windows Server / Windows VM Resource Monitor Agent (Ultra-Fast .NET Mode)
# Uses .NET PerformanceCounter, DriveInfo & NetworkInterface (<200ms per cycle)
try { [System.Net.ServicePointManager]::SecurityProtocol = [System.Net.SecurityProtocolType]::Tls12 -bor 3072 } catch { try { [System.Net.ServicePointManager]::SecurityProtocol = 3072 } catch {} }
[System.Net.ServicePointManager]::ServerCertificateValidationCallback = { $true }
[System.Net.WebRequest]::DefaultWebProxy = $null
Add-Type -AssemblyName Microsoft.VisualBasic -ErrorAction SilentlyContinue

$IngestUrl = "${ingestUrl}"
$Token = "${params.token}"
$IntervalSec = ${defaultIntervalSec}
$LogFile = "C:\\ProgramData\\NIMS-Agent\\agent.log"
$OsCaption = (Get-CimInstance Win32_OperatingSystem -ErrorAction SilentlyContinue).Caption
$WinReg = Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion' -ErrorAction SilentlyContinue
$WinVer = if ($WinReg.DisplayVersion) { $WinReg.DisplayVersion } elseif ($WinReg.ReleaseId) { $WinReg.ReleaseId } else { '' }
$OsBuild = if ($WinReg.CurrentBuildNumber) { if ($null -ne $WinReg.UBR) { "$($WinReg.CurrentBuildNumber).$($WinReg.UBR)" } else { "$($WinReg.CurrentBuildNumber)" } } else { '' }
$LatestKb = (Get-HotFix -ErrorAction SilentlyContinue | Sort-Object InstalledOn -Descending | Select-Object -First 1).HotFixID
$OsParts = @()
if ($OsCaption) { $OsParts += $OsCaption.Trim() }
if ($WinVer -and $OsBuild) { $OsParts += "$WinVer (Build $OsBuild)" } elseif ($OsBuild) { $OsParts += "Build $OsBuild" }
if ($LatestKb) { $OsParts += $LatestKb }
$OsFullVersion = ($OsParts -join ' | ')
$CpuCounter = New-Object System.Diagnostics.PerformanceCounter('Processor', '% Processor Time', '_Total')
$null = $CpuCounter.NextValue()
Start-Sleep -Milliseconds 300
$PrevNicStats = @{}
$PrevTime = [DateTime]::UtcNow

if (Test-Path (Split-Path $LogFile)) {
  Set-Content -Path $LogFile -Value "[$(Get-Date -Format 'HH:mm:ss')] Started monitoring $($env:COMPUTERNAME) -> $IngestUrl" -ErrorAction SilentlyContinue
}
Write-Host "[NIMS Agent] Fast Mode started for $($env:COMPUTERNAME) -> $IngestUrl" -ForegroundColor Cyan

while ($true) {
  try {
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $cpu = [math]::Round([double]$CpuCounter.NextValue(), 1)

    $comp = New-Object Microsoft.VisualBasic.Devices.ComputerInfo
    $ramTotal = [math]::Round($comp.TotalPhysicalMemory / 1GB, 2)
    $ramFree = [math]::Round($comp.AvailablePhysicalMemory / 1GB, 2)
    $ramUsed = [math]::Round([Math]::Max(0, $ramTotal - $ramFree), 2)
    $ramPct = if ($ramTotal -gt 0) { [math]::Round(($ramUsed / $ramTotal) * 100, 1) } else { 0 }

    $disks = @([System.IO.DriveInfo]::GetDrives() | Where-Object { $_.DriveType -eq 'Fixed' -and $_.IsReady } | ForEach-Object {
      $tot = [math]::Round($_.TotalSize / 1GB, 2)
      $free = [math]::Round($_.AvailableFreeSpace / 1GB, 2)
      @{ mount=$_.Name.TrimEnd('\\'); totalGb=$tot; usedGb=[math]::Round($tot-$free,2); freeGb=$free; freePct=$(if($tot -gt 0){[math]::Round(($free/$tot)*100,1)}else{0}) }
    })

    $nowUtc = [DateTime]::UtcNow
    $elapsedSec = [Math]::Max(0.5, ($nowUtc - $PrevTime).TotalSeconds)
    $nics = @([System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() | Where-Object {
      $_.NetworkInterfaceType -ne 'Loopback' -and $_.Description -notmatch 'Filter|QoS|WFP|WAN Miniport|Teredo|Bluetooth'
    } | ForEach-Object {
      $stats = $_.GetIPv4Statistics()
      $rxBytes = [double]$stats.BytesReceived
      $txBytes = [double]$stats.BytesSent
      $speedMbps = if ($_.Speed -gt 0) { [math]::Round([double]$_.Speed / 1000000, 0) } else { 1000 }
      $rxMbps = 0.0
      $txMbps = 0.0
      if ($PrevNicStats.ContainsKey($_.Id)) {
        $prev = $PrevNicStats[$_.Id]
        if ($rxBytes -ge $prev.rx -and $txBytes -ge $prev.tx) {
          $rxMbps = [math]::Round((($rxBytes - $prev.rx) * 8) / ($elapsedSec * 1000000), 2)
          $txMbps = [math]::Round((($txBytes - $prev.tx) * 8) / ($elapsedSec * 1000000), 2)
        }
      }
      $PrevNicStats[$_.Id] = @{ rx=$rxBytes; tx=$txBytes }
      $util = if ($speedMbps -gt 0) { [math]::Min(100, [math]::Round((($rxMbps + $txMbps) / $speedMbps) * 100, 1)) } else { 0 }
      @{ name=$_.Name; linkUp=($_.OperationalStatus -eq 'Up'); speedMbps=$speedMbps; rxMbps=$rxMbps; txMbps=$txMbps; utilPct=$util }
    })
    $PrevTime = $nowUtc

    $payload = @{
      hostname = $env:COMPUTERNAME
      osVersion = if ($OsFullVersion) { $OsFullVersion } else { [System.Environment]::OSVersion.VersionString }
      cpuPct = $cpu
      ramPct = $ramPct
      ramUsedGb = $ramUsed
      ramTotalGb = $ramTotal
      disks = $disks
      nics = $nics
    } | ConvertTo-Json -Depth 4 -Compress

    $resp = Invoke-RestMethod -Uri $IngestUrl -Method Post -Headers @{ Authorization="Bearer $Token" } -ContentType "application/json; charset=utf-8" -Body $payload -TimeoutSec 10
    if ($resp.pollIntervalSec -and [int]$resp.pollIntervalSec -ge 2) {
      $IntervalSec = [int]$resp.pollIntervalSec
    }
    $ts = (Get-Date).ToString("HH:mm:ss")
    $line = "[$ts] OK ($($resp.healthState)) next=$($IntervalSec)s in $($sw.ElapsedMilliseconds)ms | CPU: $cpu% | RAM: $ramPct% | Disks: $($disks.Count) | NICs: $($nics.Count)"
    Write-Host $line -ForegroundColor Green
    if (Test-Path (Split-Path $LogFile)) {
      if ((Test-Path $LogFile) -and (Get-Item $LogFile).Length -gt 524288) { Remove-Item $LogFile -Force -ErrorAction SilentlyContinue }
      Add-Content -Path $LogFile -Value $line -ErrorAction SilentlyContinue
    }
  } catch {
    $ts = (Get-Date).ToString("HH:mm:ss")
    $errLine = "[$ts] Error: $($_.Exception.Message)"
    Write-Warning $errLine
    if (Test-Path (Split-Path $LogFile)) {
      Add-Content -Path $LogFile -Value $errLine -ErrorAction SilentlyContinue
    }
  }
  Start-Sleep -Seconds $IntervalSec
}
`;

  if (params.osType === 'windows-service') {
    const safeHost = params.hostName.replace(/[^a-zA-Z0-9_-]/g, '_');
    const psCrlf = psAgentContent.replace(/\r?\n/g, '\r\n');
    const b64 = Buffer.from(psCrlf, 'utf8').toString('base64');
    const b64Lines = (b64.match(/.{1,100}/g) || [b64]).map((chunk) => `REM ${chunk}`);
    const batLines = [
      '@echo off',
      'setlocal',
      'echo ============================================================',
      `echo Installing NIMS Server Monitor Background Service (${params.hostName})`,
      'echo ============================================================',
      'set "AGENT_DIR=C:\\ProgramData\\NIMS-Agent"',
      'set "AGENT_PS1=C:\\ProgramData\\NIMS-Agent\\nims-agent.ps1"',
      'if not exist "%AGENT_DIR%" mkdir "%AGENT_DIR%"',
      '',
      'set "BAT_SELF=%~f0"',
      'powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like \'*NIMS-Agent*nims-agent.ps1*\' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"',
      'powershell -NoProfile -ExecutionPolicy Bypass -Command "$raw = Get-Content -LiteralPath $env:BAT_SELF -Raw; $m = [regex]::Match($raw, \'(?s)REM ===BEGIN_PS1===\\r?\\n(.*?)\\r?\\nREM ===END_PS1===\'); if (-not $m.Success) { exit 1 }; $b64 = ($m.Groups[1].Value -replace \'REM \',\'\') -replace \'\\s\',\'\'; $utf8 = New-Object System.Text.UTF8Encoding($false); [System.IO.File]::WriteAllText($env:AGENT_PS1, [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($b64)), $utf8)"',
      'if errorlevel 1 (',
      '  echo [ERROR] Failed to write agent script. Please Right-Click and Run as Administrator.',
      '  pause',
      '  exit /b 1',
      ')',
      '',
      'schtasks /End /TN "NIMS Server Resource Agent" >nul 2>&1',
      'schtasks /Create /TN "NIMS Server Resource Agent" /TR "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File C:\\ProgramData\\NIMS-Agent\\nims-agent.ps1" /SC ONSTART /RU SYSTEM /RL HIGHEST /F',
      'if errorlevel 1 (',
      '  echo [ERROR] Failed to create Scheduled Task. Please Right-Click and Run as Administrator.',
      '  pause',
      '  exit /b 1',
      ')',
      'powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $s = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1); Set-ScheduledTask -TaskName \'NIMS Server Resource Agent\' -Settings $s -ErrorAction Stop | Out-Null } catch { $xml = schtasks /Query /TN \'NIMS Server Resource Agent\' /XML; $xml = ($xml -join [Environment]::NewLine) -replace \'<ExecutionTimeLimit>.*?</ExecutionTimeLimit>\', \'<ExecutionTimeLimit>PT0S</ExecutionTimeLimit>\'; $tmp = [System.IO.Path]::GetTempFileName(); [System.IO.File]::WriteAllText($tmp, $xml, [System.Text.Encoding]::Unicode); schtasks /Create /TN \'NIMS Server Resource Agent\' /XML $tmp /F | Out-Null; Remove-Item $tmp -Force -ErrorAction SilentlyContinue }"',
      'powershell -NoProfile -ExecutionPolicy Bypass -Command "$lim = (Get-ScheduledTask -TaskName \'NIMS Server Resource Agent\' -ErrorAction SilentlyContinue).Settings.ExecutionTimeLimit; if ($lim -and $lim -ne \'PT0S\') { Write-Host \"[WARN] ExecutionTimeLimit=$lim\" } else { Write-Host \"[OK] Task ExecutionTimeLimit=Unlimited (PT0S)\" }"',
      '',
      'schtasks /Run /TN "NIMS Server Resource Agent"',
      'echo.',
      'echo Waiting 4 seconds for first telemetry report...',
      'timeout /t 4 /nobreak >nul',
      'if exist "%AGENT_DIR%\\agent.log" (',
      '  echo --- Agent Log ---',
      '  type "%AGENT_DIR%\\agent.log"',
      '  echo -----------------',
      ') else (',
      '  echo [WARNING] agent.log not created yet. Check Task Scheduler: NIMS Server Resource Agent',
      ')',
      'echo.',
      'echo Done! Press any key to close.',
      'pause',
      'exit /b 0',
      '',
      'REM ===BEGIN_PS1===',
      ...b64Lines,
      'REM ===END_PS1===',
    ];
    return {
      fileName: `install-nims-agent-service-${safeHost}.bat`,
      content: batLines.join('\r\n') + '\r\n',
    };
  }

  return {
    fileName: `nims-windows-agent-${params.hostName.replace(/[^a-zA-Z0-9_-]/g, '_')}.ps1`,
    content: psAgentContent.replace(/\r?\n/g, '\r\n'),
  };
}
