import net from 'node:net';
import tls from 'node:tls';
import { decryptSecret } from '../crypto';
import { prisma } from '../prisma';

export function encodeMimeHeaderUtf8(text: string): string {
  const clean = text.replace(/[\r\n\0]+/g, ' ').trim();
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  return `=?UTF-8?B?${Buffer.from(clean, 'utf8').toString('base64')}?=`;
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

    const dotStuffedBody = opts.body.replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..');
    const mimePayload = [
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

export function formatBatchedAlertPayload(items: ServerAlertDispatchInput[]): {
  subject: string;
  fullText: string;
  highestSeverity: 'WARNING' | 'CRITICAL';
  hostCount: number;
} {
  if (items.length === 1) {
    const item = items[0];
    const badge = item.severity === 'CRITICAL' ? '🔴 [CRITICAL]' : '🟡 [WARNING]';
    const subject = `${badge} ${item.subject}`;
    const fullText = `${subject}\nHost: ${item.hostName}${item.hostIp ? ` (${item.hostIp})` : ''}\nMetric: ${item.metricType}\nDetail: ${item.message}`;
    return {
      subject,
      fullText,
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

  return { subject, fullText, highestSeverity, hostCount };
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

  const { subject, fullText, highestSeverity } = formatBatchedAlertPayload(batch);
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
