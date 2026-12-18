import net from 'node:net';
import tls from 'node:tls';
import { decryptSecret } from '../crypto';
import { prisma } from '../prisma';

export function encodeMimeHeaderUtf8(text: string): string {
  const clean = text.replace(/[\r\n\0]+/g, ' ').trim();
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  return `=?UTF-8?B?${Buffer.from(clean, 'utf8').toString('base64')}?=`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function wrapBase64Lines(str: string): string {
  const b64 = Buffer.from(str, 'utf8').toString('base64');
  return b64.match(/.{1,76}/g)?.join('\r\n') || '';
}

interface SmtpSendOptions {
  host: string;
  port: number;
  secure: boolean;
  user?: string | null;
  pass?: string | null;
  from: string;
  recipients: string[];
  subject: string;
  body: string;
  html?: string;
}

export async function sendSmtpEmail(opts: SmtpSendOptions): Promise<void> {
  const host = opts.host.trim();
  const cleanFrom = opts.from.replace(/[\r\n<>]/g, '').trim();
  const cleanRecipients = opts.recipients
    .map((r) => r.replace(/[\r\n<>]/g, '').trim())
    .filter(Boolean);
  if (!host || !cleanFrom || cleanRecipients.length === 0) {
    throw new Error('SMTP Host, From email, and at least 1 recipient are required');
  }

  let socket: net.Socket | tls.TLSSocket = opts.secure
    ? tls.connect({
        host,
        port: opts.port,
        servername: host,
        rejectUnauthorized: process.env.SMTP_STRICT_TLS === 'true',
      })
    : net.createConnection({ host, port: opts.port });

  socket.setTimeout(8000);

  let buffer = '';
  const lineQueue: string[] = [];
  let waitResolve: ((line: string) => void) | null = null;
  let waitReject: ((err: Error) => void) | null = null;
  let closedErr: Error | null = null;

  const attachSocketListeners = (sock: net.Socket | tls.TLSSocket) => {
    sock.setTimeout(8000);
    sock.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      const parts = buffer.split(/\r?\n/);
      buffer = parts.pop() ?? '';
      for (const line of parts) {
        if (!line) continue;
        if (waitResolve) {
          const resolve = waitResolve;
          waitResolve = null;
          waitReject = null;
          resolve(line);
        } else {
          lineQueue.push(line);
        }
      }
    });
    sock.on('timeout', () => {
      const err = new Error('SMTP connection timed out');
      closedErr = err;
      if (waitReject) {
        const rej = waitReject;
        waitResolve = null;
        waitReject = null;
        rej(err);
      }
      sock.destroy();
    });
    sock.on('error', (err) => {
      closedErr = err;
      if (waitReject) {
        const rej = waitReject;
        waitResolve = null;
        waitReject = null;
        rej(err);
      }
    });
    sock.on('close', () => {
      if (!closedErr) closedErr = new Error('SMTP connection closed unexpectedly');
      if (waitReject) {
        const rej = waitReject;
        waitResolve = null;
        waitReject = null;
        rej(closedErr);
      }
    });
  };

  const nextLine = (): Promise<string> => {
    if (lineQueue.length > 0) return Promise.resolve(lineQueue.shift()!);
    if (closedErr) return Promise.reject(closedErr);
    return new Promise((resolve, reject) => {
      waitResolve = resolve;
      waitReject = reject;
    });
  };

  const readReply = async (): Promise<{ code: number; lines: string[] }> => {
    const lines: string[] = [];
    while (true) {
      const line = await nextLine();
      lines.push(line);
      if (/^\d{3}(?: |$)/.test(line)) {
        const code = Number(line.slice(0, 3));
        if (code >= 400) {
          throw new Error(`SMTP ${code}: ${lines[lines.length - 1]}`);
        }
        return { code, lines };
      }
    }
  };

  const sendCmd = async (cmd: string): Promise<{ code: number; lines: string[] }> => {
    socket.write(`${cmd}\r\n`);
    return readReply();
  };

  try {
    attachSocketListeners(socket);
    await readReply(); // 220 Greeting
    const ehlo = await sendCmd('EHLO nims-monitor.local');

    const supportsStartTls = ehlo.lines.some((l) => /STARTTLS/i.test(l));
    if (!opts.secure && supportsStartTls) {
      await sendCmd('STARTTLS');
      socket.removeAllListeners('data');
      socket.removeAllListeners('timeout');
      socket.removeAllListeners('error');
      socket.removeAllListeners('close');
      buffer = '';
      lineQueue.length = 0;
      socket = await new Promise<tls.TLSSocket>((resolve, reject) => {
        const tlsSock = tls.connect(
          {
            socket,
            servername: host,
            rejectUnauthorized: process.env.SMTP_STRICT_TLS === 'true',
          },
          () => resolve(tlsSock),
        );
        tlsSock.once('error', reject);
      });
      attachSocketListeners(socket);
      await sendCmd('EHLO nims-monitor.local');
    }

    if (opts.user && opts.pass) {
      await sendCmd('AUTH LOGIN');
      await sendCmd(Buffer.from(opts.user.trim(), 'utf8').toString('base64'));
      await sendCmd(Buffer.from(opts.pass, 'utf8').toString('base64'));
    }

    await sendCmd(`MAIL FROM:<${cleanFrom}>`);
    for (const rcpt of cleanRecipients) {
      await sendCmd(`RCPT TO:<${rcpt}>`);
    }
    await sendCmd('DATA');

    let mimePayload: string;
    if (opts.html) {
      const boundary = `nims-alt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      mimePayload = [
        `From: <${cleanFrom}>`,
        `To: ${cleanRecipients.map((r) => `<${r}>`).join(', ')}`,
        `Subject: ${encodeMimeHeaderUtf8(opts.subject)}`,
        'MIME-Version: 1.0',
        `Content-Type: multipart/alternative; boundary="${boundary}"`,
        '',
        `--${boundary}`,
        'Content-Type: text/plain; charset=utf-8',
        'Content-Transfer-Encoding: base64',
        '',
        wrapBase64Lines(opts.body),
        '',
        `--${boundary}`,
        'Content-Type: text/html; charset=utf-8',
        'Content-Transfer-Encoding: base64',
        '',
        wrapBase64Lines(opts.html),
        '',
        `--${boundary}--`,
        '.',
      ].join('\r\n');
    } else {
      const dotStuffedBody = opts.body.replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..');
      mimePayload = [
        `From: <${cleanFrom}>`,
        `To: ${cleanRecipients.map((r) => `<${r}>`).join(', ')}`,
        `Subject: ${encodeMimeHeaderUtf8(opts.subject)}`,
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=utf-8',
        'Content-Transfer-Encoding: 8bit',
        '',
        dotStuffedBody,
        '.',
      ].join('\r\n');
    }

    await sendCmd(mimePayload);
    socket.write('QUIT\r\n');
  } finally {
    socket.destroy();
  }
}

export interface ServerAlertDispatchInput {
  siteId?: string | null;
  alertId?: string | null;
  severity: 'WARNING' | 'CRITICAL';
  hostName: string;
  hostIp?: string | null;
  metricType: string;
  subject: string;
  message: string;
}

async function postJson(url: string, body: unknown, headers: Record<string, string> = {}): Promise<void> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status}${text ? `: ${text.slice(0, 200)}` : ''}`);
  }
}

