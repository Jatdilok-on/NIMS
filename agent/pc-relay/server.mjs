/**
 * NIMS Self-Hosted PC Relay Server (Node.js + MongoDB)
 * Drop-in replacement for agent/relay/cloudflare-worker.js
 *
 * Routes:
 *   GET  /health                     -> health check
 *   GET  /api/agents/runtime/targets -> called by remote nims-agent.mjs
 *   POST /api/agents/runtime/report  -> called by remote nims-agent.mjs
 *   POST /bridge/targets             -> called by nims-relay-bridge.mjs (x-bridge-secret)
 *   GET  /bridge/reports             -> called by nims-relay-bridge.mjs (x-bridge-secret)
 *   POST /bridge/reports/ack         -> called by nims-relay-bridge.mjs (x-bridge-secret)
 */

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { MongoClient } from 'mongodb';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const raw = fs.readFileSync(filePath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (!(key in process.env)) process.env[key] = val;
  }
}

loadEnvFile(path.join(__dirname, '.env'));

const PORT = Number(process.env.PORT || 4100);
const HOST = process.env.HOST || '127.0.0.1';
const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/nims_pc_relay';
const BRIDGE_SECRET = process.env.BRIDGE_SECRET || '';
const MAX_BODY_BYTES = 5 * 1024 * 1024;

function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function timingSafeSecretMatch(provided, expected) {
  if (!provided || !expected) return false;
  const a = Buffer.from(sha256Hex(provided), 'utf8');
  const b = Buffer.from(sha256Hex(expected), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function extractBearerToken(req) {
  const auth = String(req.headers['authorization'] || '');
  if (!auth.toLowerCase().startsWith('bearer ')) return null;
  const token = auth.slice(7).trim();
  return token.length > 0 ? token : null;
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

async function main() {
  if (!BRIDGE_SECRET) {
    console.error('[PC-RELAY] ERROR: BRIDGE_SECRET is not set in .env');
    process.exit(1);
  }

  const client = new MongoClient(MONGO_URI);
  await client.connect();
  const db = client.db();
  const targetsCol = db.collection('relay_targets');
  const reportsCol = db.collection('relay_reports');

  await Promise.all([
    targetsCol.createIndex({ tokenHash: 1 }, { unique: true }),
    reportsCol.createIndex({ tokenHash: 1 }, { unique: true }),
    reportsCol.createIndex({ reportedAt: 1 }),
  ]);

  console.log(`[PC-RELAY] Connected to MongoDB: ${MONGO_URI}`);

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const reqPath = url.pathname;
      const method = (req.method || 'GET').toUpperCase();

      if (method === 'GET' && (reqPath === '/' || reqPath === '/health')) {
        return sendJson(res, 200, { ok: true, service: 'nims-pc-relay', storage: 'mongodb' });
      }

      // --- Remote Site Agent Endpoints ---
      if (method === 'GET' && reqPath === '/api/agents/runtime/targets') {
        const token = extractBearerToken(req);
        if (!token) return sendJson(res, 401, { error: 'Missing Authorization Bearer token' });

        const tokenHash = sha256Hex(token);
        const row = await targetsCol.findOne({ tokenHash }, { projection: { _id: 0, payload: 1 } });
        if (!row?.payload) {
          return sendJson(res, 503, {
            error: 'Targets not synced yet for this agent token. Check Notebook bridge.',
          });
        }
        return sendJson(res, 200, row.payload);
      }

      if (method === 'POST' && reqPath === '/api/agents/runtime/report') {
        const token = extractBearerToken(req);
        if (!token) return sendJson(res, 401, { error: 'Missing Authorization Bearer token' });

        let body;
        try {
          body = await readJsonBody(req);
        } catch (err) {
          const status = err?.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400;
          return sendJson(res, status, { error: 'Invalid JSON body' });
        }

        if (!body || !Array.isArray(body.results)) {
          return sendJson(res, 400, { error: 'Invalid ping report payload' });
        }

        const tokenHash = sha256Hex(token);
        const knownTarget = await targetsCol.findOne({ tokenHash }, { projection: { _id: 1 } });
        if (!knownTarget) {
          return sendJson(res, 403, { error: 'Unknown or unprovisioned agent token' });
        }

        const reportedAt = new Date().toISOString();
        await reportsCol.updateOne(
          { tokenHash },
          { $set: { tokenHash, payload: body, reportedAt } },
          { upsert: true },
        );

        return sendJson(res, 200, {
          ok: true,
          queued: true,
          updated: body.results.length,
          reportedAt,
        });
      }

      // --- NIMS Bridge Endpoints (protected by x-bridge-secret) ---
      if (reqPath.startsWith('/bridge/')) {
        const providedSecret = String(req.headers['x-bridge-secret'] || '');
        if (!timingSafeSecretMatch(providedSecret, BRIDGE_SECRET)) {
          return sendJson(res, 401, { error: 'Unauthorized bridge request' });
        }

        if (method === 'POST' && reqPath === '/bridge/targets') {
          let body;
          try {
            body = await readJsonBody(req);
          } catch {
            return sendJson(res, 400, { error: 'Invalid JSON body' });
          }

          const items = Array.isArray(body?.items) ? body.items : [];
          const deleteHashes = Array.isArray(body?.deleteTokenHashes) ? body.deleteTokenHashes : [];
          const now = new Date().toISOString();

          for (const item of items) {
            if (!item?.tokenHash || !item?.payload) continue;
            await targetsCol.updateOne(
              { tokenHash: String(item.tokenHash) },
              { $set: { tokenHash: String(item.tokenHash), payload: item.payload, updatedAt: now } },
              { upsert: true },
            );
          }

          if (deleteHashes.length > 0) {
            await targetsCol.deleteMany({
              tokenHash: { $in: deleteHashes.filter(Boolean).map(String) },
            });
          }

          return sendJson(res, 200, {
            ok: true,
            synced: items.length,
            deleted: deleteHashes.length,
          });
        }

        if (method === 'GET' && reqPath === '/bridge/reports') {
          const staleCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
          await reportsCol.deleteMany({ reportedAt: { $lt: staleCutoff } });

          const rows = await reportsCol
            .find({}, { projection: { _id: 0, tokenHash: 1, payload: 1, reportedAt: 1 } })
            .sort({ reportedAt: 1 })
            .limit(100)
            .toArray();

          return sendJson(res, 200, { ok: true, reports: rows });
        }

        if (method === 'POST' && reqPath === '/bridge/reports/ack') {
          let body;
          try {
            body = await readJsonBody(req);
          } catch {
            return sendJson(res, 400, { error: 'Invalid JSON body' });
          }

          const items = Array.isArray(body?.items) ? body.items : [];
          let acked = 0;
          for (const item of items) {
            if (!item?.tokenHash || !item?.reportedAt) continue;
            const del = await reportsCol.deleteOne({
              tokenHash: String(item.tokenHash),
              reportedAt: String(item.reportedAt),
            });
            acked += del.deletedCount || 0;
          }

          return sendJson(res, 200, { ok: true, acked });
        }
      }

      return sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      console.error('[PC-RELAY] Request error:', err);
      return sendJson(res, 500, { error: 'Internal server error' });
    }
  });

  server.listen(PORT, HOST, () => {
    console.log(`[PC-RELAY] Listening on http://${HOST}:${PORT}`);
  });
}

main().catch((err) => {
  console.error('[PC-RELAY] Fatal startup error:', err);
  process.exit(1);
});
