import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { prisma } from '../prisma';

export type NasReportType =
  | 'DAILY_BACKUP'
  | 'WEEKLY_BACKUP'
  | 'MONTHLY_BACKUP'
  | 'BACKUP_FAILURE'
  | 'NAS_STORAGE'
  | 'SECURITY_INCIDENT'
  | 'BACKUP_INTEGRITY';

export type NasReportFormat = 'pdf' | 'csv' | 'xlsx';

interface ReportDataset {
  title: string;
  generatedAt: string;
  columns: string[];
  rows: Array<Array<string | number>>;
}

function escapeCsvCell(value: string | number): string {
  const s = String(value ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(2)} ${units[idx]}`;
}

function formatThaiTimeDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} ${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear() + 543}`;
}

async function buildDataset(type: NasReportType, siteIds?: string[]): Promise<ReportDataset> {
  const siteWhere = siteIds ? { siteId: { in: siteIds } } : {};
  const generatedAt = new Date().toISOString();

  if (type === 'DAILY_BACKUP' || type === 'WEEKLY_BACKUP' || type === 'MONTHLY_BACKUP' || type === 'BACKUP_FAILURE') {
    const days = type === 'DAILY_BACKUP' ? 1 : type === 'WEEKLY_BACKUP' ? 7 : 30;
    const since = new Date(Date.now() - days * 86400 * 1000);
    const runs = await prisma.nasBackupRun.findMany({
      where: {
        ...siteWhere,
        ...(type === 'BACKUP_FAILURE' ? { status: 'FAILED' } : { startTime: { gte: since } }),
      },
      include: { job: { select: { jobName: true, sourceName: true, destinationName: true, backupType: true } } },
      orderBy: { startTime: 'desc' },
      take: 500,
    });

    return {
      title: `NBSM ${type.replace(/_/g, ' ')} Report`,
      generatedAt,
      columns: ['Job Name', 'Source', 'Destination', 'Type', 'Status', 'Start Time', 'Duration (s)', 'Size', 'Error'],
      rows: runs.map((r) => [
        r.job.jobName,
        r.job.sourceName,
        r.job.destinationName,
        r.job.backupType,
        r.status,
        formatThaiTimeDate(r.startTime),
        r.durationSec ?? 0,
        formatBytes(r.sizeBytes),
        r.errorMessage || '-',
      ]),
    };
  }

  if (type === 'NAS_STORAGE') {
    const profiles = await prisma.nasMonitorProfile.findMany({
      where: siteWhere,
      include: {
        device: { select: { name: true, managementIp: true, model: true, vendor: true } },
        storageSnapshots: { orderBy: { collectedAt: 'desc' }, take: 1 },
      },
    });
    return {
      title: 'NBSM NAS Storage Health Report',
      generatedAt,
      columns: ['NAS Name', 'IP', 'Platform', 'RAID Status', 'Disk Health', 'Used %', 'Total', 'Free', 'Health'],
      rows: profiles.map((p) => {
        const snap = p.storageSnapshots[0];
        return [
          p.device.name,
          p.device.managementIp || '-',
          p.platform,
          snap?.raidStatus || '-',
          snap?.diskHealth || '-',
          snap ? `${snap.usagePercent.toFixed(1)}%` : '-',
          snap ? formatBytes(snap.totalCapacityBytes) : '-',
          snap ? formatBytes(snap.freeBytes) : '-',
          snap?.healthLevel || p.monitoringStatus,
        ];
      }),
    };
  }

  if (type === 'SECURITY_INCIDENT') {
    const alerts = await prisma.nasSecurityAlert.findMany({
      where: siteWhere,
      orderBy: { detectedAt: 'desc' },
      take: 500,
    });
    return {
      title: 'NBSM Security & Ransomware Incident Report',
      generatedAt,
      columns: ['Detected At', 'Severity', 'Status', 'Category', 'Title', 'Description'],
      rows: alerts.map((a) => [
        formatThaiTimeDate(a.detectedAt),
        a.severity,
        a.status,
        a.category,
        a.title,
        a.description,
      ]),
    };
  }

  const runs = await prisma.nasIntegrityRun.findMany({
    where: siteWhere,
    include: { nasProfile: { include: { device: { select: { name: true } } } } },
    orderBy: { startedAt: 'desc' },
    take: 500,
  });
  return {
    title: 'NBSM Backup Integrity Verification Report',
    generatedAt,
    columns: ['NAS', 'Target Path', 'Status', 'Checked', 'Missing', 'Corrupted', 'Unexpected', 'Manifest SHA-256'],
    rows: runs.map((r) => [
      r.nasProfile.device.name,
      r.targetPath,
      r.status,
      r.totalFilesChecked,
      r.missingFilesCount,
      r.corruptedFilesCount,
      r.unexpectedChangesCount,
      r.manifestHashSha256 || '-',
    ]),
  };
}

export async function generateOfflineNasReport(
  type: NasReportType,
  format: NasReportFormat,
  siteIds?: string[],
): Promise<{ buffer: Buffer; mimeType: string; fileName: string }> {
  const dataset = await buildDataset(type, siteIds);
  const stamp = new Date().toISOString().slice(0, 10);
  const baseName = `nbsm-${type.toLowerCase()}-${stamp}`;

  if (format === 'csv') {
    const lines = [
      dataset.columns.map(escapeCsvCell).join(','),
      ...dataset.rows.map((row) => row.map(escapeCsvCell).join(',')),
    ];
    return {
      buffer: Buffer.from('\uFEFF' + lines.join('\r\n'), 'utf8'),
      mimeType: 'text/csv; charset=utf-8',
      fileName: `${baseName}.csv`,
    };
  }

  if (format === 'xlsx') {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'NIMS NBSM Offline Reporter';
    const sheet = workbook.addWorksheet('Report');
    sheet.addRow([dataset.title]);
    sheet.addRow([`Generated: ${dataset.generatedAt}`]);
    sheet.addRow([]);
    const headerRow = sheet.addRow(dataset.columns);
    headerRow.font = { bold: true };
    for (const row of dataset.rows) {
      sheet.addRow(row);
    }
    sheet.columns.forEach((col) => {
      col.width = 20;
    });
    const arrayBuffer = await workbook.xlsx.writeBuffer();
    return {
      buffer: Buffer.from(arrayBuffer),
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      fileName: `${baseName}.xlsx`,
    };
  }

  // Offline PDF using pdfkit
  const buffer = await new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ margin: 36, size: 'A4', layout: 'landscape' });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.fontSize(16).text(dataset.title);
    doc.fontSize(9).fillColor('#555555').text(`Generated: ${dataset.generatedAt} (100% Offline LAN Report)`);
    doc.moveDown(1);

    doc.fontSize(8).fillColor('#111111').text(dataset.columns.join(' | '));
    doc.moveTo(36, doc.y + 2).lineTo(800, doc.y + 2).stroke('#cccccc');
    doc.moveDown(0.5);

    for (const row of dataset.rows.slice(0, 120)) {
      doc.fontSize(7.5).text(row.map((v) => String(v)).join(' | '));
    }
    if (dataset.rows.length === 0) {
      doc.fontSize(10).text('No records found for the selected report criteria.');
    }
    doc.end();
  });

  return {
    buffer,
    mimeType: 'application/pdf',
    fileName: `${baseName}.pdf`,
  };
}
