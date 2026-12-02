'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Database,
  Download,
  FileCheck2,
  HardDrive,
  Info,
  Lock,
  Network,
  Plus,
  RefreshCw,
  Server,
  Settings,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '@/lib/auth-context';
import { useI18n } from '@/lib/i18n';
import { apiFetch, ApiError } from '@/lib/api';
import { formatThaiTimeDate } from '@/lib/dateFormat';
import { SearchableSelect } from '@/components/common/SearchableSelect';
import {
  NasBackupJobItem,
  NasBackupRunItem,
  NasDashboardResponse,
  NasIntegrityRunItem,
  NasMonitorConfigItem,
  NasProfileItem,
  NasSecurityAlertItem,
  NasTabKey,
  UnregisteredNasDevice,
} from './types';

function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  let i = 0;
  let v = bytes;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v.toFixed(2)} ${units[i]}`;
}

function statusPillClass(level: string): string {
  const upper = level.toUpperCase();
  if (['HEALTHY', 'SUCCESS', 'VERIFIED', 'NORMAL', 'ONLINE', 'PASSED', 'RESOLVED'].includes(upper)) {
    return 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';
  }
  if (['WARNING', 'RUNNING', 'ACKNOWLEDGED', 'PENDING'].includes(upper)) {
    return 'bg-amber-500/15 text-amber-400 border-amber-500/30';
  }
  if (['CRITICAL_WARNING', 'HIGH', 'INVESTIGATING', 'UNEXPECTED_CHANGES'].includes(upper)) {
    return 'bg-orange-500/15 text-orange-400 border-orange-500/30';
  }
  if (['CRITICAL', 'FAILED', 'OFFLINE', 'CORRUPTED', 'MISSING_FILES', 'OPEN'].includes(upper)) {
    return 'bg-rose-500/15 text-rose-400 border-rose-500/30';
  }
  return 'bg-slate-500/15 text-slate-400 border-slate-500/30';
}

export function NasMonitorWorkspace() {
  const { user } = useAuth();
  const { lang } = useI18n();
  const tx = (th: string, en: string, zh?: string, ja?: string) => {
    if (lang === 'th') return th;
    if (lang === 'zh') return zh || en;
    if (lang === 'ja') return ja || en;
    return en;
  };
  const [activeTab, setActiveTab] = useState<NasTabKey>('dashboard');
  const [selectedSiteId, setSelectedSiteId] = useState<string>('');
  const [showQuickGuide, setShowQuickGuide] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const [dashboard, setDashboard] = useState<NasDashboardResponse | null>(null);
  const [profiles, setProfiles] = useState<NasProfileItem[]>([]);
  const [unregistered, setUnregistered] = useState<UnregisteredNasDevice[]>([]);
  const [backupJobs, setBackupJobs] = useState<NasBackupJobItem[]>([]);
  const [backupRuns, setBackupRuns] = useState<NasBackupRunItem[]>([]);
  const [alerts, setAlerts] = useState<NasSecurityAlertItem[]>([]);
  const [integrityRuns, setIntegrityRuns] = useState<NasIntegrityRunItem[]>([]);
  const [config, setConfig] = useState<NasMonitorConfigItem | null>(null);

  // Forms
  const [regDeviceId, setRegDeviceId] = useState('');
  const [regPlatform, setRegPlatform] = useState<'SYNOLOGY' | 'QNAP' | 'LINUX_NAS' | 'RSYNC_SERVER'>('SYNOLOGY');
  const [regProtocol, setRegProtocol] = useState<
    'SNMPV3' | 'SSH_RO' | 'NAS_API_RO' | 'RSYNC_LOG' | 'SYSLOG' | 'SMB_NFS_RO'
  >('SNMPV3');
  const [regRole, setRegRole] = useState<'SOURCE' | 'DESTINATION' | 'BOTH'>('SOURCE');
  const [regUsername, setRegUsername] = useState('nbsm_readonly');
  const [regSecret, setRegSecret] = useState('');
  const [regDept, setRegDept] = useState('');

  const [newJobName, setNewJobName] = useState('');
  const [newJobSource, setNewJobSource] = useState('');
  const [newJobDest, setNewJobDest] = useState('');
  const [newJobSourcePath, setNewJobSourcePath] = useState('C:\\BackupSource');
  const [newJobDestPath, setNewJobDestPath] = useState('\\\\191.20.110.14\\test-read');
  const [newJobFilePattern, setNewJobFilePattern] = useState('');
  const [lastCheckedFiles, setLastCheckedFiles] = useState<{
    jobName: string;
    files: Array<{ name: string; sizeBytes: number; modifiedAt: string }>;
  } | null>(null);
  const [newJobType, setNewJobType] = useState<
    'HYPER_BACKUP' | 'HBS3' | 'RSYNC' | 'SNAPSHOT_REPLICATION' | 'OTHER'
  >('HYPER_BACKUP');
  const [newJobScheduleMode, setNewJobScheduleMode] = useState<'INTERVAL' | 'DAILY_TIME'>('INTERVAL');
  const [newJobIntervalMin, setNewJobIntervalMin] = useState(15);
  const [newJobDailyTime, setNewJobDailyTime] = useState('08:00');
  const [newJobMaxAgeHours, setNewJobMaxAgeHours] = useState(24);

  const [verifyProfileId, setVerifyProfileId] = useState('');
  const [verifyPath, setVerifyPath] = useState('\\\\191.20.110.14\\test-read');
  const [verifyingIntegrity, setVerifyingIntegrity] = useState(false);
  const [pathTestResult, setPathTestResult] = useState<{
    accessible: boolean;
    targetPath: string;
    parentPath?: string | null;
    totalTopLevelEntries?: number;
    suspiciousFilesFound?: string[];
    sampleItems?: Array<{
      name: string;
      fullPath?: string;
      type: string;
      sizeBytes?: number;
      modifiedAt?: string;
    }>;
    error?: string;
  } | null>(null);

  // Edit NAS modal/inline state
  const [editingProfile, setEditingProfile] = useState<NasProfileItem | null>(null);
  const [editName, setEditName] = useState('');
  const [editIp, setEditIp] = useState('');
  const [editPlatform, setEditPlatform] = useState<'SYNOLOGY' | 'QNAP' | 'LINUX_NAS' | 'RSYNC_SERVER'>('QNAP');
  const [editProtocol, setEditProtocol] = useState<
    'SNMPV3' | 'SSH_RO' | 'NAS_API_RO' | 'RSYNC_LOG' | 'SYSLOG' | 'SMB_NFS_RO'
  >('SMB_NFS_RO');
  const [editRole, setEditRole] = useState<'SOURCE' | 'DESTINATION' | 'BOTH'>('DESTINATION');
  const [editUsername, setEditUsername] = useState('');
  const [editSecret, setEditSecret] = useState('');
  const [editDept, setEditDept] = useState('');

  // Edit Backup Job state
  const [editingJob, setEditingJob] = useState<NasBackupJobItem | null>(null);
  const [editJobName, setEditJobName] = useState('');
  const [editJobSource, setEditJobSource] = useState('');
  const [editJobDest, setEditJobDest] = useState('');
  const [editJobDestPath, setEditJobDestPath] = useState('');
  const [editJobPattern, setEditJobPattern] = useState('');
  const [editJobScheduleMode, setEditJobScheduleMode] = useState<'INTERVAL' | 'DAILY_TIME'>('INTERVAL');
  const [editJobIntervalMin, setEditJobIntervalMin] = useState(15);
  const [editJobDailyTime, setEditJobDailyTime] = useState('08:00');
  const [editJobMaxAgeHours, setEditJobMaxAgeHours] = useState(24);

  // Edit Storage Health state
  const [editingStorageProfile, setEditingStorageProfile] = useState<NasProfileItem | null>(null);
  const [editRaidStatus, setEditRaidStatus] = useState('HEALTHY');
  const [editSmartStatus, setEditSmartStatus] = useState('PASSED');
  const [editDiskTemp, setEditDiskTemp] = useState('38');
  const [editSnapshotCount, setEditSnapshotCount] = useState('0');
  const [editTotalGb, setEditTotalGb] = useState('4000');
  const [editUsedGb, setEditUsedGb] = useState('1200');

  const canAccess =
    user?.roleCode === 'SUPER_ADMIN' ||
    Boolean(
      user?.sitePermissions?.some(
        (p) =>
          p.canViewNasMonitor === true ||
          (p.canViewNasMonitor == null &&
            (user.roleCode === 'SITE_ADMIN' || user.roleCode === 'NETWORK_ENGINEER')),
      ),
    );
  const canEditConfig = user?.roleCode === 'SUPER_ADMIN' || user?.roleCode === 'SITE_ADMIN';

  const querySuffix = selectedSiteId ? `?siteId=${encodeURIComponent(selectedSiteId)}` : '';

  const loadAll = useCallback(async () => {
    if (!canAccess) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [dashRes, nasRes, backupRes, alertRes, integRes, cfgRes] = await Promise.all([
        apiFetch<NasDashboardResponse>(`/nas-monitor/dashboard${querySuffix}`),
        apiFetch<{ profiles: NasProfileItem[]; unregisteredDevices: UnregisteredNasDevice[] }>(
          `/nas-monitor/nas${querySuffix}`,
        ),
        apiFetch<{ jobs: NasBackupJobItem[]; runs: NasBackupRunItem[] }>(`/nas-monitor/backups${querySuffix}`),
        apiFetch<{ alerts: NasSecurityAlertItem[] }>(`/nas-monitor/alerts${querySuffix}`),
        apiFetch<{ runs: NasIntegrityRunItem[] }>(`/nas-monitor/integrity${querySuffix}`),
        apiFetch<{ config: NasMonitorConfigItem }>('/nas-monitor/config'),
      ]);
      setDashboard(dashRes);
      setProfiles(nasRes.profiles);
      setUnregistered(nasRes.unregisteredDevices);
      setBackupJobs(backupRes.jobs);
      setBackupRuns(backupRes.runs);
      setAlerts(alertRes.alerts);
      setIntegrityRuns(integRes.runs);
      setConfig(cfgRes.config);
      if (nasRes.unregisteredDevices.length > 0 && !regDeviceId) {
        setRegDeviceId(nasRes.unregisteredDevices[0].id);
      }
      if (nasRes.profiles.length > 0 && !verifyProfileId) {
        setVerifyProfileId(nasRes.profiles[0].id);
      }
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to load NAS Backup Security Monitor');
    } finally {
      setLoading(false);
    }
  }, [canAccess, querySuffix, regDeviceId, verifyProfileId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const storageChartData = useMemo(
    () =>
      profiles.map((p) => {
        const snap = p.storageSnapshots?.[0];
        return {
          name: p.device.name,
          usedPct: snap ? Number(snap.usagePercent.toFixed(1)) : 0,
        };
      }),
    [profiles],
  );

  const backupStatusPie = useMemo(() => {
    if (!dashboard) return [];
    return [
      { name: 'Success', value: dashboard.kpis.backupSuccess, color: '#10b981' },
      { name: 'Failed', value: dashboard.kpis.backupFailed, color: '#f43f5e' },
      { name: 'Running', value: dashboard.kpis.backupRunning, color: '#f59e0b' },
    ].filter((x) => x.value > 0);
  }, [dashboard]);

  if (!canAccess) {
    return (
      <div className="p-6 max-w-3xl mx-auto">
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-6 flex items-start gap-4">
          <Lock className="w-6 h-6 text-rose-400 shrink-0 mt-0.5" />
          <div>
            <h2 className="text-lg font-semibold text-rose-300">ไม่มีสิทธิ์เข้าถึง (Access Restricted)</h2>
            <p className="text-sm text-[var(--nims-muted)] mt-1">
              โมดูล NAS Backup Security Monitor (NBSM) สงวนสิทธิ์เฉพาะ Network Engineer, Site Admin และ Super Admin เท่านั้น
            </p>
          </div>
        </div>
      </div>
    );
  }

  async function handleRegisterNas(e: React.FormEvent) {
    e.preventDefault();
    if (!regDeviceId) return;
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      await apiFetch('/nas-monitor/nas', {
        method: 'POST',
        body: JSON.stringify({
          deviceId: regDeviceId,
          platform: regPlatform,
          monitoringProtocol: regProtocol,
          backupRole: regRole,
          readOnlyUsername: regUsername || null,
          monitoringSecret: regSecret || null,
          department: regDept || null,
        }),
      });
      setRegSecret('');
      setNoticeMsg('ลงทะเบียน NAS สำหรับตรวจสอบแบบ Read-Only เรียบร้อยแล้ว');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'ไม่สามารถลงทะเบียน NAS ได้');
    }
  }

  async function handlePollNas(profileId: string) {
    setErrorMsg(null);
    try {
      await apiFetch(`/nas-monitor/nas/${profileId}/poll`, { method: 'POST' });
      setNoticeMsg('ตรวจเช็กสถานะ NAS (Read-Only) สำเร็จ');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'ไม่สามารถตรวจเช็ก NAS ได้');
    }
  }

  async function handleCreateJob(e: React.FormEvent) {
    e.preventDefault();
    const targetSite = selectedSiteId || dashboard?.sites[0]?.id;
    if (!targetSite || !newJobName.trim()) return;
    setErrorMsg(null);
    try {
      await apiFetch('/nas-monitor/backups/jobs', {
        method: 'POST',
        body: JSON.stringify({
          siteId: targetSite,
          jobName: newJobName.trim(),
          sourceName: newJobSource.trim() || 'Primary NAS',
          destinationName: newJobDest.trim() || 'Backup NAS',
          sourcePath: newJobSourcePath.trim(),
          destinationPath: newJobDestPath.trim(),
          fileNamePattern: newJobFilePattern.trim() || null,
          backupType: newJobType,
          checkIntervalMin: Number(newJobIntervalMin),
          dailyCheckTime: newJobScheduleMode === 'DAILY_TIME' ? newJobDailyTime.trim() || '08:00' : null,
          maxFileAgeHours: Number(newJobMaxAgeHours),
        }),
      });
      setNewJobName('');
      setNoticeMsg('เพิ่มรายการตรวจสอบ Backup Job เรียบร้อยแล้ว');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'ไม่สามารถสร้าง Backup Job ได้');
    }
  }

  function openEditJob(j: NasBackupJobItem) {
    setEditingJob(j);
    setEditJobName(j.jobName);
    setEditJobSource(j.sourceName);
    setEditJobDest(j.destinationName);
    setEditJobDestPath(j.destinationPath);
    setEditJobPattern(j.fileNamePattern || '');
    setEditJobScheduleMode(j.dailyCheckTime ? 'DAILY_TIME' : 'INTERVAL');
    setEditJobIntervalMin(j.checkIntervalMin ?? 15);
    setEditJobDailyTime(j.dailyCheckTime || '08:00');
    setEditJobMaxAgeHours(j.maxFileAgeHours ?? 24);
  }

  async function handleSaveEditJob(e: React.FormEvent) {
    e.preventDefault();
    if (!editingJob) return;
    setErrorMsg(null);
    try {
      await apiFetch(`/nas-monitor/backups/jobs/${editingJob.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          jobName: editJobName.trim(),
          sourceName: editJobSource.trim(),
          destinationName: editJobDest.trim(),
          destinationPath: editJobDestPath.trim(),
          fileNamePattern: editJobPattern.trim() || null,
          checkIntervalMin: Number(editJobIntervalMin),
          dailyCheckTime: editJobScheduleMode === 'DAILY_TIME' ? editJobDailyTime.trim() || '08:00' : null,
          maxFileAgeHours: Number(editJobMaxAgeHours),
        }),
      });
      setEditingJob(null);
      setNoticeMsg('แก้ไขข้อมูล Backup Job เรียบร้อยแล้ว');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'ไม่สามารถแก้ไข Backup Job ได้');
    }
  }

  function openEditStorage(p: NasProfileItem) {
    const snap = p.storageSnapshots?.[0];
    setEditingStorageProfile(p);
    setEditRaidStatus(snap?.raidStatus || 'HEALTHY');
    setEditSmartStatus(snap?.smartStatus || 'PASSED');
    setEditDiskTemp(snap?.maxDiskTempC != null ? String(snap.maxDiskTempC) : '38');
    setEditSnapshotCount(snap ? String(snap.snapshotCount) : '0');
    setEditTotalGb(snap ? String(Math.round(snap.totalCapacityBytes / (1024 * 1024 * 1024))) : '4000');
    setEditUsedGb(snap ? String(Math.round(snap.usedBytes / (1024 * 1024 * 1024))) : '1200');
  }

  async function handleSaveStorageSnapshot(e: React.FormEvent) {
    e.preventDefault();
    if (!editingStorageProfile) return;
    setErrorMsg(null);
    try {
      const totalBytes = Math.max(1, Number(editTotalGb)) * 1024 * 1024 * 1024;
      const usedBytes = Math.max(0, Number(editUsedGb)) * 1024 * 1024 * 1024;
      await apiFetch('/nas-monitor/storage/snapshots', {
        method: 'POST',
        body: JSON.stringify({
          nasProfileId: editingStorageProfile.id,
          raidStatus: editRaidStatus.trim() || 'HEALTHY',
          smartStatus: editSmartStatus.trim() || 'PASSED',
          maxDiskTempC: editDiskTemp ? Number(editDiskTemp) : null,
          snapshotCount: Number(editSnapshotCount || 0),
          totalCapacityBytes: totalBytes,
          usedBytes,
        }),
      });
      setEditingStorageProfile(null);
      setNoticeMsg('อัปเดตข้อมูลสุขภาพ Storage เรียบร้อยแล้ว');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'ไม่สามารถอัปเดตสุขภาพ Storage ได้');
    }
  }

  async function handleCheckJobNow(jobId: string, jobName: string) {
    setErrorMsg(null);
    try {
      const res = await apiFetch<{
        job: NasBackupJobItem;
        matchedFiles?: Array<{ name: string; sizeBytes: number; modifiedAt: string }>;
      }>(`/nas-monitor/backups/jobs/${jobId}/check`, {
        method: 'POST',
        body: JSON.stringify({ maxAgeHours: 24 }),
      });
      setLastCheckedFiles({ jobName, files: res.matchedFiles || [] });
      setNoticeMsg(`ตรวจเช็กงาน "${jobName}" เสร็จแล้ว — สถานะล่าสุด: ${res.job.lastStatus}`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'ไม่สามารถตรวจเช็กงาน Backup ได้');
    }
  }

  async function handleDeleteJob(jobId: string, jobName: string) {
    if (!window.confirm(`ยืนยันลบรายการเฝ้าระวัง Backup Job "${jobName}" ออกจากระบบ NIMS? (ไม่กระทบไฟล์จริงบน NAS)`)) {
      return;
    }
    setErrorMsg(null);
    try {
      await apiFetch(`/nas-monitor/backups/jobs/${jobId}`, { method: 'DELETE' });
      setNoticeMsg(`ลบรายการ Backup Job "${jobName}" เรียบร้อยแล้ว`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'ไม่สามารถลบ Backup Job ได้');
    }
  }

  async function handleToggleStorageMute(p: NasProfileItem) {
    setErrorMsg(null);
    const nextMuted = !p.storageAlertMuted;
    try {
      await apiFetch(`/nas-monitor/nas/${p.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ storageAlertMuted: nextMuted }),
      });
      setNoticeMsg(
        nextMuted
          ? `ปิดแจ้งเตือน Storage สำหรับ ${p.device.name} แล้ว`
          : `เปิดแจ้งเตือน Storage สำหรับ ${p.device.name} (เตือนไม่เกิน 24 ชม./ครั้ง)`,
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'ไม่สามารถเปลี่ยนสถานะแจ้งเตือน Storage ได้');
    }
  }

  async function handleResolveAllAlerts() {
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ resolvedCount: number }>(`/nas-monitor/alerts/resolve-all${querySuffix}`, {
        method: 'POST',
      });
      setNoticeMsg(`ปิดการแจ้งเตือนทั้งหมด (${res.resolvedCount} รายการ) เรียบร้อยแล้ว`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'ไม่สามารถปิดการแจ้งเตือนทั้งหมดได้');
    }
  }

  async function handleAlertStatus(alertId: string, status: 'ACKNOWLEDGED' | 'INVESTIGATING' | 'RESOLVED') {
    setErrorMsg(null);
    try {
      await apiFetch(`/nas-monitor/alerts/${alertId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setNoticeMsg(`อัปเดตสถานะการแจ้งเตือนเป็น ${status} แล้ว`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'ไม่สามารถอัปเดต Alert ได้');
    }
  }

  function openEditNas(p: NasProfileItem) {
    setEditingProfile(p);
    setEditName(p.device.name);
    setEditIp(p.device.managementIp || '');
    setEditPlatform(p.platform);
    setEditProtocol(p.monitoringProtocol);
    setEditRole((p.backupRole as 'SOURCE' | 'DESTINATION' | 'BOTH') || 'SOURCE');
    setEditUsername(p.readOnlyUsername || '');
    setEditSecret('');
    setEditDept(p.department || '');
  }

  async function handleSaveEditNas(e: React.FormEvent) {
    e.preventDefault();
    if (!editingProfile) return;
    setErrorMsg(null);
    try {
      await apiFetch(`/nas-monitor/nas/${editingProfile.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editName.trim(),
          managementIp: editIp.trim() || null,
          platform: editPlatform,
          monitoringProtocol: editProtocol,
          backupRole: editRole,
          readOnlyUsername: editUsername.trim() || null,
          ...(editSecret.trim() ? { monitoringSecret: editSecret.trim() } : {}),
          department: editDept.trim() || null,
        }),
      });
      setEditingProfile(null);
      setEditSecret('');
      setNoticeMsg('อัปเดตข้อมูลและ IP ของ NAS เรียบร้อยแล้ว');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'ไม่สามารถแก้ไขข้อมูล NAS ได้');
    }
  }

  async function handleTestPath(overridePath?: string) {
    const target = (overridePath ?? verifyPath).trim();
    if (!target) return;
    if (overridePath) {
      setVerifyPath(overridePath);
    }
    setErrorMsg(null);
    setPathTestResult(null);
    try {
      const res = await apiFetch<{
        accessible: boolean;
        targetPath: string;
        parentPath?: string | null;
        totalTopLevelEntries: number;
        suspiciousFilesFound: string[];
        sampleItems: Array<{
          name: string;
          fullPath?: string;
          type: string;
          sizeBytes?: number;
          modifiedAt?: string;
        }>;
      }>('/nas-monitor/test-path', {
        method: 'POST',
        body: JSON.stringify({ targetPath: target }),
      });
      setPathTestResult(res);
      setNoticeMsg(`เข้าถึง Path ${res.targetPath} แบบ Read-Only สำเร็จ (พบ ${res.totalTopLevelEntries} รายการ)`);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'ไม่สามารถเข้าถึง Path ได้';
      setPathTestResult({ accessible: false, targetPath: target, error: msg });
      setErrorMsg(msg);
    }
  }

  async function handleCollectStorageFromPath(e: React.FormEvent) {
    e.preventDefault();
    if (!verifyProfileId || !verifyPath.trim()) return;
    setErrorMsg(null);
    try {
      await apiFetch('/nas-monitor/storage/collect-path', {
        method: 'POST',
        body: JSON.stringify({
          nasProfileId: verifyProfileId,
          sharePath: verifyPath.trim(),
        }),
      });
      setNoticeMsg(`ดึงข้อมูลความจุ Storage จาก ${verifyPath.trim()} สำเร็จ`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'ไม่สามารถดึงข้อมูล Storage จาก Path ได้');
    }
  }

  async function handleRunIntegrity(e: React.FormEvent) {
    e.preventDefault();
    if (!verifyProfileId || verifyingIntegrity) return;
    setVerifyingIntegrity(true);
    setErrorMsg(null);
    try {
      await apiFetch('/nas-monitor/integrity/verify', {
        method: 'POST',
        body: JSON.stringify({
          nasProfileId: verifyProfileId,
          targetPath: verifyPath,
        }),
      });
      setNoticeMsg('ตรวจสอบความถูกต้อง (SHA-256 Read-Only) เสร็จสมบูรณ์');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'ตรวจสอบความถูกต้องไม่สำเร็จ');
    } finally {
      setVerifyingIntegrity(false);
    }
  }

  async function handleDeleteIntegrityRun(runId: string) {
    setErrorMsg(null);
    try {
      await apiFetch(`/nas-monitor/integrity/${runId}`, { method: 'DELETE' });
      setNoticeMsg('ลบประวัติการตรวจแล้ว');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'ไม่สามารถลบประวัติได้');
    }
  }

  async function handleDownloadReport(type: string, format: 'pdf' | 'csv' | 'xlsx') {
    setErrorMsg(null);
    try {
      const url = `/api/nas-monitor/reports/export?type=${type}&format=${format}${
        selectedSiteId ? `&siteId=${encodeURIComponent(selectedSiteId)}` : ''
      }`;
      const res = await fetch(url, { credentials: 'include' });
      if (!res.ok) throw new Error('Report export failed');
      const blob = await res.blob();
      const dlUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = dlUrl;
      a.download = `nbsm-${type.toLowerCase()}.${format}`;
      a.click();
      URL.revokeObjectURL(dlUrl);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ดาวน์โหลดรายงานไม่สำเร็จ');
    }
  }

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
    if (!config) return;
    setErrorMsg(null);
    try {
      await apiFetch('/nas-monitor/config', {
        method: 'PUT',
        body: JSON.stringify({
          storageWarningPct: Number(config.storageWarningPct),
          storageHighPct: Number(config.storageHighPct),
          storageCriticalPct: Number(config.storageCriticalPct),
          backupSizeDropPct: Number(config.backupSizeDropPct),
          backupSizeSpikePct: Number(config.backupSizeSpikePct),
          backupDurationSpikePct: Number(config.backupDurationSpikePct),
          failedLoginThreshold: Number(config.failedLoginThreshold),
          massFileChangeThreshold: Number(config.massFileChangeThreshold),
          suspiciousExtensions: config.suspiciousExtensions,
          integritySampleLimit: Number(config.integritySampleLimit),
          smtpEnabled: config.smtpEnabled,
          smtpHost: config.smtpHost,
          smtpPort: Number(config.smtpPort || 25),
          smtpFrom: config.smtpFrom,
          smtpRecipients: config.smtpRecipients,
          syslogEnabled: config.syslogEnabled,
          syslogHost: config.syslogHost,
          syslogPort: Number(config.syslogPort || 514),
        }),
      });
      setNoticeMsg('บันทึกการตั้งค่าเกณฑ์แจ้งเตือน NBSM เรียบร้อยแล้ว');
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'ไม่สามารถบันทึกการตั้งค่าได้');
    }
  }

  const tabs: Array<{ key: NasTabKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { key: 'dashboard', label: tx('ภาพรวม (Dashboard)', 'Overview (Dashboard)', '概览 (Dashboard)', '概要 (Dashboard)'), icon: Activity },
    { key: 'inventory', label: tx('คลัง NAS', 'NAS Inventory', 'NAS 设备库', 'NAS 台帳'), icon: HardDrive },
    { key: 'backups', label: tx('งาน Backup', 'Backup Jobs', '备份任务', 'バックアップジョブ'), icon: Server },
    { key: 'storage', label: tx('สุขภาพ Storage', 'Storage Health', '存储健康', 'ストレージ状態'), icon: Database },
    { key: 'alerts', label: tx('แจ้งเตือนระบบ', 'Security Alerts', '系统告警', 'システムアラート'), icon: ShieldAlert },
    { key: 'integrity', label: tx('ตรวจความสมบูรณ์', 'Integrity Check', '完整性校验', '整合性チェック'), icon: FileCheck2 },
    { key: 'reports', label: tx('รายงาน Offline', 'Offline Reports', '离线报告', 'オフラインレポート'), icon: Download },
    { key: 'settings', label: tx('ตั้งค่าเกณฑ์', 'Thresholds', '阈值设置', 'しきい値設定'), icon: Settings },
    { key: 'guide', label: tx('คู่มือการใช้งาน', 'User Guide', '使用指南', '利用ガイド'), icon: BookOpen },
  ];

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-[1600px] mx-auto">
      {/* Hero SOC/NOC Header */}
      <div className="relative overflow-hidden rounded-2xl border border-[var(--nims-border)] bg-gradient-to-br from-sky-500/10 via-[var(--nims-surface)] to-emerald-500/10 p-5 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="h-10 w-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
                    NAS Backup Security Monitor (NBSM)
                  </h1>
                  <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full border border-emerald-500/30 bg-emerald-500/15 text-emerald-400">
                    100% OFFLINE • READ-ONLY
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-[var(--nims-muted)]">
                  {tx(
                    'ศูนย์เฝ้าระวังการสำรองข้อมูล NAS สุขภาพดิสก์/RAID ความถูกต้องของไฟล์ และแจ้งเตือนความผิดปกติของระบบ',
                    'Monitor NAS backups, disk/RAID health, file integrity, and security anomalies in read-only mode',
                    '只读监控 NAS 备份任务、磁盘/RAID 健康状态、文件完整性及安全异常告警',
                    'NAS バックアップ、ディスク/RAID 状態、ファイル整合性、セキュリティ異常を監視',
                  )}
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SearchableSelect
              value={selectedSiteId}
              onChange={setSelectedSiteId}
              clearValue=""
              headerTitle={tx('เลือก Site', 'Select Site', '选择站点', 'サイト選択')}
              placeholder={tx('ทุก Site ที่มีสิทธิ์', 'All Permitted Sites', '所有有权限站点', '許可された全サイト')}
              className="min-w-[210px]"
              inputClassName="h-9 text-sm"
              options={[
                { value: '', label: tx('ทุก Site ที่มีสิทธิ์', 'All Permitted Sites', '所有有权限站点', '許可された全サイト') },
                ...(dashboard?.sites || []).map((s) => ({
                  value: s.id,
                  badge: s.siteCode,
                  label: s.siteName,
                  searchText: `${s.siteCode} ${s.siteName}`,
                })),
              ]}
            />

            <button
              type="button"
              onClick={() => setActiveTab('guide')}
              className="h-9 px-3 rounded-xl border border-sky-500/30 bg-sky-500/10 hover:bg-sky-500/20 text-sky-400 text-sm font-medium inline-flex items-center gap-1.5"
            >
              <BookOpen className="w-4 h-4" />
              {tx('วิธีใช้งาน', 'Guide', '使用指南', 'ガイド')}
            </button>

            <button
              type="button"
              onClick={() => void loadAll()}
              className="h-9 px-3 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-surface)] hover:bg-white/5 text-sm inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              {tx('รีเฟรช', 'Refresh', '刷新', '更新')}
            </button>
          </div>
        </div>

        {/* Collapsible Quick Start Strip */}
        <div className="mt-4 pt-3 border-t border-[var(--nims-border)]/70">
          <button
            type="button"
            onClick={() => setShowQuickGuide((v) => !v)}
            className="text-xs font-semibold text-sky-400 inline-flex items-center gap-1.5 hover:underline"
          >
            <Info className="w-3.5 h-3.5" />
            {tx('เริ่มต้นใช้งานด่วน (4 ขั้นตอน)', 'Quick Start (4 Steps)', '快速入门 (4 步)', 'クイックスタート (4ステップ)')}
            {showQuickGuide ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          {showQuickGuide && (
            <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5 text-xs">
              <div className="rounded-xl border border-[var(--nims-border)] bg-[var(--nims-surface)]/80 p-3">
                <span className="font-bold text-sky-400">{tx('1. เพิ่ม NAS ในคลังอุปกรณ์', '1. Add NAS to Inventory', '1. 添加 NAS 到设备库', '1. NAS を資産台帳に追加')}</span>
                <p className="text-[var(--nims-muted)] mt-0.5">
                  {tx('ไปที่เมนู คลังอุปกรณ์ Network แล้วเพิ่มอุปกรณ์โดยเลือกหมวดหมู่ NAS', 'Go to Device Inventory and add a device under category NAS', '前往设备库菜单，选择 NAS 类别添加设备', '資産台帳でカテゴリ NAS として機器を追加')}
                </p>
              </div>
              <div className="rounded-xl border border-[var(--nims-border)] bg-[var(--nims-surface)]/80 p-3">
                <span className="font-bold text-emerald-400">{tx('2. ลงทะเบียน Read-Only', '2. Register Read-Only Profile', '2. 注册只读监控账号', '2. 読み取り専用で登録')}</span>
                <p className="text-[var(--nims-muted)] mt-0.5">
                  {tx('เข้าแท็บ คลัง NAS เลือก NAS และใส่บัญชี Read-Only (ห้ามใช้ root/admin)', 'Open NAS Inventory tab and enter Read-Only credentials (no root/admin)', '在 NAS 设备库选项卡选择 NAS 并填写只读账号 (禁止 root/admin)', 'NAS 台帳タブで NAS を選び、読み取り専用アカウントを設定')}
                </p>
              </div>
              <div className="rounded-xl border border-[var(--nims-border)] bg-[var(--nims-surface)]/80 p-3">
                <span className="font-bold text-amber-400">{tx('3. ผูกงาน Backup & ตรวจเช็ก', '3. Add Backup Jobs & Verify', '3. 绑定备份任务与校验', '3. ジョブ登録と整合性確認')}</span>
                <p className="text-[var(--nims-muted)] mt-0.5">
                  {tx('เพิ่มงานในแท็บ งาน Backup และรันเช็กความสมบูรณ์ SHA-256 แบบ Read-Only', 'Add jobs in Backup Jobs tab and run read-only SHA-256 integrity checks', '在备份任务中添加任务并运行只读 SHA-256 完整性检查', 'ジョブを追加し、読み取り専用 SHA-256 整合性チェックを実行')}
                </p>
              </div>
              <div className="rounded-xl border border-[var(--nims-border)] bg-[var(--nims-surface)]/80 p-3">
                <span className="font-bold text-rose-400">{tx('4. เฝ้าระวัง & ออกรายงาน', '4. Monitor & Export Reports', '4. 实时告警与离线报告', '4. 監視とオフライン出力')}</span>
                <p className="text-[var(--nims-muted)] mt-0.5">
                  {tx('ติดตามแจ้งเตือนความผิดปกติ และดาวน์โหลดรายงาน PDF / CSV / Excel แบบ Offline', 'Track anomaly alerts and export offline PDF / CSV / Excel reports', '跟踪异常告警并离线导出 PDF / CSV / Excel 报告', '異常アラートを監視し PDF / CSV / Excel をオフライン出力')}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Sub-navigation Pills */}
      <div className="flex flex-wrap gap-1.5 rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-1.5">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`px-3 py-2 rounded-xl text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 transition-all ${
                active
                  ? 'bg-sky-500/20 text-sky-400 border border-sky-500/40 shadow-sm'
                  : 'text-[var(--nims-muted)] hover:text-[var(--nims-text)] hover:bg-white/5 border border-transparent'
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
              {tab.key === 'alerts' && (dashboard?.kpis.openSecurityAlerts || 0) > 0 && (
                <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-rose-500 text-white font-bold">
                  {dashboard?.kpis.openSecurityAlerts}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
      {noticeMsg && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{noticeMsg}</span>
        </div>
      )}

      {/* TAB 1: DASHBOARD */}
      {activeTab === 'dashboard' && dashboard && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
            <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-4 border-t-2 border-t-sky-500">
              <div className="flex items-center justify-between text-xs text-[var(--nims-muted)]">
                <span>{tx('NAS ทั้งหมด', 'Total NAS', 'NAS 总数', 'NAS 総数')}</span>
                <HardDrive className="w-4 h-4 text-sky-400" />
              </div>
              <div className="text-2xl font-bold mt-2">{dashboard.kpis.totalNas}</div>
              <div className="text-xs mt-1">
                <span className="text-emerald-400 font-medium">{dashboard.kpis.onlineNas} Online</span>
                {' • '}
                <span className="text-rose-400 font-medium">{dashboard.kpis.offlineNas} Offline</span>
              </div>
            </div>

            <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-4 border-t-2 border-t-emerald-500">
              <div className="flex items-center justify-between text-xs text-[var(--nims-muted)]">
                <span>{tx('สถานะงาน Backup', 'Backup Status', '备份任务状态', 'バックアップ状態')}</span>
                <Server className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="text-2xl font-bold mt-2 flex items-baseline gap-2">
                <span className="text-emerald-400">{dashboard.kpis.backupSuccess}</span>
                <span className="text-xs text-[var(--nims-muted)]">OK</span>
                <span className="text-rose-400">{dashboard.kpis.backupFailed}</span>
                <span className="text-xs text-[var(--nims-muted)]">Fail</span>
              </div>
              <div className="text-xs text-amber-400 mt-1">{tx('กำลังทำงาน:', 'Running:', '运行中:', '実行中:')} {dashboard.kpis.backupRunning}</div>
            </div>

            <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-4 border-t-2 border-t-amber-500">
              <div className="flex items-center justify-between text-xs text-[var(--nims-muted)]">
                <span>{tx('อายุ Backup ล่าสุด', 'Latest Backup Age', '最近备份耗时', '最新バックアップ経過')}</span>
                <Clock className="w-4 h-4 text-amber-400" />
              </div>
              <div className="text-2xl font-bold mt-2">
                {dashboard.kpis.backupAgeHours != null ? `${dashboard.kpis.backupAgeHours} ${tx('ชม.', 'h', '小时', '時間')}` : 'N/A'}
              </div>
              <div className="text-[11px] text-[var(--nims-muted)] truncate mt-1">
                {dashboard.kpis.lastBackupTime ? formatThaiTimeDate(dashboard.kpis.lastBackupTime) : tx('ยังไม่มีประวัติ', 'No history yet', '暂无记录', '履歴なし')}
              </div>
            </div>

            <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-4 border-t-2 border-t-cyan-500">
              <div className="flex items-center justify-between text-xs text-[var(--nims-muted)]">
                <span>{tx('พื้นที่ใช้งาน / ทั้งหมด', 'Storage Used / Total', '已用空间 / 总容量', '使用容量 / 合計')}</span>
                <Database className="w-4 h-4 text-cyan-400" />
              </div>
              <div className="text-xl font-bold mt-2">{formatBytes(dashboard.kpis.usedStorageBytes)}</div>
              <div className="text-[11px] text-[var(--nims-muted)] mt-1">
                {tx('จาก', 'of', '共', '/')} {formatBytes(dashboard.kpis.totalCapacityBytes)} ({tx('ว่าง', 'Free', '可用', '空き')} {formatBytes(dashboard.kpis.availableStorageBytes)})
              </div>
            </div>

            <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-4 border-t-2 border-t-indigo-500">
              <div className="flex items-center justify-between text-xs text-[var(--nims-muted)]">
                <span>{tx('RAID & สุขภาพดิสก์', 'RAID & Disk Health', 'RAID 与磁盘健康', 'RAID & ディスク状態')}</span>
                <Activity className="w-4 h-4 text-indigo-400" />
              </div>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                <span className={`text-xs px-2 py-0.5 rounded-md border ${statusPillClass(dashboard.kpis.raidStatus)}`}>
                  RAID: {dashboard.kpis.raidStatus}
                </span>
                <span className={`text-xs px-2 py-0.5 rounded-md border ${statusPillClass(dashboard.kpis.diskHealth)}`}>
                  Disk: {dashboard.kpis.diskHealth}
                </span>
              </div>
            </div>

            <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-4 border-t-2 border-t-rose-500">
              <div className="flex items-center justify-between text-xs text-[var(--nims-muted)]">
                <span>Integrity & Security</span>
                <ShieldAlert className="w-4 h-4 text-rose-400" />
              </div>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                <span className={`text-xs px-2 py-0.5 rounded-md border ${statusPillClass(dashboard.kpis.integrityStatus)}`}>
                  {dashboard.kpis.integrityStatus}
                </span>
                <span
                  className={`text-xs px-2 py-0.5 rounded-md border ${
                    dashboard.kpis.openSecurityAlerts > 0
                      ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                      : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                  }`}
                >
                  Alerts: {dashboard.kpis.openSecurityAlerts}
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-5">
              <h3 className="text-sm font-semibold mb-4">{tx('อัตราการใช้พื้นที่จัดเก็บของ NAS (%)', 'NAS Storage Utilization (%)', 'NAS 存储使用率 (%)', 'NAS ストレージ使用率 (%)')}</h3>
              <div className="h-64">
                {storageChartData.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-xs text-[var(--nims-muted)] gap-2">
                    <Database className="w-8 h-8 opacity-40" />
                    <span>{tx('ยังไม่มีข้อมูล Storage Snapshot — ลงทะเบียน NAS เพื่อเริ่มเก็บข้อมูล', 'No storage snapshots yet — register a NAS to begin monitoring', '暂无存储快照 — 请先注册 NAS 设备', 'ストレージスナップショットがありません')}</span>
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={storageChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                      <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                      <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0f172a',
                          borderColor: 'rgba(148,163,184,0.2)',
                          borderRadius: '10px',
                          color: '#f8fafc',
                        }}
                      />
                      <Bar dataKey="usedPct" name="Used (%)" fill="#38bdf8" radius={[8, 8, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-5">
              <h3 className="text-sm font-semibold mb-4">{tx('สัดส่วนผลลัพธ์งาน Backup', 'Backup Job Status Distribution', '备份任务结果分布', 'バックアップジョブ結果内訳')}</h3>
              <div className="h-64">
                {backupStatusPie.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-xs text-[var(--nims-muted)] gap-2">
                    <Server className="w-8 h-8 opacity-40" />
                    <span>{tx('ยังไม่มีงาน Backup ที่ลงทะเบียน', 'No backup jobs registered yet', '暂未注册备份任务', 'バックアップジョブが未登録です')}</span>
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={backupStatusPie} dataKey="value" nameKey="name" innerRadius={48} outerRadius={84} paddingAngle={4}>
                        {backupStatusPie.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0f172a',
                          borderColor: 'rgba(148,163,184,0.2)',
                          borderRadius: '10px',
                          color: '#f8fafc',
                        }}
                      />
                      <Legend />
                    </PieChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-5">
            <h3 className="text-sm font-semibold mb-3">{tx('การแจ้งเตือนความปลอดภัยที่รอตรวจสอบ (Human Review Required)', 'Pending Security Alerts (Human Review Required)', '待处理安全告警 (需人工确认)', '未確認セキュリティアラート (要確認)')}</h3>
            {dashboard.openAlerts.length === 0 ? (
              <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4 text-xs text-emerald-400 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4" />
                <span>{tx('ไม่พบการแจ้งเตือนผิดปกติในขณะนี้', 'No open security alerts at this time', '当前无异常安全告警', '現在異常アラートはありません')}</span>
              </div>
            ) : (
              <div className="space-y-2.5">
                {dashboard.openAlerts.slice(0, 6).map((a) => (
                  <div
                    key={a.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)]/50 p-3.5"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className={`text-[11px] px-2 py-0.5 rounded-md border font-semibold ${statusPillClass(a.severity)}`}>
                          {a.severity}
                        </span>
                        <span className="text-sm font-semibold">{a.title}</span>
                      </div>
                      <p className="text-xs text-[var(--nims-muted)] mt-1">{a.description}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleAlertStatus(a.id, 'ACKNOWLEDGED')}
                      className="text-xs px-3 py-1.5 rounded-lg border border-sky-500/30 bg-sky-500/10 text-sky-400 hover:bg-sky-500/20 shrink-0 font-medium"
                    >
                      รับทราบ (Acknowledge)
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: NAS INVENTORY */}
      {activeTab === 'inventory' && (
        <div className="space-y-5">
          <form
            onSubmit={handleRegisterNas}
            className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-5 space-y-4"
          >
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Plus className="w-4 h-4 text-sky-400" />
              {tx('ลงทะเบียนอุปกรณ์ NAS จากคลัง NIMS (Read-Only Monitoring)', 'Register NAS Device from NIMS Inventory (Read-Only Monitoring)', '从 NIMS 资产库注册 NAS 设备 (只读监控)', 'NIMS 資産台帳から NAS を登録 (読み取り専用監視)')}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-3">
              <SearchableSelect
                value={regDeviceId}
                onChange={setRegDeviceId}
                clearValue=""
                required
                headerTitle="เลือก NAS จากคลังอุปกรณ์ NIMS"
                placeholder="-- พิมพ์ค้นหาชื่อ / IP / Site --"
                className="lg:col-span-2"
                options={unregistered.map((d) => ({
                  value: d.id,
                  badge: `[${d.site.siteCode}]`,
                  label: d.name,
                  meta: d.managementIp || 'No IP',
                  searchText: `${d.site.siteCode} ${d.name} ${d.managementIp || ''}`,
                }))}
              />

              <SearchableSelect
                value={regPlatform}
                onChange={(next) => setRegPlatform(next as typeof regPlatform)}
                clearable={false}
                showSearchIcon={false}
                headerTitle="แพลตฟอร์ม NAS"
                options={[
                  { value: 'SYNOLOGY', label: 'Synology NAS' },
                  { value: 'QNAP', label: 'QNAP NAS' },
                  { value: 'LINUX_NAS', label: 'Generic Linux NAS' },
                  { value: 'RSYNC_SERVER', label: 'Rsync Backup Server' },
                ]}
              />

              <SearchableSelect
                value={regProtocol}
                onChange={(next) => setRegProtocol(next as typeof regProtocol)}
                clearable={false}
                showSearchIcon={false}
                headerTitle="โปรโตคอล"
                options={[
                  { value: 'SNMPV3', label: 'SNMPv3' },
                  { value: 'SSH_RO', label: 'SSH (Read-Only)' },
                  { value: 'NAS_API_RO', label: 'NAS API (Read-Only)' },
                  { value: 'RSYNC_LOG', label: 'Rsync Logs' },
                  { value: 'SYSLOG', label: 'Syslog' },
                  { value: 'SMB_NFS_RO', label: 'SMB/NFS (Read-Only)' },
                ]}
              />

              <SearchableSelect
                value={regRole}
                onChange={(next) => setRegRole(next as typeof regRole)}
                clearable={false}
                showSearchIcon={false}
                headerTitle="บทบาท"
                options={[
                  { value: 'SOURCE', label: 'Source NAS' },
                  { value: 'DESTINATION', label: 'Destination NAS' },
                  { value: 'BOTH', label: 'Source & Destination' },
                ]}
              />

              <input
                type="text"
                value={regUsername}
                onChange={(e) => setRegUsername(e.target.value)}
                placeholder="บัญชี Read-Only (ห้าม root/admin)"
                className="h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3 text-sm"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input
                type="text"
                value={regDept}
                onChange={(e) => setRegDept(e.target.value)}
                placeholder="แผนก / ผู้รับผิดชอบ"
                className="h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3 text-sm"
              />
              <input
                type="password"
                value={regSecret}
                onChange={(e) => setRegSecret(e.target.value)}
                placeholder="Read-only API Token / SNMPv3 Key (เข้ารหัส AES-256-GCM)"
                className="h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3 text-sm"
              />
              <button
                type="submit"
                disabled={!regDeviceId}
                className="h-9 px-4 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white text-sm font-medium"
              >
                ลงทะเบียน NAS
              </button>
            </div>
          </form>

          <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="border-b border-[var(--nims-border)] text-[var(--nims-muted)]">
                <tr>
                  <th className="p-3.5">ชื่อ NAS</th>
                  <th className="p-3.5">Site</th>
                  <th className="p-3.5">IP / รุ่น</th>
                  <th className="p-3.5">แพลตฟอร์ม</th>
                  <th className="p-3.5">บทบาท</th>
                  <th className="p-3.5">โปรโตคอล (RO)</th>
                  <th className="p-3.5">สถานะ</th>
                  <th className="p-3.5">เช็กล่าสุด</th>
                  <th className="p-3.5">ดำเนินการ</th>
                </tr>
              </thead>
              <tbody>
                {profiles.map((p) => (
                  <tr key={p.id} className="border-b border-[var(--nims-border)]/60 hover:bg-white/[0.02]">
                    <td className="p-3.5 font-medium">{p.device.name}</td>
                    <td className="p-3.5">{p.device.site?.siteCode || '-'}</td>
                    <td className="p-3.5 font-mono text-xs">
                      {p.device.managementIp || '-'}
                      <div className="text-[var(--nims-muted)]">{p.device.model || p.device.vendor || '-'}</div>
                    </td>
                    <td className="p-3.5">{p.platform}</td>
                    <td className="p-3.5">{p.backupRole}</td>
                    <td className="p-3.5">
                      {p.monitoringProtocol}
                      {p.readOnlyUsername && (
                        <div className="text-[11px] text-[var(--nims-muted)]">user: {p.readOnlyUsername}</div>
                      )}
                    </td>
                    <td className="p-3.5">
                      <span className={`text-xs px-2 py-0.5 rounded-md border ${statusPillClass(p.monitoringStatus)}`}>
                        {p.monitoringStatus}
                      </span>
                    </td>
                    <td className="p-3.5 text-xs text-[var(--nims-muted)]">
                      {p.lastCheckAt ? formatThaiTimeDate(p.lastCheckAt) : 'ยังไม่เคยเช็ก'}
                    </td>
                    <td className="p-3.5 flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditNas(p)}
                        className="px-3 py-1 rounded-lg border border-sky-500/30 bg-sky-500/10 hover:bg-sky-500/20 text-sky-400 text-xs font-medium"
                      >
                        แก้ไข IP/ข้อมูล
                      </button>
                      <button
                        type="button"
                        onClick={() => void handlePollNas(p.id)}
                        className="px-3 py-1 rounded-lg border border-[var(--nims-border)] hover:bg-white/5 text-xs font-medium"
                      >
                        Poll Now
                      </button>
                    </td>
                  </tr>
                ))}
                {profiles.length === 0 && (
                  <tr>
                    <td colSpan={9} className="p-8 text-center text-xs text-[var(--nims-muted)]">
                      ยังไม่มี NAS ที่ลงทะเบียนใน NBSM — กรุณาเพิ่มอุปกรณ์หมวดหมู่ <b>NAS</b> ในเมนูคลังอุปกรณ์ Network ก่อน แล้วเลือกจากช่องด้านบน
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {editingProfile && (
            <form
              onSubmit={handleSaveEditNas}
              className="rounded-2xl border border-sky-500/40 bg-[var(--nims-surface)] p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-sky-400">
                  แก้ไขข้อมูล NAS: {editingProfile.device.name}
                </h3>
                <button
                  type="button"
                  onClick={() => setEditingProfile(null)}
                  className="text-xs text-[var(--nims-muted)] hover:text-white"
                >
                  ยกเลิก
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
                <label className="space-y-1">
                  <span className="text-xs text-[var(--nims-muted)]">ชื่อ NAS</span>
                  <input
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    required
                    className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-[var(--nims-muted)]">Management IP Address</span>
                  <input
                    type="text"
                    value={editIp}
                    onChange={(e) => setEditIp(e.target.value)}
                    placeholder="เช่น 191.20.110.14"
                    className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-[var(--nims-muted)]">แพลตฟอร์ม</span>
                  <SearchableSelect
                    value={editPlatform}
                    onChange={(next) => setEditPlatform(next as typeof editPlatform)}
                    clearable={false}
                    showSearchIcon={false}
                    headerTitle="แพลตฟอร์ม"
                    options={[
                      { value: 'SYNOLOGY', label: 'Synology NAS' },
                      { value: 'QNAP', label: 'QNAP NAS' },
                      { value: 'LINUX_NAS', label: 'Generic Linux NAS' },
                      { value: 'RSYNC_SERVER', label: 'Rsync Backup Server' },
                    ]}
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-[var(--nims-muted)]">โปรโตคอล (Read-Only)</span>
                  <SearchableSelect
                    value={editProtocol}
                    onChange={(next) => setEditProtocol(next as typeof editProtocol)}
                    clearable={false}
                    showSearchIcon={false}
                    headerTitle="โปรโตคอล (Read-Only)"
                    options={[
                      { value: 'SNMPV3', label: 'SNMPv3' },
                      { value: 'SSH_RO', label: 'SSH (Read-Only)' },
                      { value: 'NAS_API_RO', label: 'NAS API (Read-Only)' },
                      { value: 'RSYNC_LOG', label: 'Rsync Logs' },
                      { value: 'SYSLOG', label: 'Syslog' },
                      { value: 'SMB_NFS_RO', label: 'SMB/NFS (Read-Only)' },
                    ]}
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-[var(--nims-muted)]">บทบาท</span>
                  <SearchableSelect
                    value={editRole}
                    onChange={(next) => setEditRole(next as typeof editRole)}
                    clearable={false}
                    showSearchIcon={false}
                    headerTitle="บทบาท"
                    options={[
                      { value: 'SOURCE', label: 'Source NAS' },
                      { value: 'DESTINATION', label: 'Destination NAS' },
                      { value: 'BOTH', label: 'Source & Destination' },
                    ]}
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-[var(--nims-muted)]">บัญชี Read-Only</span>
                  <input
                    type="text"
                    value={editUsername}
                    onChange={(e) => setEditUsername(e.target.value)}
                    className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-[var(--nims-muted)]">Password / Token / Key ใหม่ (Read-Only)</span>
                  <input
                    type="password"
                    value={editSecret}
                    onChange={(e) => setEditSecret(e.target.value)}
                    placeholder="เว้นว่างไว้หากไม่ต้องการเปลี่ยน"
                    className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-[var(--nims-muted)]">แผนก / ผู้ดูแล</span>
                  <input
                    type="text"
                    value={editDept}
                    onChange={(e) => setEditDept(e.target.value)}
                    className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3"
                  />
                </label>
                <div className="flex items-end sm:col-span-2 lg:col-span-4">
                  <button
                    type="submit"
                    className="w-full h-9 px-4 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-sm font-medium"
                  >
                    บันทึกการแก้ไข
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      )}

      {/* TAB 3: BACKUP MONITORING & HISTORY */}
      {activeTab === 'backups' && (
        <div className="space-y-5">
          <form
            onSubmit={handleCreateJob}
            className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-5 space-y-3"
          >
            <div className="text-xs text-[var(--nims-muted)]">
              เพิ่มงานติดตามการ Backup (เช่น <b>Server โยนไฟล์มาที่ NAS</b> — ระบบจะเข้าไปสแกนโฟลเดอร์ปลายทางบน NAS แบบ Read-Only เพื่อตรวจว่ามีไฟล์ใหม่เกิดขึ้นใน 24 ชม. หรือไม่)
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-3">
              <input
                type="text"
                value={newJobName}
                onChange={(e) => setNewJobName(e.target.value)}
                placeholder="ชื่องาน Backup (เช่น ERP-Daily)"
                required
                className="h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3 text-sm"
              />
              <input
                type="text"
                value={newJobSource}
                onChange={(e) => setNewJobSource(e.target.value)}
                placeholder="เครื่องต้นทาง (เช่น Server-ERP)"
                className="h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3 text-sm"
              />
              <input
                type="text"
                value={newJobDest}
                onChange={(e) => setNewJobDest(e.target.value)}
                placeholder="NAS ปลายทาง (เช่น QNAP-110.14)"
                className="h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3 text-sm"
              />
              <input
                type="text"
                value={newJobDestPath}
                onChange={(e) => setNewJobDestPath(e.target.value)}
                placeholder="Destination Path (เช่น \\191.20.110.14\test-read)"
                className="h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3 text-sm font-mono"
              />
              <input
                type="text"
                value={newJobFilePattern}
                onChange={(e) => setNewJobFilePattern(e.target.value)}
                placeholder="ชื่อไฟล์ (เช่น ERP_* หรือ *.zip)"
                className="h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3 text-sm font-mono"
              />
              <SearchableSelect
                value={newJobType}
                onChange={(next) => setNewJobType(next as typeof newJobType)}
                clearable={false}
                showSearchIcon={false}
                headerTitle="ประเภท Job"
                options={[
                  { value: 'OTHER', label: 'Server Push / SMB Share' },
                  { value: 'RSYNC', label: 'Rsync' },
                  { value: 'HYPER_BACKUP', label: 'Synology Hyper Backup' },
                  { value: 'HBS3', label: 'QNAP HBS3' },
                  { value: 'SNAPSHOT_REPLICATION', label: 'Snapshot Replication' },
                ]}
              />
              <SearchableSelect
                value={newJobScheduleMode}
                onChange={(next) => setNewJobScheduleMode(next as 'INTERVAL' | 'DAILY_TIME')}
                clearable={false}
                showSearchIcon={false}
                headerTitle="โหมดเวลาเช็ก"
                options={[
                  { value: 'INTERVAL', label: 'เช็กตามรอบความถี่' },
                  { value: 'DAILY_TIME', label: 'เช็กตามเวลาทุกวัน (กี่โมง)' },
                ]}
              />
              {newJobScheduleMode === 'INTERVAL' ? (
                <SearchableSelect
                  value={String(newJobIntervalMin)}
                  onChange={(next) => setNewJobIntervalMin(Number(next))}
                  clearable={false}
                  showSearchIcon={false}
                  headerTitle="ความถี่ในการเช็ก"
                  options={[
                    { value: '5', label: 'เช็กทุก 5 นาที' },
                    { value: '15', label: 'เช็กทุก 15 นาที' },
                    { value: '30', label: 'เช็กทุก 30 นาที' },
                    { value: '60', label: 'เช็กทุก 1 ชั่วโมง' },
                    { value: '360', label: 'เช็กทุก 6 ชั่วโมง' },
                    { value: '1440', label: 'เช็กทุก 24 ชั่วโมง' },
                  ]}
                />
              ) : (
                <input
                  type="time"
                  value={newJobDailyTime}
                  onChange={(e) => setNewJobDailyTime(e.target.value)}
                  className="h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3 text-sm"
                />
              )}
              <button type="submit" className="h-9 px-4 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-sm font-medium lg:col-span-4">
                {tx('เพิ่ม Backup Job', 'Add Backup Job', '添加备份任务', 'バックアップジョブ追加')}
              </button>
            </div>
          </form>

          <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] overflow-x-auto">
            <div className="p-4 border-b border-[var(--nims-border)] text-sm font-semibold">{tx('รายการ Backup Jobs ที่เฝ้าระวัง', 'Monitored Backup Jobs', '已监控的备份任务列表', '監視中のバックアップジョブ')}</div>
            {lastCheckedFiles && (
              <div className="m-4 rounded-xl border border-sky-500/30 bg-sky-500/10 p-3.5 text-xs space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sky-300">
                    ไฟล์ที่ตรวจพบล่าสุดจากงาน &quot;{lastCheckedFiles.jobName}&quot; ({lastCheckedFiles.files.length} ไฟล์)
                  </span>
                  <button
                    type="button"
                    onClick={() => setLastCheckedFiles(null)}
                    className="text-[var(--nims-muted)] hover:text-white"
                  >
                    ปิด
                  </button>
                </div>
                {lastCheckedFiles.files.length === 0 ? (
                  <div className="text-[var(--nims-muted)]">ไม่พบไฟล์ที่ตรงเงื่อนไขในโฟลเดอร์ปลายทาง</div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
                    {lastCheckedFiles.files.map((f) => (
                      <div
                        key={f.name}
                        className="flex items-center justify-between gap-2 rounded-lg bg-black/25 px-2.5 py-1.5 font-mono text-[11px]"
                      >
                        <span className="truncate">📄 {f.name}</span>
                        <span className="text-[var(--nims-muted)] shrink-0">
                          {formatBytes(f.sizeBytes)} • {formatThaiTimeDate(f.modifiedAt)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="border-b border-[var(--nims-border)] text-[var(--nims-muted)]">
                <tr>
                  <th className="p-3.5">{tx('ชื่องาน', 'Job Name', '任务名称', 'ジョブ名')}</th>
                  <th className="p-3.5">{tx('ต้นทาง → ปลายทาง', 'Source → Destination', '源 → 目标', '送信元 → 送信先')}</th>
                  <th className="p-3.5">{tx('ประเภท', 'Type', '类型', '種別')}</th>
                  <th className="p-3.5">{tx('สถานะ', 'Status', '状态', '状態')}</th>
                  <th className="p-3.5">{tx('ไฟล์ล่าสุดที่พบ', 'Latest Matched File', '最新匹配文件', '最新一致ファイル')}</th>
                  <th className="p-3.5">{tx('ขนาดรวม', 'Total Size', '总大小', '合計サイズ')}</th>
                  <th className="p-3.5">{tx('สำเร็จล่าสุด', 'Last Success', '最近成功', '最終成功')}</th>
                  <th className="p-3.5">{tx('จัดการ', 'Actions', '操作', '操作')}</th>
                </tr>
              </thead>
              <tbody>
                {backupJobs.map((j) => {
                  const matchedName = j.lastErrorMessage?.startsWith('Matched: ')
                    ? j.lastErrorMessage.replace('Matched: ', '')
                    : null;
                  return (
                  <tr key={j.id} className="border-b border-[var(--nims-border)]/60 hover:bg-white/[0.02]">
                    <td className="p-3.5 font-medium">{j.jobName}</td>
                    <td className="p-3.5 text-xs">
                      {j.sourceName} ({j.sourcePath}) → {j.destinationName} ({j.destinationPath})
                      {j.fileNamePattern && (
                        <div className="text-[11px] text-sky-400 font-mono mt-0.5">Pattern: {j.fileNamePattern}</div>
                      )}
                    </td>
                    <td className="p-3.5">
                      <div>{j.backupType}</div>
                      <div className="text-[11px] text-[var(--nims-muted)]">
                        {j.dailyCheckTime
                          ? `เช็กทุกวันเวลา ${j.dailyCheckTime} น.`
                          : j.checkIntervalMin && j.checkIntervalMin >= 60
                            ? `เช็กทุก ${j.checkIntervalMin / 60} ชั่วโมง`
                            : `เช็กทุก ${j.checkIntervalMin ?? 15} นาที`}
                      </div>
                    </td>
                    <td className="p-3.5">
                      <span className={`text-xs px-2 py-0.5 rounded-md border ${statusPillClass(j.lastStatus)}`}>
                        {j.lastStatus}
                      </span>
                      {j.lastErrorMessage && !matchedName && (
                        <div className="text-[11px] text-rose-400 mt-1 max-w-[240px]">
                          {j.lastErrorMessage}
                        </div>
                      )}
                    </td>
                    <td className="p-3.5 font-mono text-xs text-emerald-400">
                      {matchedName ? `📄 ${matchedName}` : '-'}
                    </td>
                    <td className="p-3.5">{formatBytes(j.lastSizeBytes)}</td>
                    <td className="p-3.5 text-xs text-[var(--nims-muted)]">
                      {j.lastSuccessAt ? formatThaiTimeDate(j.lastSuccessAt) : '-'}
                    </td>
                    <td className="p-3.5 flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleCheckJobNow(j.id, j.jobName)}
                        className="px-2.5 py-1 rounded-lg border border-sky-500/30 bg-sky-500/10 hover:bg-sky-500/20 text-sky-400 text-xs font-medium"
                      >
                        เช็กเลย
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditJob(j)}
                        className="px-2.5 py-1 rounded-lg border border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 text-xs font-medium"
                      >
                        แก้ไข
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteJob(j.id, j.jobName)}
                        className="px-2.5 py-1 rounded-lg border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 text-xs font-medium"
                      >
                        ลบ
                      </button>
                    </td>
                  </tr>
                  );
                })}
                {backupJobs.length === 0 && (
                  <tr>
                    <td colSpan={8} className="p-6 text-center text-xs text-[var(--nims-muted)]">
                      ยังไม่มี Backup Job ในระบบ
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {editingJob && (
            <form
              onSubmit={handleSaveEditJob}
              className="rounded-2xl border border-amber-500/40 bg-[var(--nims-surface)] p-5 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-amber-400">แก้ไข Backup Job: {editingJob.jobName}</h3>
                <button
                  type="button"
                  onClick={() => setEditingJob(null)}
                  className="text-xs text-[var(--nims-muted)] hover:text-white"
                >
                  ยกเลิก
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-sm">
                <input
                  type="text"
                  value={editJobName}
                  onChange={(e) => setEditJobName(e.target.value)}
                  placeholder="ชื่องาน"
                  required
                  className="h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3"
                />
                <input
                  type="text"
                  value={editJobSource}
                  onChange={(e) => setEditJobSource(e.target.value)}
                  placeholder="เครื่องต้นทาง"
                  className="h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3"
                />
                <input
                  type="text"
                  value={editJobDest}
                  onChange={(e) => setEditJobDest(e.target.value)}
                  placeholder="NAS ปลายทาง"
                  className="h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3"
                />
                <input
                  type="text"
                  value={editJobDestPath}
                  onChange={(e) => setEditJobDestPath(e.target.value)}
                  placeholder="Destination Path"
                  className="h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3 font-mono"
                />
                <input
                  type="text"
                  value={editJobPattern}
                  onChange={(e) => setEditJobPattern(e.target.value)}
                  placeholder="Pattern ชื่อไฟล์ (เช่น *.zip)"
                  className="h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3 font-mono"
                />
                <SearchableSelect
                  value={editJobScheduleMode}
                  onChange={(next) => setEditJobScheduleMode(next as 'INTERVAL' | 'DAILY_TIME')}
                  clearable={false}
                  showSearchIcon={false}
                  headerTitle="โหมดเวลาเช็ก"
                  options={[
                    { value: 'INTERVAL', label: 'เช็กตามรอบความถี่' },
                    { value: 'DAILY_TIME', label: 'เช็กตามเวลาทุกวัน (กี่โมง)' },
                  ]}
                />
                {editJobScheduleMode === 'INTERVAL' ? (
                  <SearchableSelect
                    value={String(editJobIntervalMin)}
                    onChange={(next) => setEditJobIntervalMin(Number(next))}
                    clearable={false}
                    showSearchIcon={false}
                    headerTitle="ความถี่ในการเช็ก"
                    options={[
                      { value: '5', label: 'เช็กทุก 5 นาที' },
                      { value: '15', label: 'เช็กทุก 15 นาที' },
                      { value: '30', label: 'เช็กทุก 30 นาที' },
                      { value: '60', label: 'เช็กทุก 1 ชั่วโมง' },
                      { value: '360', label: 'เช็กทุก 6 ชั่วโมง' },
                      { value: '1440', label: 'เช็กทุก 24 ชั่วโมง' },
                    ]}
                  />
                ) : (
                  <input
                    type="time"
                    value={editJobDailyTime}
                    onChange={(e) => setEditJobDailyTime(e.target.value)}
                    className="h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3"
                  />
                )}
              </div>
              <button type="submit" className="h-9 px-4 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-sm font-medium">
                บันทึกการแก้ไข Job
              </button>
            </form>
          )}

          <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] overflow-x-auto">
            <div className="p-4 border-b border-[var(--nims-border)] text-sm font-semibold">ประวัติการทำงาน (Backup History)</div>
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="border-b border-[var(--nims-border)] text-[var(--nims-muted)]">
                <tr>
                  <th className="p-3.5">ชื่องาน</th>
                  <th className="p-3.5">ผลลัพธ์</th>
                  <th className="p-3.5">เวลาเริ่ม</th>
                  <th className="p-3.5">ระยะเวลา</th>
                  <th className="p-3.5">ขนาด</th>
                  <th className="p-3.5">ความผิดปกติที่ตรวจพบ</th>
                </tr>
              </thead>
              <tbody>
                {backupRuns.map((r) => (
                  <tr key={r.id} className="border-b border-[var(--nims-border)]/60 hover:bg-white/[0.02]">
                    <td className="p-3.5 font-medium">{r.job.jobName}</td>
                    <td className="p-3.5">
                      <span className={`text-xs px-2 py-0.5 rounded-md border ${statusPillClass(r.status)}`}>
                        {r.status}
                      </span>
                    </td>
                    <td className="p-3.5 text-xs">{formatThaiTimeDate(r.startTime)}</td>
                    <td className="p-3.5">{r.durationSec != null ? `${r.durationSec}s` : '-'}</td>
                    <td className="p-3.5">{formatBytes(r.sizeBytes)}</td>
                    <td className="p-3.5 text-xs text-rose-400">
                      {r.anomalyFlags.join(', ') || '-'}
                      {r.errorMessage && <div className="text-[11px] text-[var(--nims-muted)] mt-0.5">{r.errorMessage}</div>}
                    </td>
                  </tr>
                ))}
                {backupRuns.length === 0 && (
                  <tr>
                    <td colSpan={6} className="p-6 text-center text-xs text-[var(--nims-muted)]">
                      ยังไม่มีประวัติการรัน Backup
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: STORAGE MONITORING */}
      {activeTab === 'storage' && (
        <div className="space-y-4">
          <form
            onSubmit={handleCollectStorageFromPath}
            className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-5 grid grid-cols-1 md:grid-cols-4 gap-3"
          >
            <SearchableSelect
              value={verifyProfileId}
              onChange={setVerifyProfileId}
              clearValue=""
              required
              headerTitle="เลือก NAS"
              placeholder="-- เลือก NAS --"
              options={profiles.map((p) => ({
                value: p.id,
                label: p.device.name,
                meta: p.device.managementIp || '-',
                searchText: `${p.device.name} ${p.device.managementIp || ''}`,
              }))}
            />
            <input
              type="text"
              value={verifyPath}
              onChange={(e) => setVerifyPath(e.target.value)}
              placeholder="Path แชร์ (เช่น \\191.20.110.14\test-read)"
              className="h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3 text-sm font-mono md:col-span-2"
            />
            <button
              type="submit"
              disabled={!verifyProfileId}
              className="h-9 px-4 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white text-sm font-medium"
            >
              ดึงข้อมูล Storage จาก Path
            </button>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {profiles.map((p) => {
            const snap = p.storageSnapshots?.[0];
            const pct = snap?.usagePercent ?? 0;
            const barColor =
              pct >= (config?.storageCriticalPct ?? 90)
                ? 'bg-rose-500'
                : pct >= (config?.storageHighPct ?? 80)
                  ? 'bg-orange-500'
                  : pct >= (config?.storageWarningPct ?? 70)
                    ? 'bg-amber-500'
                    : 'bg-emerald-500';
            return (
              <div key={p.id} className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-5 space-y-3.5">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-semibold text-sm">{p.device.name}</div>
                    <div className="text-xs text-[var(--nims-muted)]">{p.platform} • {p.device.managementIp || '-'}</div>
                  </div>
                  <span className={`text-xs px-2 py-0.5 rounded-md border ${statusPillClass(snap?.healthLevel || p.monitoringStatus)}`}>
                    {snap?.healthLevel || p.monitoringStatus}
                  </span>
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span>ความจุที่ใช้งาน</span>
                    <span className="font-semibold">{pct.toFixed(1)}%</span>
                  </div>
                  <div className="h-2.5 rounded-full bg-white/10 overflow-hidden">
                    <div className={`h-full transition-all ${barColor}`} style={{ width: `${Math.min(100, pct)}%` }} />
                  </div>
                  <div className="text-[11px] text-[var(--nims-muted)] mt-1.5">
                    {snap ? `${formatBytes(snap.usedBytes)} / ${formatBytes(snap.totalCapacityBytes)} (ว่าง ${formatBytes(snap.freeBytes)})` : 'ยังไม่มีข้อมูล Snapshot'}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs pt-3 border-t border-[var(--nims-border)]">
                  <div>RAID: <span className="font-medium">{snap?.raidStatus || '-'}</span></div>
                  <div>SMART: <span className="font-medium">{snap?.smartStatus || '-'}</span></div>
                  <div>อุณหภูมิดิสก์: <span className="font-medium">{snap?.maxDiskTempC != null ? `${snap.maxDiskTempC}°C` : '-'}</span></div>
                  <div>Snapshots: <span className="font-medium">{snap?.snapshotCount ?? 0}</span></div>
                </div>
                <div className="pt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => openEditStorage(p)}
                    className="px-3 py-1.5 rounded-lg border border-sky-500/30 bg-sky-500/10 hover:bg-sky-500/20 text-sky-400 text-xs font-medium"
                  >
                    แก้ไข / อัปเดตสุขภาพ Storage
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleStorageMute(p)}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-medium ${
                      p.storageAlertMuted
                        ? 'border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400'
                        : 'border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/20 text-amber-400'
                    }`}
                  >
                    {p.storageAlertMuted ? 'เปิดแจ้งเตือน (ทุก 24 ชม.)' : 'ปิดแจ้งเตือน Storage'}
                  </button>
                </div>
                <div className="text-[11px] text-[var(--nims-muted)]">
                  สถานะแจ้งเตือน:{' '}
                  {p.storageAlertMuted ? (
                    <span className="text-amber-400">ปิดแจ้งเตือนชั่วคราว</span>
                  ) : (
                    <span className="text-emerald-400">เปิดอยู่ (เตือนสูงสุด 24 ชม./ครั้ง)</span>
                  )}
                </div>
              </div>
            );
          })}
          {profiles.length === 0 && (
            <div className="col-span-full p-8 rounded-2xl border border-[var(--nims-border)] text-center text-xs text-[var(--nims-muted)]">
              ลงทะเบียนอุปกรณ์ NAS ก่อนเพื่อดูข้อมูล RAID, SMART, อุณหภูมิ และพื้นที่จัดเก็บ
            </div>
          )}
          </div>

          {editingStorageProfile && (
            <form
              onSubmit={handleSaveStorageSnapshot}
              className="rounded-2xl border border-sky-500/40 bg-[var(--nims-surface)] p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-sky-400">
                  อัปเดตสุขภาพ Storage: {editingStorageProfile.device.name}
                </h3>
                <button
                  type="button"
                  onClick={() => setEditingStorageProfile(null)}
                  className="text-xs text-[var(--nims-muted)] hover:text-white"
                >
                  ยกเลิก
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-sm">
                <label className="space-y-1">
                  <span className="text-xs text-[var(--nims-muted)]">ความจุทั้งหมด (GB)</span>
                  <input
                    type="number"
                    value={editTotalGb}
                    onChange={(e) => setEditTotalGb(e.target.value)}
                    className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-[var(--nims-muted)]">ใช้งานแล้ว (GB)</span>
                  <input
                    type="number"
                    value={editUsedGb}
                    onChange={(e) => setEditUsedGb(e.target.value)}
                    className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-[var(--nims-muted)]">RAID Status</span>
                  <input
                    type="text"
                    value={editRaidStatus}
                    onChange={(e) => setEditRaidStatus(e.target.value)}
                    className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-[var(--nims-muted)]">SMART Status</span>
                  <input
                    type="text"
                    value={editSmartStatus}
                    onChange={(e) => setEditSmartStatus(e.target.value)}
                    className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-[var(--nims-muted)]">อุณหภูมิดิสก์ (°C)</span>
                  <input
                    type="number"
                    value={editDiskTemp}
                    onChange={(e) => setEditDiskTemp(e.target.value)}
                    className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-[var(--nims-muted)]">จำนวน Snapshots</span>
                  <input
                    type="number"
                    value={editSnapshotCount}
                    onChange={(e) => setEditSnapshotCount(e.target.value)}
                    className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3"
                  />
                </label>
              </div>
              <button type="submit" className="h-9 px-5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-sm font-medium">
                บันทึกสุขภาพ Storage
              </button>
            </form>
          )}
        </div>
      )}

      {/* TAB 5: RANSOMWARE & SECURITY ALERTS */}
      {activeTab === 'alerts' && (
        <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] overflow-x-auto">
          <div className="p-4 border-b border-[var(--nims-border)] flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-semibold">การแจ้งเตือนระบบและความผิดปกติของไฟล์</span>
            <div className="flex flex-wrap items-center gap-2">
              {alerts.some((a) => a.status !== 'RESOLVED') && (
                <button
                  type="button"
                  onClick={() => void handleResolveAllAlerts()}
                  className="text-xs px-3 py-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 font-medium"
                >
                  ปิดเคสทั้งหมด
                </button>
              )}
              <span className="text-xs px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/30">
                ระบบแจ้งเตือนเท่านั้น — ต้องให้ผู้ดูแลระบบตรวจสอบก่อนดำเนินการ
              </span>
            </div>
          </div>
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="border-b border-[var(--nims-border)] text-[var(--nims-muted)]">
              <tr>
                <th className="p-3.5">เวลาที่ตรวจพบ</th>
                <th className="p-3.5">ระดับ</th>
                <th className="p-3.5">หมวดหมู่</th>
                <th className="p-3.5">รายละเอียด</th>
                <th className="p-3.5">สถานะ</th>
                <th className="p-3.5">จัดการ</th>
              </tr>
            </thead>
            <tbody>
              {alerts.map((a) => (
                <tr key={a.id} className="border-b border-[var(--nims-border)]/60 hover:bg-white/[0.02]">
                  <td className="p-3.5 text-xs">{formatThaiTimeDate(a.detectedAt)}</td>
                  <td className="p-3.5">
                    <span className={`text-xs px-2 py-0.5 rounded-md border ${statusPillClass(a.severity)}`}>{a.severity}</span>
                  </td>
                  <td className="p-3.5 font-mono text-xs">{a.category}</td>
                  <td className="p-3.5">
                    <div className="font-medium">{a.title}</div>
                    <div className="text-xs text-[var(--nims-muted)]">{a.description}</div>
                  </td>
                  <td className="p-3.5">
                    <span className={`text-xs px-2 py-0.5 rounded-md border ${statusPillClass(a.status)}`}>{a.status}</span>
                  </td>
                  <td className="p-3.5 flex flex-wrap gap-1.5">
                    {a.status === 'OPEN' && (
                      <button
                        type="button"
                        onClick={() => void handleAlertStatus(a.id, 'ACKNOWLEDGED')}
                        className="px-2.5 py-1 rounded-lg border border-amber-500/30 text-amber-400 text-xs hover:bg-amber-500/10"
                      >
                        รับทราบ
                      </button>
                    )}
                    {a.status !== 'RESOLVED' && (
                      <button
                        type="button"
                        onClick={() => void handleAlertStatus(a.id, 'RESOLVED')}
                        className="px-2.5 py-1 rounded-lg border border-emerald-500/30 text-emerald-400 text-xs hover:bg-emerald-500/10"
                      >
                        ปิดเคส
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {alerts.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-xs text-[var(--nims-muted)]">
                    ไม่มีประวัติการแจ้งเตือนความปลอดภัย
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 6: BACKUP INTEGRITY */}
      {activeTab === 'integrity' && (
        <div className="space-y-4">
          <form
            onSubmit={handleRunIntegrity}
            className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-5 space-y-3"
          >
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <SearchableSelect
                value={verifyProfileId}
                onChange={setVerifyProfileId}
                clearValue=""
                required
                headerTitle="เลือก NAS ที่ต้องการตรวจสอบ"
                placeholder="-- เลือก NAS ที่ต้องการตรวจสอบ --"
                options={profiles.map((p) => ({
                  value: p.id,
                  label: p.device.name,
                  meta: p.platform,
                  searchText: `${p.device.name} ${p.platform}`,
                }))}
              />
              <input
                type="text"
                value={verifyPath}
                onChange={(e) => setVerifyPath(e.target.value)}
                placeholder="เช่น \\191.20.110.14\test-read หรือ R:\backup"
                className="h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3 text-sm md:col-span-2 font-mono"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleTestPath()}
                  className="h-9 px-3 rounded-xl border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 text-xs sm:text-sm font-medium shrink-0"
                >
                  ทดสอบเข้า Path
                </button>
                <button
                  type="submit"
                  disabled={!verifyProfileId || verifyingIntegrity}
                  className="h-9 px-3 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white text-xs sm:text-sm font-medium flex-1"
                >
                  {verifyingIntegrity ? 'กำลังตรวจ...' : 'ตรวจ SHA-256'}
                </button>
              </div>
            </div>

            {pathTestResult && (
              <div
                className={`rounded-xl border p-4 text-xs ${
                  pathTestResult.accessible
                    ? 'border-emerald-500/30 bg-emerald-500/10'
                    : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                }`}
              >
                {pathTestResult.accessible ? (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-semibold text-emerald-300">
                        เข้าถึง Path สำเร็จ (Read-Only):{' '}
                        <span className="font-mono text-white">{pathTestResult.targetPath}</span> — พบ{' '}
                        {pathTestResult.totalTopLevelEntries} รายการ
                      </div>
                      {pathTestResult.parentPath && (
                        <button
                          type="button"
                          onClick={() => void handleTestPath(pathTestResult.parentPath!)}
                          className="px-2.5 py-1 rounded-lg border border-white/20 bg-black/20 hover:bg-black/40 text-white text-xs"
                        >
                          ⬆ กลับโฟลเดอร์ก่อนหน้า
                        </button>
                      )}
                    </div>

                    {pathTestResult.sampleItems && pathTestResult.sampleItems.length > 0 && (
                      <div className="rounded-xl border border-white/10 bg-black/25 overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-white/10 text-[var(--nims-muted)]">
                            <tr>
                              <th className="p-2.5">ชื่อโฟลเดอร์ / ไฟล์ (คลิกโฟลเดอร์เพื่อเปิดดูข้างใน)</th>
                              <th className="p-2.5">ประเภท</th>
                              <th className="p-2.5">ขนาด</th>
                              <th className="p-2.5">วันที่แก้ไขล่าสุด</th>
                            </tr>
                          </thead>
                          <tbody>
                            {pathTestResult.sampleItems.map((item) => (
                              <tr key={item.name} className="border-b border-white/5 hover:bg-white/5">
                                <td className="p-2.5 font-mono">
                                  {item.type === 'dir' && item.fullPath ? (
                                    <button
                                      type="button"
                                      onClick={() => void handleTestPath(item.fullPath!)}
                                      className="text-sky-400 hover:underline font-semibold text-left"
                                    >
                                      📁 {item.name}
                                    </button>
                                  ) : (
                                    <span>📄 {item.name}</span>
                                  )}
                                </td>
                                <td className="p-2.5">{item.type === 'dir' ? 'Folder' : 'File'}</td>
                                <td className="p-2.5">
                                  {item.sizeBytes != null ? formatBytes(item.sizeBytes) : '-'}
                                </td>
                                <td className="p-2.5 text-[var(--nims-muted)]">
                                  {item.modifiedAt ? formatThaiTimeDate(item.modifiedAt) : '-'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                ) : (
                  <div>{pathTestResult.error}</div>
                )}
              </div>
            )}
          </form>

          <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="border-b border-[var(--nims-border)] text-[var(--nims-muted)]">
                <tr>
                  <th className="p-3.5">เวลาที่ตรวจ</th>
                  <th className="p-3.5">NAS</th>
                  <th className="p-3.5">Path</th>
                  <th className="p-3.5">สถานะ</th>
                  <th className="p-3.5">ตรวจ / ค่ามาตรฐาน</th>
                  <th className="p-3.5">หาย / เสีย / เปลี่ยน</th>
                  <th className="p-3.5">Manifest SHA-256</th>
                  <th className="p-3.5">จัดการ</th>
                </tr>
              </thead>
              <tbody>
                {integrityRuns.map((r) => (
                  <tr key={r.id} className="border-b border-[var(--nims-border)]/60 hover:bg-white/[0.02]">
                    <td className="p-3.5 text-xs">{formatThaiTimeDate(r.startedAt)}</td>
                    <td className="p-3.5 font-medium">{r.nasProfile.device.name}</td>
                    <td className="p-3.5 font-mono text-xs">
                      <button
                        type="button"
                        onClick={() => void handleTestPath(r.targetPath)}
                        title="คลิกเพื่อเปิดดูโฟลเดอร์และวันที่แก้ไข"
                        className="text-sky-400 hover:underline text-left"
                      >
                        {r.targetPath}
                      </button>
                    </td>
                    <td className="p-3.5">
                      <span className={`text-xs px-2 py-0.5 rounded-md border ${statusPillClass(r.status)}`}>{r.status}</span>
                    </td>
                    <td className="p-3.5">{r.totalFilesChecked} / {r.expectedFileCount}</td>
                    <td className="p-3.5">
                      {r.missingFilesCount} / {r.corruptedFilesCount} / {r.unexpectedChangesCount}
                    </td>
                    <td className="p-3.5 font-mono text-[11px] truncate max-w-[180px]">{r.manifestHashSha256 || '-'}</td>
                    <td className="p-3.5">
                      <button
                        type="button"
                        onClick={() => void handleDeleteIntegrityRun(r.id)}
                        className="px-2.5 py-1 rounded-lg border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 text-xs"
                      >
                        ลบ
                      </button>
                    </td>
                  </tr>
                ))}
                {integrityRuns.length === 0 && (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-xs text-[var(--nims-muted)]">
                      ยังไม่มีประวัติการตรวจสอบความสมบูรณ์ของไฟล์ Backup
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 7: OFFLINE REPORTS */}
      {activeTab === 'reports' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {[
            { id: 'DAILY_BACKUP', title: tx('รายงาน Backup รายวัน (Daily)', 'Daily Backup Report', '每日备份报告 (Daily)', '日次バックアップレポート') },
            { id: 'WEEKLY_BACKUP', title: tx('รายงาน Backup รายสัปดาห์ (Weekly)', 'Weekly Backup Report', '每周备份报告 (Weekly)', '週次バックアップレポート') },
            { id: 'MONTHLY_BACKUP', title: tx('รายงาน Backup รายเดือน (Monthly)', 'Monthly Backup Report', '每月备份报告 (Monthly)', '月次バックアップレポート') },
            { id: 'BACKUP_FAILURE', title: tx('รายงาน Backup ล้มเหลว (Failure)', 'Backup Failure Report', '备份失败报告 (Failure)', 'バックアップ失敗レポート') },
            { id: 'NAS_STORAGE', title: tx('รายงานสุขภาพ Storage & RAID', 'Storage & RAID Health Report', '存储与 RAID 健康报告', 'ストレージ・RAID 健全性レポート') },
            { id: 'SECURITY_INCIDENT', title: tx('รายงานเหตุการณ์ความปลอดภัย', 'Security Incident Report', '安全事件报告', 'セキュリティインシデントレポート') },
            { id: 'BACKUP_INTEGRITY', title: tx('รายงานความสมบูรณ์ SHA-256', 'SHA-256 Integrity Report', 'SHA-256 完整性报告', 'SHA-256 整合性レポート') },
          ].map((rep) => (
            <div key={rep.id} className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-5 space-y-3">
              <div className="font-semibold text-sm">{rep.title}</div>
              <div className="text-xs text-[var(--nims-muted)]">
                {tx('สร้างไฟล์จากฐานข้อมูลภายใน 100% ไม่ออกอินเทอร์เน็ต', 'Generated 100% offline from local database', '100% 离线从本地数据库生成', 'ローカルDBから100%オフライン生成')}
              </div>
              <div className="flex flex-wrap gap-2">
                {(['pdf', 'csv', 'xlsx'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => void handleDownloadReport(rep.id, fmt)}
                    className="px-3 py-1.5 rounded-xl border border-[var(--nims-border)] hover:bg-white/5 text-xs font-medium uppercase inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5 text-sky-400" />
                    {fmt}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB 8: SETTINGS & THRESHOLDS */}
      {activeTab === 'settings' && config && (
        <form
          onSubmit={handleSaveConfig}
          className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-5 space-y-4 max-w-4xl"
        >
          <h3 className="text-sm font-semibold">{tx('ตั้งค่าเกณฑ์แจ้งเตือน Storage และความผิดปกติ', 'Storage & Anomaly Alert Thresholds', '存储与异常告警阈值设置', 'ストレージ・異常アラートしきい値設定')}</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
            <label className="space-y-1">
              <span className="text-xs text-[var(--nims-muted)]">Storage Warning (%)</span>
              <input
                type="number"
                disabled={!canEditConfig}
                value={config.storageWarningPct}
                onChange={(e) => setConfig({ ...config, storageWarningPct: Number(e.target.value) })}
                className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-[var(--nims-muted)]">Storage High (%)</span>
              <input
                type="number"
                disabled={!canEditConfig}
                value={config.storageHighPct}
                onChange={(e) => setConfig({ ...config, storageHighPct: Number(e.target.value) })}
                className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-[var(--nims-muted)]">Storage Critical (%)</span>
              <input
                type="number"
                disabled={!canEditConfig}
                value={config.storageCriticalPct}
                onChange={(e) => setConfig({ ...config, storageCriticalPct: Number(e.target.value) })}
                className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-[var(--nims-muted)]">เกณฑ์ไฟล์เปลี่ยนผิดปกติ (ไฟล์)</span>
              <input
                type="number"
                disabled={!canEditConfig}
                value={config.massFileChangeThreshold}
                onChange={(e) => setConfig({ ...config, massFileChangeThreshold: Number(e.target.value) })}
                className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-[var(--nims-muted)]">เกณฑ์ Login ผิดพลาด (ครั้ง)</span>
              <input
                type="number"
                disabled={!canEditConfig}
                value={config.failedLoginThreshold}
                onChange={(e) => setConfig({ ...config, failedLoginThreshold: Number(e.target.value) })}
                className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-[var(--nims-muted)]">จำกัดจำนวนไฟล์ต่อรอบ Integrity</span>
              <input
                type="number"
                disabled={!canEditConfig}
                value={config.integritySampleLimit}
                onChange={(e) => setConfig({ ...config, integritySampleLimit: Number(e.target.value) })}
                className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-[var(--nims-border)] text-sm">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                disabled={!canEditConfig}
                checked={config.syslogEnabled}
                onChange={(e) => setConfig({ ...config, syslogEnabled: e.target.checked })}
              />
              <span>เปิดส่งแจ้งเตือนผ่าน Local LAN Syslog (UDP)</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                disabled={!canEditConfig}
                checked={config.smtpEnabled}
                onChange={(e) => setConfig({ ...config, smtpEnabled: e.target.checked })}
              />
              <span>เปิดส่งแจ้งเตือนผ่าน Internal Mail Server (SMTP)</span>
            </label>
          </div>

          {canEditConfig && (
            <button type="submit" className="h-9 px-5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-sm font-medium">
              {tx('บันทึกการตั้งค่า', 'Save Settings', '保存设置', '設定を保存')}
            </button>
          )}
        </form>
      )}

      {/* TAB 9: USER GUIDE (วิธีใช้งาน) */}
      {activeTab === 'guide' && (
        <div className="space-y-5 max-w-5xl">
          <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-5">
            <h2 className="text-base font-bold text-emerald-400 flex items-center gap-2">
              <ShieldCheck className="w-5 h-5" />
              หลักการความปลอดภัยสูงสุด: Monitoring Server ใช้สิทธิ์ Read-Only เพื่อป้องกันข้อมูล Backup
            </h2>
            <ul className="mt-2.5 space-y-1.5 text-xs sm:text-sm text-[var(--nims-text)] list-disc list-inside">
              <li>ใช้เฉพาะบัญชี <b>Read-Only</b> เท่านั้น (ระบบจะบล็อกชื่อบัญชี <code>root</code>, <code>admin</code>, <code>administrator</code> อัตโนมัติ)</li>
              <li>ห้าม Mount โฟลเดอร์ Backup ของ NAS แบบ Write-Access มายังเครื่อง Monitoring</li>
              <li>ระบบ NBSM ไม่มีฟังก์ชันลบไฟล์ Backup, ลบ Snapshot หรือเปลี่ยน Retention Policy บนตัว NAS</li>
              <li>ทำงานแบบ <b>100% Offline</b> ภายใน LAN ปิด ไม่มีการเรียก API หรือโหลด Library จากอินเทอร์เน็ต</li>
            </ul>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-5 space-y-2.5">
              <h3 className="text-sm font-bold text-sky-400">ขั้นตอนการใช้งานตั้งแต่เริ่มต้น</h3>
              <ol className="text-xs sm:text-sm space-y-2 list-decimal list-inside text-[var(--nims-muted)]">
                <li>ไปที่เมนู <b>คลังอุปกรณ์ Network</b> แล้วเพิ่มอุปกรณ์ NAS (เลือกหมวดหมู่ <b>NAS</b> และระบุ Management IP)</li>
                <li>กลับมาที่ <b>ตรวจสอบ Backup NAS (NBSM) → แท็บ คลัง NAS</b> เลือกเครื่อง NAS ที่สร้างไว้</li>
                <li>เลือกแพลตฟอร์ม (Synology / QNAP / Linux / Rsync) และโปรโตคอล Read-Only พร้อมใส่บัญชี Read-Only</li>
                <li>สร้างรายการงานสำรองข้อมูลในแท็บ <b>งาน Backup</b> เพื่อติดตามสถานะและตรวจจับขนาด/เวลาผิดปกติ</li>
                <li>ตั้งค่าเกณฑ์เตือน 70% / 80% / 90% และ Internal SMTP / Syslog ได้ที่แท็บ <b>ตั้งค่าเกณฑ์</b></li>
              </ol>
            </div>

            <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-5 space-y-2.5">
              <h3 className="text-sm font-bold text-amber-400">ความหมายของสีสถานะ (Status Indicators)</h3>
              <div className="space-y-2 text-xs sm:text-sm">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded border bg-emerald-500/15 text-emerald-400 border-emerald-500/30 font-semibold w-28 text-center">GREEN</span>
                  <span>ปกติ — Backup สำเร็จ พื้นที่น้อยกว่า 70% RAID ปกติ</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded border bg-amber-500/15 text-amber-400 border-amber-500/30 font-semibold w-28 text-center">YELLOW</span>
                  <span>เฝ้าระวัง — พื้นที่ใช้งาน 70%–79% หรือ Backup ใช้เวลานานขึ้น</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded border bg-orange-500/15 text-orange-400 border-orange-500/30 font-semibold w-28 text-center">ORANGE</span>
                  <span>เตือนระดับสูง — พื้นที่ 80%–89% หรือพบความพยายาม Login ผิดพลาด</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded border bg-rose-500/15 text-rose-400 border-rose-500/30 font-semibold w-28 text-center">RED</span>
                  <span>วิกฤต — Backup ล้มเหลว, พื้นที่ ≥ 90%, RAID เสื่อม, หรือพบความผิดปกติของไฟล์</span>
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-5 space-y-3">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Network className="w-4 h-4 text-sky-400" />
              พอร์ตและการเชื่อมต่อที่อนุญาตใน Firewall (Isolated LAN / VLAN ACL)
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--nims-border)] text-[var(--nims-muted)]">
                  <tr>
                    <th className="p-2.5">Protocol</th>
                    <th className="p-2.5">Port</th>
                    <th className="p-2.5">ทิศทาง</th>
                    <th className="p-2.5">วัตถุประสงค์ (Read-Only)</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b border-[var(--nims-border)]/50">
                    <td className="p-2.5 font-medium">SNMPv3 (AuthPriv)</td>
                    <td className="p-2.5 font-mono">UDP 161</td>
                    <td className="p-2.5">Monitoring → NAS</td>
                    <td className="p-2.5">ดึงค่าสถานะ RAID, Disk Health, Temperature, Capacity</td>
                  </tr>
                  <tr className="border-b border-[var(--nims-border)]/50">
                    <td className="p-2.5 font-medium">SSH (Read-Only User)</td>
                    <td className="p-2.5 font-mono">TCP 22</td>
                    <td className="p-2.5">Monitoring → NAS</td>
                    <td className="p-2.5">อ่าน Rsync logs / SMART status (Restricted shell)</td>
                  </tr>
                  <tr className="border-b border-[var(--nims-border)]/50">
                    <td className="p-2.5 font-medium">Synology / QNAP API (HTTPS)</td>
                    <td className="p-2.5 font-mono">TCP 5001 / 443</td>
                    <td className="p-2.5">Monitoring → NAS</td>
                    <td className="p-2.5">ดึงสถานะ Hyper Backup / HBS3 ด้วยบัญชี Read-Only</td>
                  </tr>
                  <tr className="border-b border-[var(--nims-border)]/50">
                    <td className="p-2.5 font-medium">Syslog</td>
                    <td className="p-2.5 font-mono">UDP 514</td>
                    <td className="p-2.5">NAS ↔ Monitoring/SIEM</td>
                    <td className="p-2.5">รับ Event Login/Snapshot และส่งแจ้งเตือนภายใน LAN</td>
                  </tr>
                  <tr>
                    <td className="p-2.5 font-medium">Internal SMTP</td>
                    <td className="p-2.5 font-mono">TCP 25 / 587</td>
                    <td className="p-2.5">Monitoring → Internal Mail</td>
                    <td className="p-2.5">ส่งอีเมลแจ้งเตือนผู้ดูแลระบบภายในองค์กร</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
