import http from 'http';
import https from 'https';
import type { NextApiRequest, NextApiResponse } from 'next';

export const config = {
  api: {
    bodyParser: false,
    externalResolver: true,
    responseLimit: false,
  },
};

const internalApiUrl = process.env.INTERNAL_API_URL || 'http://127.0.0.1:4000/api';

function cleanIp(ip?: string | null): string {
  return (ip || '').trim().replace(/^::ffff:/, '');
}

function isLoopbackIp(ip: string): boolean {
  return !ip || ip === '127.0.0.1' || ip === '::1' || ip === 'localhost';
}

export default function handler(req: NextApiRequest, res: NextApiResponse) {
  const targetBase = new URL(internalApiUrl);
  const subPath = req.url?.replace(/^\/api/, '') || '/';
  const targetPath = `${targetBase.pathname.replace(/\/$/, '')}${subPath}`;

  const forwarded = req.headers['x-forwarded-for'];
  const fwdList =
    typeof forwarded === 'string'
      ? forwarded.split(',').map((s) => cleanIp(s)).filter(Boolean)
      : [];
  const sockIp = cleanIp(req.socket?.remoteAddress);
  const clientIp =
    fwdList.find((ip) => !isLoopbackIp(ip)) ||
    (!isLoopbackIp(sockIp) ? sockIp : '') ||
    fwdList[0] ||
    sockIp;

  const headers: Record<string, string | string[] | undefined> = {
    ...req.headers,
    host: targetBase.host,
  };
  if (clientIp) {
    headers['x-forwarded-for'] = clientIp;
  }

  const transport = targetBase.protocol === 'https:' ? https : http;
  const proxyReq = transport.request(
    {
      hostname: targetBase.hostname,
      port: targetBase.port || (targetBase.protocol === 'https:' ? 443 : 80),
      path: targetPath,
      method: req.method,
      headers,
    },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
      proxyRes.pipe(res);
    },
  );

  proxyReq.on('error', () => {
    if (!res.headersSent) {
      res.status(502).json({ error: 'Backend API unavailable' });
    }
  });

  req.pipe(proxyReq);
}