const ALERT_BATCH_WINDOW_MS = 60_000;
const pendingAlerts: ServerAlertDispatchInput[] = [];
let batchTimer: ReturnType<typeof setTimeout> | null = null;

function buildServerAlertHtml(params: {
  items: ServerAlertDispatchInput[];
  criticalCount: number;
  warningCount: number;
  hostCount: number;
  highestSeverity: 'WARNING' | 'CRITICAL';
}): string {
  const { items, criticalCount, warningCount, hostCount, highestSeverity } = params;
  const headerAccent = highestSeverity === 'CRITICAL' ? '#dc2626' : '#d97706';
  const headerLabel = highestSeverity === 'CRITICAL' ? 'CRITICAL ALERT' : 'WARNING ALERT';
  const nowThai = new Date().toLocaleString('th-TH', {
    timeZone: 'Asia/Bangkok',
    hour12: false,
  });

  const rowsHtml = items
    .map((item, idx) => {
      const isCrit = item.severity === 'CRITICAL';
      const badgeBg = isCrit ? '#fee2e2' : '#fef3c7';
      const badgeFg = isCrit ? '#b91c1c' : '#b45309';
      const badgeBorder = isCrit ? '#fecaca' : '#fde68a';
      const rowBg = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
      return `
        <tr style="background:${rowBg};">
          <td style="padding:12px 14px;border-bottom:1px solid #e2e8f0;vertical-align:top;width:96px;">
            <span style="display:inline-block;padding:3px 8px;border-radius:6px;font-size:11px;font-weight:700;background:${badgeBg};color:${badgeFg};border:1px solid ${badgeBorder};font-family:Arial,sans-serif;">
              ${item.severity}
            </span>
          </td>
          <td style="padding:12px 14px;border-bottom:1px solid #e2e8f0;vertical-align:top;">
            <div style="font-size:13px;font-weight:700;color:#0f172a;">${escapeHtml(item.hostName)}</div>
            <div style="font-size:11px;color:#64748b;font-family:Consolas,monospace;margin-top:2px;">
              ${escapeHtml(item.hostIp || '-')} &bull; ${escapeHtml(item.metricType)}
            </div>
          </td>
          <td style="padding:12px 14px;border-bottom:1px solid #e2e8f0;vertical-align:top;font-size:13px;color:#334155;line-height:1.45;">
            ${escapeHtml(item.message)}
          </td>
        </tr>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="th">
<head><meta charset="utf-8" /></head>
<body style="margin:0;padding:24px 12px;background:#f1f5f9;font-family:'Segoe UI',Tahoma,Arial,sans-serif;color:#0f172a;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:680px;margin:0 auto;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #cbd5e1;box-shadow:0 4px 18px rgba(15,23,42,0.08);">
    <tr>
      <td style="background:#0f172a;padding:20px 24px;border-bottom:4px solid ${headerAccent};">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
          <tr>
            <td>
              <div style="font-size:11px;letter-spacing:1.2px;text-transform:uppercase;color:#38bdf8;font-weight:700;">NIMS NOC • Server Resource Monitor</div>
              <div style="font-size:20px;font-weight:700;color:#ffffff;margin-top:4px;">สรุปแจ้งเตือนสถานะเครื่อง Server (${items.length} รายการ)</div>
              <div style="font-size:12px;color:#94a3b8;margin-top:4px;">เวลาตรวจพบ: ${escapeHtml(nowThai)}</div>
            </td>
            <td align="right" valign="top">
              <span style="display:inline-block;padding:5px 12px;border-radius:999px;background:${headerAccent};color:#ffffff;font-size:11px;font-weight:700;">${headerLabel}</span>
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:16px 24px;background:#f8fafc;border-bottom:1px solid #e2e8f0;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
          <tr>
            <td width="25%" style="padding:8px;background:#ffffff;border:1px solid #e2e8f0;border-radius:8px;text-align:center;">
              <div style="font-size:11px;color:#64748b;">รายการทั้งหมด</div>
              <div style="font-size:18px;font-weight:700;color:#0f172a;margin-top:2px;">${items.length}</div>
            </td>
            <td width="4%"></td>
            <td width="22%" style="padding:8px;background:#ffffff;border:1px solid #e2e8f0;border-radius:8px;text-align:center;">
              <div style="font-size:11px;color:#64748b;">จำนวนเครื่อง</div>
              <div style="font-size:18px;font-weight:700;color:#0284c7;margin-top:2px;">${hostCount}</div>
            </td>
            <td width="4%"></td>
            <td width="22%" style="padding:8px;background:#fef2f2;border:1px solid #fecaca;border-radius:8px;text-align:center;">
              <div style="font-size:11px;color:#b91c1c;">Critical</div>
              <div style="font-size:18px;font-weight:700;color:#dc2626;margin-top:2px;">${criticalCount}</div>
            </td>
            <td width="4%"></td>
            <td width="22%" style="padding:8px;background:#fffbeb;border:1px solid #fde68a;border-radius:8px;text-align:center;">
              <div style="font-size:11px;color:#b45309;">Warning</div>
              <div style="font-size:18px;font-weight:700;color:#d97706;margin-top:2px;">${warningCount}</div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:0;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
          <thead>
            <tr style="background:#f1f5f9;">
              <th align="left" style="padding:10px 14px;font-size:11px;color:#475569;text-transform:uppercase;border-bottom:1px solid #cbd5e1;">ระดับ</th>
              <th align="left" style="padding:10px 14px;font-size:11px;color:#475569;text-transform:uppercase;border-bottom:1px solid #cbd5e1;">Server / IP / Metric</th>
              <th align="left" style="padding:10px 14px;font-size:11px;color:#475569;text-transform:uppercase;border-bottom:1px solid #cbd5e1;">รายละเอียด</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:14px 24px;background:#f8fafc;font-size:11px;color:#64748b;text-align:center;">
        ส่งอัตโนมัติจากระบบ <strong>NIMS Server Monitor</strong> &bull; กรุณาตรวจสอบในหน้าเว็บเมนู <em>มอนิเตอร์ Server / ESXi / VM</em>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function formatBatchedAlertPayload(items: ServerAlertDispatchInput[]): {
  subject: string;
  fullText: string;
  html: string;
  highestSeverity: 'WARNING' | 'CRITICAL';
  hostCount: number;
} {
  if (items.length === 1) {
    const item = items[0];
    const badge = item.severity === 'CRITICAL' ? '🔴 [CRITICAL]' : '🟡 [WARNING]';
    const subject = `${badge} ${item.subject}`;
    const fullText = `${subject}\nHost: ${item.hostName}${item.hostIp ? ` (${item.hostIp})` : ''}\nMetric: ${item.metricType}\nDetail: ${item.message}`;
    const html = buildServerAlertHtml({
      items,
      criticalCount: item.severity === 'CRITICAL' ? 1 : 0,
      warningCount: item.severity === 'WARNING' ? 1 : 0,
      hostCount: 1,
      highestSeverity: item.severity,
    });
    return {
      subject,
      fullText,
      html,
      highestSeverity: item.severity,
      hostCount: 1,
    };
  }

  let criticalCount = 0;
  let warningCount = 0;
  const hostKeys = new Set<string>();
  const lines: string[] = [];

  items.forEach((item, idx) => {
    if (item.severity === 'CRITICAL') criticalCount++;
    else warningCount++;
    hostKeys.add(`${item.hostName}|${item.hostIp || ''}`);
    const badge = item.severity === 'CRITICAL' ? '🔴 [CRITICAL]' : '🟡 [WARNING]';
    const ipPart = item.hostIp ? ` (${item.hostIp})` : '';
    lines.push(`${idx + 1}. ${badge} ${item.hostName}${ipPart} [${item.metricType}]\n   • ${item.message}`);
  });

  const highestSeverity: 'WARNING' | 'CRITICAL' = criticalCount > 0 ? 'CRITICAL' : 'WARNING';
  const hostCount = hostKeys.size;
  const subject = `🚨 [NIMS Server Monitor] แจ้งเตือน ${items.length} รายการ (${hostCount} เครื่อง) — Critical ${criticalCount} / Warning ${warningCount}`;
  const fullText = [
    `🚨 [NIMS Server Monitor] สรุปแจ้งเตือน ${items.length} รายการ (${hostCount} เครื่อง)`,
    `Critical: ${criticalCount} | Warning: ${warningCount}`,
    '----------------------------------------',
    ...lines,
  ].join('\n');
  const html = buildServerAlertHtml({
    items,
    criticalCount,
    warningCount,
    hostCount,
    highestSeverity,
  });

  return { subject, fullText, html, highestSeverity, hostCount };
}

export async function flushPendingServerAlerts(): Promise<string[]> {
  if (batchTimer) {
    clearTimeout(batchTimer);
    batchTimer = null;
  }
  if (pendingAlerts.length === 0) return [];

  const batch = pendingAlerts.splice(0, pendingAlerts.length);
  const channelsSent: string[] = ['DASHBOARD'];

  const cfg = await prisma.serverMonitorConfig.findUnique({ where: { key: 'default' } });
  if (!cfg) return channelsSent;

  const { subject, fullText, html, highestSeverity } = formatBatchedAlertPayload(batch);
  const primary = batch[0];
  const alertIds = batch.map((b) => b.alertId).filter((id): id is string => Boolean(id));

  // 1. Telegram Bot API (Free Unlimited)
  if (cfg.telegramEnabled && cfg.telegramBotTokenEnc && cfg.telegramChatId) {
    try {
      const botToken = decryptSecret(cfg.telegramBotTokenEnc);
      await postJson(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        chat_id: cfg.telegramChatId,
        text: fullText.slice(0, 4000),
      });
      channelsSent.push('TELEGRAM');
      await prisma.serverNotificationLog.create({
        data: {
          siteId: primary.siteId ?? null,
          alertId: primary.alertId ?? null,
          channel: 'TELEGRAM',
          severity: highestSeverity,
          subject,
          message: fullText,
          recipient: cfg.telegramChatId,
          deliveryStatus: 'SENT',
        },
      });
    } catch (err) {
      await prisma.serverNotificationLog.create({
        data: {
          siteId: primary.siteId ?? null,
          alertId: primary.alertId ?? null,
          channel: 'TELEGRAM',
          severity: highestSeverity,
          subject,
          message: fullText,
          recipient: cfg.telegramChatId,
          deliveryStatus: 'FAILED',
          errorMessage: err instanceof Error ? err.message : 'Telegram dispatch failed',
        },
      });
    }
  }

  // 2. Discord Webhook (Free Unlimited)
  if (cfg.discordEnabled && cfg.discordWebhookUrlEnc) {
    try {
      const webhookUrl = decryptSecret(cfg.discordWebhookUrlEnc);
      await postJson(webhookUrl, {
        embeds: [
          {
            title: subject.slice(0, 250),
            description: fullText.slice(0, 3900),
            color: highestSeverity === 'CRITICAL' ? 0xef4444 : 0xf59e0b,
            timestamp: new Date().toISOString(),
          },
        ],
      });
      channelsSent.push('DISCORD');
      await prisma.serverNotificationLog.create({
        data: {
          siteId: primary.siteId ?? null,
          alertId: primary.alertId ?? null,
          channel: 'DISCORD',
          severity: highestSeverity,
          subject,
          message: fullText,
          recipient: 'Discord Webhook',
          deliveryStatus: 'SENT',
        },
      });
    } catch (err) {
      await prisma.serverNotificationLog.create({
        data: {
          siteId: primary.siteId ?? null,
          alertId: primary.alertId ?? null,
          channel: 'DISCORD',
          severity: highestSeverity,
          subject,
          message: fullText,
          recipient: 'Discord Webhook',
          deliveryStatus: 'FAILED',
          errorMessage: err instanceof Error ? err.message : 'Discord dispatch failed',
        },
      });
    }
  }

  // 3. LINE Messaging API (Group / Push)
  if (cfg.lineEnabled && cfg.lineChannelTokenEnc && cfg.lineTargetId) {
    try {
      const channelToken = decryptSecret(cfg.lineChannelTokenEnc);
      await postJson(
        'https://api.line.me/v2/bot/message/push',
        {
          to: cfg.lineTargetId,
          messages: [{ type: 'text', text: fullText.slice(0, 4500) }],
        },
        { Authorization: `Bearer ${channelToken}` },
      );
      channelsSent.push('LINE');
      await prisma.serverNotificationLog.create({
        data: {
          siteId: primary.siteId ?? null,
          alertId: primary.alertId ?? null,
          channel: 'LINE',
          severity: highestSeverity,
          subject,
          message: fullText,
          recipient: cfg.lineTargetId,
          deliveryStatus: 'SENT',
        },
      });
    } catch (err) {
      await prisma.serverNotificationLog.create({
        data: {
          siteId: primary.siteId ?? null,
          alertId: primary.alertId ?? null,
          channel: 'LINE',
          severity: highestSeverity,
          subject,
          message: fullText,
          recipient: cfg.lineTargetId,
          deliveryStatus: 'FAILED',
          errorMessage: err instanceof Error ? err.message : 'LINE Messaging API failed',
        },
      });
    }
  }

  // 4. Email (SMTP)
  if (cfg.emailEnabled && cfg.smtpHost && cfg.smtpFrom && cfg.smtpRecipients.length > 0) {
    try {
      const smtpPass = cfg.smtpPassEnc ? decryptSecret(cfg.smtpPassEnc) : null;
      await sendSmtpEmail({
        host: cfg.smtpHost,
        port: cfg.smtpPort || 587,
        secure: cfg.smtpSecure,
        user: cfg.smtpUser,
        pass: smtpPass,
        from: cfg.smtpFrom,
        recipients: cfg.smtpRecipients,
        subject,
        body: fullText,
        html,
      });
      channelsSent.push('EMAIL');
      await prisma.serverNotificationLog.create({
        data: {
          siteId: primary.siteId ?? null,
          alertId: primary.alertId ?? null,
          channel: 'EMAIL',
          severity: highestSeverity,
          subject,
          message: fullText,
          recipient: cfg.smtpRecipients.join(', '),
          deliveryStatus: 'SENT',
        },
      });
    } catch (err) {
      await prisma.serverNotificationLog.create({
        data: {
          siteId: primary.siteId ?? null,
          alertId: primary.alertId ?? null,
          channel: 'EMAIL',
          severity: highestSeverity,
          subject,
          message: fullText,
          recipient: cfg.smtpRecipients.join(', '),
          deliveryStatus: 'FAILED',
          errorMessage: err instanceof Error ? err.message : 'SMTP Email dispatch failed',
        },
      });
    }
  }

  if (channelsSent.length > 1 && alertIds.length > 0) {
    await prisma.serverResourceAlert
      .updateMany({
        where: { id: { in: alertIds } },
        data: { channelsSent },
      })
      .catch(() => undefined);
  }

  return channelsSent;
}

export async function dispatchServerAlertNotification(
  input: ServerAlertDispatchInput,
): Promise<string[]> {
  await prisma.serverNotificationLog.create({
    data: {
      siteId: input.siteId ?? null,
      alertId: input.alertId ?? null,
      channel: 'DASHBOARD',
      severity: input.severity,
      subject: input.subject,
      message: input.message,
      deliveryStatus: 'SENT',
    },
  });

  pendingAlerts.push(input);
  if (!batchTimer) {
    batchTimer = setTimeout(() => {
      void flushPendingServerAlerts().catch(() => undefined);
    }, ALERT_BATCH_WINDOW_MS);
    batchTimer.unref?.();
  }

  return ['DASHBOARD'];
}

export async function sendTestChannelNotification(
  channel: 'TELEGRAM' | 'DISCORD' | 'LINE' | 'EMAIL',
): Promise<{ ok: boolean; error?: string }> {
  const cfg = await prisma.serverMonitorConfig.findUnique({ where: { key: 'default' } });
  if (!cfg) return { ok: false, error: 'Config not initialized' };

  const sampleText =
    '✅ [NIMS Server Monitor] Test Alert Notification\nระบบ Monitor Server / ESXi / VM เชื่อมต่อช่องทางแจ้งเตือนสำเร็จแล้ว';

  try {
    if (channel === 'EMAIL') {
      if (!cfg.smtpHost || !cfg.smtpFrom || cfg.smtpRecipients.length === 0) {
        return { ok: false, error: 'SMTP Host, From Email, and Recipients are required' };
      }
      const smtpPass = cfg.smtpPassEnc ? decryptSecret(cfg.smtpPassEnc) : null;
      const testHtml = buildServerAlertHtml({
        items: [
          {
            severity: 'WARNING',
            hostName: 'TEST-SERVER-01',
            hostIp: '192.168.1.10',
            metricType: 'DISK',
            subject: 'Test Email Alert Notification',
            message: 'Drive C: — ทั้งหมด 227.0 GB | ใช้ไป 172.3 GB (75.9%) | ว่างเหลือ 54.7 GB (24.1%)',
          },
        ],
        criticalCount: 0,
        warningCount: 1,
        hostCount: 1,
        highestSeverity: 'WARNING',
      });
      await sendSmtpEmail({
        host: cfg.smtpHost,
        port: cfg.smtpPort || 587,
        secure: cfg.smtpSecure,
        user: cfg.smtpUser,
        pass: smtpPass,
        from: cfg.smtpFrom,
        recipients: cfg.smtpRecipients,
        subject: '[NIMS Server Monitor] Test Email Alert Notification',
        body: sampleText,
        html: testHtml,
      });
      return { ok: true };
    }
    if (channel === 'TELEGRAM') {
      if (!cfg.telegramBotTokenEnc || !cfg.telegramChatId) {
        return { ok: false, error: 'Telegram Bot Token and Chat ID are required' };
      }
      const token = decryptSecret(cfg.telegramBotTokenEnc);
      await postJson(`https://api.telegram.org/bot${token}/sendMessage`, {
        chat_id: cfg.telegramChatId,
        text: sampleText,
      });
      return { ok: true };
    }

    if (channel === 'DISCORD') {
      if (!cfg.discordWebhookUrlEnc) {
        return { ok: false, error: 'Discord Webhook URL is required' };
      }
      const url = decryptSecret(cfg.discordWebhookUrlEnc);
      await postJson(url, {
        embeds: [
          {
            title: '✅ [NIMS Server Monitor] Test Notification',
            description: 'ระบบ Monitor Server / ESXi / VM เชื่อมต่อ Discord สำเร็จแล้ว',
            color: 0x10b981,
            timestamp: new Date().toISOString(),
          },
        ],
      });
      return { ok: true };
    }

    if (!cfg.lineChannelTokenEnc || !cfg.lineTargetId) {
      return { ok: false, error: 'LINE Channel Access Token and Group/User ID are required' };
    }
    const lineToken = decryptSecret(cfg.lineChannelTokenEnc);
    await postJson(
      'https://api.line.me/v2/bot/message/push',
      {
        to: cfg.lineTargetId,
        messages: [{ type: 'text', text: sampleText }],
      },
      { Authorization: `Bearer ${lineToken}` },
    );
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Test failed' };
  }
}
