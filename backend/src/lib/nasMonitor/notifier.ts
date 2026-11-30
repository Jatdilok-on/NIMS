import dgram from 'dgram';
import net from 'net';
import { NasAlertSeverity } from '@prisma/client';
import { prisma } from '../prisma';

export interface AlertDispatchInput {
  siteId?: string | null;
  alertId?: string | null;
  severity: NasAlertSeverity;
  subject: string;
  message: string;
}

function sendSyslogUdp(host: string, port: number, severity: NasAlertSeverity, subject: string, message: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const client = dgram.createSocket('udp4');
    // Facility 16 (local0), Severity: 2=Critical, 3=Error, 4=Warning, 6=Info
    const priMap: Record<NasAlertSeverity, number> = {
      CRITICAL: 16 * 8 + 2,
      HIGH: 16 * 8 + 3,
      WARNING: 16 * 8 + 4,
      LOW: 16 * 8 + 6,
    };
    const pri = priMap[severity] ?? 134;
    const timestamp = new Date().toISOString();
    const payload = Buffer.from(`<${pri}>1 ${timestamp} nims-nbsm - - - ${subject}: ${message}`);
    client.send(payload, port, host, (err) => {
      client.close();
      if (err) reject(err);
      else resolve();
    });
  });
}

function sendInternalSmtp(
  host: string,
  port: number,
  from: string,
  to: string,
  subject: string,
  body: string,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port, timeout: 4000 });
    const commands = [
      `HELO nims-nbsm.local\r\n`,
      `MAIL FROM:<${from}>\r\n`,
      `RCPT TO:<${to}>\r\n`,
      `DATA\r\n`,
      `From: ${from}\r\nTo: ${to}\r\nSubject: ${subject}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${body}\r\n.\r\n`,
      `QUIT\r\n`,
    ];
    let step = 0;

    socket.on('data', () => {
      if (step < commands.length) {
        socket.write(commands[step]);
        step += 1;
      } else {
        socket.end();
        resolve();
      }
    });
    socket.on('timeout', () => {
      socket.destroy();
      reject(new Error('Internal SMTP connection timed out'));
    });
    socket.on('error', (err) => {
      socket.destroy();
      reject(err);
    });
  });
}

/**
 * Dispatches NBSM alerts to local Dashboard log, optional internal LAN SMTP, and optional local Syslog.
 * Never makes outbound internet calls.
 */
export async function dispatchNasAlertNotification(input: AlertDispatchInput): Promise<void> {
  await prisma.nasNotificationLog.create({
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

  const config = await prisma.nasMonitorConfig.findUnique({ where: { key: 'default' } });
  if (!config) return;

  if (config.syslogEnabled && config.syslogHost) {
    try {
      await sendSyslogUdp(config.syslogHost, config.syslogPort || 514, input.severity, input.subject, input.message);
      await prisma.nasNotificationLog.create({
        data: {
          siteId: input.siteId ?? null,
          alertId: input.alertId ?? null,
          channel: 'SYSLOG',
          severity: input.severity,
          subject: input.subject,
          message: input.message,
          recipient: `${config.syslogHost}:${config.syslogPort || 514}`,
          deliveryStatus: 'SENT',
        },
      });
    } catch (err) {
      await prisma.nasNotificationLog.create({
        data: {
          siteId: input.siteId ?? null,
          alertId: input.alertId ?? null,
          channel: 'SYSLOG',
          severity: input.severity,
          subject: input.subject,
          message: input.message,
          recipient: `${config.syslogHost}:${config.syslogPort || 514}`,
          deliveryStatus: 'FAILED',
          errorMessage: err instanceof Error ? err.message : 'Syslog send failed',
        },
      });
    }
  }

  if (config.smtpEnabled && config.smtpHost && config.smtpFrom && config.smtpRecipients.length > 0) {
    for (const recipient of config.smtpRecipients) {
      try {
        await sendInternalSmtp(
          config.smtpHost,
          config.smtpPort || 25,
          config.smtpFrom,
          recipient,
          input.subject,
          input.message,
        );
        await prisma.nasNotificationLog.create({
          data: {
            siteId: input.siteId ?? null,
            alertId: input.alertId ?? null,
            channel: 'SMTP',
            severity: input.severity,
            subject: input.subject,
            message: input.message,
            recipient,
            deliveryStatus: 'SENT',
          },
        });
      } catch (err) {
        await prisma.nasNotificationLog.create({
          data: {
            siteId: input.siteId ?? null,
            alertId: input.alertId ?? null,
            channel: 'SMTP',
            severity: input.severity,
            subject: input.subject,
            message: input.message,
            recipient,
            deliveryStatus: 'FAILED',
            errorMessage: err instanceof Error ? err.message : 'SMTP send failed',
          },
        });
      }
    }
  }
}
