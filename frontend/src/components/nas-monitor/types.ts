export type NasTabKey =
  | 'dashboard'
  | 'inventory'
  | 'backups'
  | 'storage'
  | 'alerts'
  | 'integrity'
  | 'reports'
  | 'settings'
  | 'guide';

export interface NasSiteSummary {
  id: string;
  siteCode: string;
  siteName: string;
}

export interface NasStorageSnapshotItem {
  id: string;
  nasProfileId: string;
  raidStatus: string;
  diskHealth: string;
  smartStatus: string;
  maxDiskTempC: number | null;
  storagePoolStatus: string;
  volumeStatus: string;
  totalCapacityBytes: number;
  usedBytes: number;
  freeBytes: number;
  usagePercent: number;
  snapshotUsageBytes: number;
  snapshotCount: number;
  healthLevel: 'HEALTHY' | 'WARNING' | 'CRITICAL_WARNING' | 'CRITICAL' | 'UNKNOWN';
  collectedAt: string;
}

export interface NasProfileItem {
  id: string;
  deviceId: string;
  siteId: string;
  platform: 'SYNOLOGY' | 'QNAP' | 'LINUX_NAS' | 'RSYNC_SERVER';
  hostname: string | null;
  firmwareVersion: string | null;
  department: string | null;
  backupRole: string;
  monitoringProtocol: 'SNMPV3' | 'SSH_RO' | 'NAS_API_RO' | 'RSYNC_LOG' | 'SYSLOG' | 'SMB_NFS_RO';
  monitoringStatus: 'HEALTHY' | 'WARNING' | 'CRITICAL_WARNING' | 'CRITICAL' | 'UNKNOWN';
  readOnlyUsername: string | null;
  hasSecretConfigured?: boolean;
  pollIntervalSec: number;
  storageAlertMuted?: boolean;
  lastCheckAt: string | null;
  lastError: string | null;
  isEnabled: boolean;
  device: {
    id: string;
    name: string;
    status: string;
    managementIp: string | null;
    model?: string | null;
    vendor?: string | null;
    macAddress?: string | null;
    serialNumber?: string | null;
    location?: string | null;
    site?: NasSiteSummary;
  };
  storageSnapshots?: NasStorageSnapshotItem[];
}

export interface UnregisteredNasDevice {
  id: string;
  siteId: string;
  name: string;
  managementIp: string | null;
  model: string | null;
  vendor: string | null;
  site: NasSiteSummary;
}

export interface NasBackupJobItem {
  id: string;
  siteId: string;
  jobName: string;
  sourceName: string;
  destinationName: string;
  sourcePath: string;
  destinationPath: string;
  fileNamePattern?: string | null;
  backupType: string;
  scheduleCron: string;
  checkIntervalMin?: number;
  dailyCheckTime?: string | null;
  maxFileAgeHours?: number;
  expectedMaxDurationMin: number;
  lastStatus: 'SUCCESS' | 'FAILED' | 'RUNNING' | 'WARNING' | 'UNKNOWN';
  lastStartTime: string | null;
  lastEndTime: string | null;
  lastDurationSec: number | null;
  lastSizeBytes: number | null;
  lastTransferSpeedMbps: number | null;
  lastSuccessAt: string | null;
  lastFailedAt: string | null;
  lastErrorMessage: string | null;
}

export interface NasBackupRunItem {
  id: string;
  jobId: string;
  status: 'SUCCESS' | 'FAILED' | 'RUNNING' | 'WARNING' | 'UNKNOWN';
  startTime: string;
  endTime: string | null;
  durationSec: number | null;
  sizeBytes: number | null;
  transferSpeedMbps: number | null;
  errorMessage: string | null;
  anomalyFlags: string[];
  job: {
    jobName: string;
    sourceName: string;
    destinationName: string;
    backupType?: string;
  };
}

export interface NasSecurityAlertItem {
  id: string;
  siteId: string;
  severity: 'LOW' | 'WARNING' | 'HIGH' | 'CRITICAL';
  status: 'OPEN' | 'ACKNOWLEDGED' | 'INVESTIGATING' | 'RESOLVED';
  category: string;
  title: string;
  description: string;
  requiresHumanReview: boolean;
  acknowledgedBy: string | null;
  resolvedBy: string | null;
  resolutionNotes: string | null;
  detectedAt: string;
}

export interface NasIntegrityRunItem {
  id: string;
  nasProfileId: string;
  targetPath: string;
  status: 'VERIFIED' | 'MISSING_FILES' | 'CORRUPTED' | 'UNEXPECTED_CHANGES' | 'PENDING' | 'FAILED';
  totalFilesChecked: number;
  expectedFileCount: number;
  missingFilesCount: number;
  corruptedFilesCount: number;
  unexpectedChangesCount: number;
  totalSizeBytes: number;
  manifestHashSha256: string | null;
  startedAt: string;
  nasProfile: { device: { name: string; managementIp: string | null } };
}

export interface NasMonitorConfigItem {
  id: string;
  storageWarningPct: number;
  storageHighPct: number;
  storageCriticalPct: number;
  backupSizeDropPct: number;
  backupSizeSpikePct: number;
  backupDurationSpikePct: number;
  failedLoginThreshold: number;
  massFileChangeThreshold: number;
  suspiciousExtensions: string[];
  integritySampleLimit: number;
  smtpEnabled: boolean;
  smtpHost: string | null;
  smtpPort: number;
  smtpFrom: string | null;
  smtpRecipients: string[];
  syslogEnabled: boolean;
  syslogHost: string | null;
  syslogPort: number;
}

export interface NasDashboardResponse {
  sites: NasSiteSummary[];
  kpis: {
    totalNas: number;
    onlineNas: number;
    offlineNas: number;
    backupSuccess: number;
    backupFailed: number;
    backupRunning: number;
    lastBackupTime: string | null;
    backupAgeHours: number | null;
    totalCapacityBytes: number;
    usedStorageBytes: number;
    availableStorageBytes: number;
    raidStatus: string;
    diskHealth: string;
    integrityStatus: string;
    openSecurityAlerts: number;
    criticalAlerts: number;
  };
  recentRuns: NasBackupRunItem[];
  openAlerts: NasSecurityAlertItem[];
  profiles: NasProfileItem[];
}
