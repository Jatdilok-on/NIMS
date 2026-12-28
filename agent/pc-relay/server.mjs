/**
 * NIMS Self-Hosted PC Relay Server
 * Default storage: Built-in Node.js SQLite (node:sqlite, Node 22.5+) with JSON fallback (zero npm install!)
 * Optional storage: MongoDB (set STORAGE_MODE=mongodb in .env and run npm install)
 *
 * Routes (100% compatible with agent/relay/cloudflare-worker.js):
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
const STORAGE_MODE = (process.env.STORAGE_MODE || 'sqlite').toLowerCase();
const SQLITE_PATH = process.env.SQLITE_PATH || path.join(__dirname, 'relay.db');
const JSON_FALLBACK_PATH = process.env.JSON_STORE_PATH || path.join(__dirname, 'relay-store.json');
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

async function createStorage() {
  if (STORAGE_MODE === 'mongodb') {
    const { MongoClient } = await import('mongodb');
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
    return {
      kind: 'mongodb',
      async getTarget(tokenHash) {
        const row = await targetsCol.findOne({ tokenHash }, { projection: { _id: 0, payload: 1 } });
        return row?.payload ?? null;
      },
      async hasTarget(tokenHash) {
        return Boolean(await targetsCol.findOne({ tokenHash }, { projection: { _id: 1 } }));
      },
      async upsertTarget(tokenHash, payload, updatedAt) {
        await targetsCol.updateOne(
          { tokenHash },
          { $set: { tokenHash, payload, updatedAt } },
          { upsert: true },
        );
      },
      async deleteTargets(hashes) {
        if (hashes.length > 0) await targetsCol.deleteMany({ tokenHash: { $in: hashes } });
      },
      async upsertReport(tokenHash, payload, reportedAt) {
        await reportsCol.updateOne(
          { tokenHash },
          { $set: { tokenHash, payload, reportedAt } },
          { upsert: true },
        );
      },
      async listReports(staleCutoffIso) {
        await reportsCol.deleteMany({ reportedAt: { $lt: staleCutoffIso } });
        return reportsCol
          .find({}, { projection: { _id: 0, tokenHash: 1, payload: 1, reportedAt: 1 } })
          .sort({ reportedAt: 1 })
          .limit(100)
          .toArray();
      },
      async ackReport(tokenHash, reportedAt) {
        const del = await reportsCol.deleteOne({ tokenHash, reportedAt });
        return del.deletedCount || 0;
      },
    };
  }

  // Try built-in node:sqlite (Node 22.5+)
  try {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(SQLITE_PATH);
    db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS relay_targets (
        token_hash TEXT PRIMARY KEY,
        payload_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS relay_reports (
        token_hash TEXT PRIMARY KEY,
        payload_json TEXT NOT NULL,
        reported_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_relay_reports_time ON relay_reports(reported_at);
    `);
    const qGetTarget = db.prepare('SELECT payload_json FROM relay_targets WHERE token_hash = ?');
    const qHasTarget = db.prepare('SELECT 1 AS ok FROM relay_targets WHERE token_hash = ?');
    const qUpsertTarget = db.prepare(`
      INSERT INTO relay_targets (token_hash, payload_json, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(token_hash) DO UPDATE SET payload_json = excluded.payload_json, updated_at = excluded.updated_at
    `);
    const qDeleteTarget = db.prepare('DELETE FROM relay_targets WHERE token_hash = ?');
    const qUpsertReport = db.prepare(`
      INSERT INTO relay_reports (token_hash, payload_json, reported_at) VALUES (?, ?, ?)
      ON CONFLICT(token_hash) DO UPDATE SET payload_json = excluded.payload_json, reported_at = excluded.reported_at
    `);
    const qPurgeStale = db.prepare('DELETE FROM relay_reports WHERE reported_at < ?');
    const qListReports = db.prepare(
      'SELECT token_hash, payload_json, reported_at FROM relay_reports ORDER BY reported_at ASC LIMIT 100',
    );
    const qAckReport = db.prepare('DELETE FROM relay_reports WHERE token_hash = ? AND reported_at = ?');

    return {
      kind: 'sqlite',
      async getTarget(tokenHash) {
        const row = qGetTarget.get(tokenHash);
        return row ? JSON.parse(row.payload_json) : null;
      },
      async hasTarget(tokenHash) {
        return Boolean(qHasTarget.get(tokenHash));
      },
      async upsertTarget(tokenHash, payload, updatedAt) {
        qUpsertTarget.run(tokenHash, JSON.stringify(payload), updatedAt);
      },
      async deleteTargets(hashes) {
        for (const h of hashes) qDeleteTarget.run(h);
      },
      async upsertReport(tokenHash, payload, reportedAt) {
        qUpsertReport.run(tokenHash, JSON.stringify(payload), reportedAt);
      },
      async listReports(staleCutoffIso) {
        qPurgeStale.run(staleCutoffIso);
        return qListReports.all().map((row) => ({
          tokenHash: row.token_hash,
          payload: JSON.parse(row.payload_json),
          reportedAt: row.reported_at,
        }));
      },
      async ackReport(tokenHash, reportedAt) {
        const info = qAckReport.run(tokenHash, reportedAt);
        return Number(info?.changes || 0);
      },
    };
  } catch {
    // Fallback for Node < 22.5: zero-dependency local JSON file store
    let state = { targets: {}, reports: {} };
    if (fs.existsSync(JSON_FALLBACK_PATH)) {
      try {
        state = JSON.parse(fs.readFileSync(JSON_FALLBACK_PATH, 'utf8'));
      } catch {
        state = { targets: {}, reports: {} };
      }
    }
    const persist = () => fs.writeFileSync(JSON_FALLBACK_PATH, JSON.stringify(state), 'utf8');

    return {
      kind: 'json-file',
      async getTarget(tokenHash) {
        return state.targets[tokenHash]?.payload ?? null;
      },
      async hasTarget(tokenHash) {
        return Boolean(state.targets[tokenHash]);
      },
      async upsertTarget(tokenHash, payload, updatedAt) {
        state.targets[tokenHash] = { payload, updatedAt };
        persist();
      },
      async deleteTargets(hashes) {
        for (const h of hashes) delete state.targets[h];
        persist();
      },
      async upsertReport(tokenHash, payload, reportedAt) {
        state.reports[tokenHash] = { tokenHash, payload, reportedAt };
        persist();
      },
      async listReports(staleCutoffIso) {
        let changed = false;
        for (const [k, v] of Object.entries(state.reports)) {
          if (v.reportedAt < staleCutoffIso) {
            delete state.reports[k];
            changed = true;
          }
        }
        if (changed) persist();
        return Object.values(state.reports)
          .sort((a, b) => a.reportedAt.localeCompare(b.reportedAt))
          .slice(0, 100);
      },
      async ackReport(tokenHash, reportedAt) {
        if (state.reports[tokenHash]?.reportedAt === reportedAt) {
          delete state.reports[tokenHash];
          persist();
          return 1;
        }
        return 0;
      },
    };
  }
}

async function main() {
  if (!BRIDGE_SECRET) {
    console.error('[PC-RELAY] ERROR: BRIDGE_SECRET is not set in .env');
    process.exit(1);
  }

  const store = await createStorage();
  console.log(`[PC-RELAY] Storage mode ready: ${store.kind}`);

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const reqPath = url.pathname;
      const method = (req.method || 'GET').toUpperCase();

      if (method === 'GET' && (reqPath === '/' || reqPath === '/health')) {
        return sendJson(res, 200, { ok: true, service: 'nims-pc-relay', storage: store.kind });
      }

      if (method === 'GET' && reqPath === '/api/agents/runtime/targets') {
        const token = extractBearerToken(req);
        if (!token) return sendJson(res, 401, { error: 'Missing Authorization Bearer token' });

        const payload = await store.getTarget(sha256Hex(token));
        if (!payload) {
          return sendJson(res, 503, {
            error: 'Targets not synced yet for this agent token. Check Notebook bridge.',
          });
        }
        return sendJson(res, 200, payload);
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
        if (!(await store.hasTarget(tokenHash))) {
          return sendJson(res, 403, { error: 'Unknown or unprovisioned agent token' });
        }

        const reportedAt = new Date().toISOString();
        await store.upsertReport(tokenHash, body, reportedAt);
        return sendJson(res, 200, {
          ok: true,
          queued: true,
          updated: body.results.length,
          reportedAt,
        });
      }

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
            await store.upsertTarget(String(item.tokenHash), item.payload, now);
          }
          await store.deleteTargets(deleteHashes.filter(Boolean).map(String));

          return sendJson(res, 200, {
            ok: true,
            synced: items.length,
            deleted: deleteHashes.length,
          });
        }

        if (method === 'GET' && reqPath === '/bridge/reports') {
          const staleCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
          const reports = await store.listReports(staleCutoff);
          return sendJson(res, 200, { ok: true, reports });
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
            acked += await store.ackReport(String(item.tokenHash), String(item.reportedAt));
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
