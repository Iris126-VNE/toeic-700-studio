import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const FILENAME_RE = /^[a-zA-Z0-9._-]{1,120}$/;

const MAX_JSON_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_MEDIA_BYTES = 50 * 1024 * 1024; // 50 MB

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
};

function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_TYPES[ext] || 'application/octet-stream';
}

function isContained(parentDir, targetPath, { allowSame = true } = {}) {
  const rel = path.relative(path.resolve(parentDir), path.resolve(targetPath));
  if (rel === '') return allowSame;
  return !rel.startsWith('..') && !path.isAbsolute(rel);
}

function isValidId(value) {
  return typeof value === 'string' && ID_RE.test(value);
}

function isValidFilename(value) {
  return (
    typeof value === 'string' &&
    FILENAME_RE.test(value) &&
    !value.startsWith('.') &&
    !value.includes('..')
  );
}

function safeDecodeSegment(raw) {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

function getLanUrls(port) {
  const interfaces = os.networkInterfaces();
  const urls = [];
  for (const entries of Object.values(interfaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === 'IPv4' && !entry.internal) {
        urls.push(`http://${entry.address}:${port}`);
      }
    }
  }
  return urls;
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(body);
}

class HttpError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

class PayloadTooLargeError extends HttpError {
  constructor(message = 'Payload too large') {
    super(413, message);
  }
}

async function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let failed = false;

    req.on('data', (chunk) => {
      if (failed) return;
      total += chunk.length;
      if (total > maxBytes) {
        failed = true;
        chunks.length = 0;
        req.resume();
        reject(new PayloadTooLargeError('Payload too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!failed) resolve(Buffer.concat(chunks));
    });
    req.on('error', (err) => {
      if (!failed) reject(err);
    });
  });
}

async function readJsonBody(req) {
  const buf = await readBody(req, MAX_JSON_BYTES);
  if (buf.length === 0) {
    throw new HttpError(400, 'Empty JSON body');
  }
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    throw new HttpError(400, 'Invalid JSON body');
  }
}

const fileWriteQueues = new Map();
const RENAME_RETRY_DELAYS_MS = [30, 60, 100, 150, 200];
const TRANSIENT_FS_ERRORS = new Set(['EPERM', 'EBUSY', 'EACCES']);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function enqueueFileWrite(filePath, task) {
  const key = path.resolve(filePath);
  const prev = fileWriteQueues.get(key) || Promise.resolve();
  const next = prev.catch(() => {}).then(task);
  const tracked = next.then(
    () => {},
    () => {},
  ).finally(() => {
    if (fileWriteQueues.get(key) === tracked) {
      fileWriteQueues.delete(key);
    }
  });
  fileWriteQueues.set(key, tracked);
  return next;
}

async function atomicWriteFile(filePath, data) {
  const resolved = path.resolve(filePath);
  return enqueueFileWrite(resolved, async () => {
    const dir = path.dirname(resolved);
    await fsp.mkdir(dir, { recursive: true });
    const tmpPath = `${resolved}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
    try {
      await fsp.writeFile(tmpPath, data);
      let lastErr = null;
      for (let attempt = 0; attempt <= RENAME_RETRY_DELAYS_MS.length; attempt += 1) {
        try {
          await fsp.rename(tmpPath, resolved);
          return;
        } catch (err) {
          lastErr = err;
          if (!err || !TRANSIENT_FS_ERRORS.has(err.code)) {
            throw err;
          }
          if (attempt < RENAME_RETRY_DELAYS_MS.length) {
            await sleep(RENAME_RETRY_DELAYS_MS[attempt]);
          }
        }
      }
      if (lastErr && (lastErr.code === 'EPERM' || lastErr.code === 'EBUSY')) {
        await fsp.copyFile(tmpPath, resolved);
        await fsp.rm(tmpPath, { force: true });
        return;
      }
      throw lastErr;
    } catch (err) {
      await fsp.rm(tmpPath, { force: true }).catch(() => {});
      throw err;
    }
  });
}

function isAllowedMediaContentType(headerValue) {
  if (!headerValue) return true;
  const mediaType = headerValue.split(';')[0].trim().toLowerCase();
  return (
    mediaType.startsWith('image/') ||
    mediaType.startsWith('audio/') ||
    mediaType === 'application/octet-stream'
  );
}

function parseRangeHeader(rangeHeader, fileSize) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) return null;
  const [, startStr, endStr] = match;
  if (startStr === '' && endStr === '') return null;

  let start;
  let end;
  if (startStr === '') {
    const suffix = Number(endStr);
    if (!Number.isFinite(suffix) || suffix <= 0) return null;
    start = Math.max(0, fileSize - suffix);
    end = fileSize - 1;
  } else if (endStr === '') {
    start = Number(startStr);
    end = fileSize - 1;
  } else {
    start = Number(startStr);
    end = Number(endStr);
  }

  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end < start ||
    start >= fileSize
  ) {
    return null;
  }
  return { start, end: Math.min(end, fileSize - 1) };
}

function streamFileWithRange(req, res, filePath, stat, { cacheControl = 'no-cache' } = {}) {
  const mime = getMimeType(filePath);
  const rangeHeader = req.headers.range;
  const baseHeaders = {
    'Content-Type': mime,
    'Accept-Ranges': 'bytes',
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff',
  };

  if (rangeHeader) {
    const range = parseRangeHeader(rangeHeader, stat.size);
    if (!range) {
      res.writeHead(416, {
        ...baseHeaders,
        'Content-Range': `bytes */${stat.size}`,
      });
      res.end();
      return;
    }

    const { start, end } = range;
    const chunkSize = end - start + 1;
    res.writeHead(206, {
      ...baseHeaders,
      'Content-Range': `bytes ${start}-${end}/${stat.size}`,
      'Content-Length': chunkSize,
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    const stream = fs.createReadStream(filePath, { start, end });
    res.on('close', () => stream.destroy());
    stream.on('error', () => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
    stream.pipe(res);
    return;
  }

  res.writeHead(200, {
    ...baseHeaders,
    'Content-Length': stat.size,
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = fs.createReadStream(filePath);
  res.on('close', () => stream.destroy());
  stream.on('error', () => {
    if (!res.headersSent) res.writeHead(500);
    res.end();
  });
  stream.pipe(res);
}

/**
 * Create the TOEIC 700 Studio zero-dependency HTTP server.
 *
 * @param {object} [options]
 * @param {string} [options.distDir]
 * @param {string} [options.dataDir]
 * @param {number} [options.port]
 */
export function createAppServer({
  distDir = path.join(__dirname, 'dist'),
  dataDir = path.join(__dirname, 'data'),
  port = Number(process.env.PORT || 5173),
} = {}) {
  const resolvedDistDir = path.resolve(distDir);
  const resolvedDataDir = path.resolve(dataDir);
  const stateFilePath = path.join(resolvedDataDir, 'state.json');
  const packsDir = path.join(resolvedDataDir, 'packs');

  let boundPort = port;

  async function handleApi(req, res, rawSegments) {
    const method = req.method || 'GET';

    // /api/info
    if (rawSegments.length === 2 && rawSegments[1] === 'info') {
      if (method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed' });
      return sendJson(res, 200, {
        port: boundPort,
        lanUrls: getLanUrls(boundPort),
        dataDir: resolvedDataDir,
      });
    }

    // /api/state
    if (rawSegments.length === 2 && rawSegments[1] === 'state') {
      if (method === 'GET') {
        try {
          const raw = await fsp.readFile(stateFilePath, 'utf8');
          const parsed = JSON.parse(raw);
          const state =
            parsed && typeof parsed === 'object' && Object.prototype.hasOwnProperty.call(parsed, 'state')
              ? parsed.state
              : parsed;
          return sendJson(res, 200, { state });
        } catch (err) {
          if (err && err.code === 'ENOENT') {
            return sendJson(res, 200, { state: null });
          }
          throw err;
        }
      }
      if (method === 'PUT') {
        const body = await readJsonBody(req);
        const updatedAt = new Date().toISOString();
        await atomicWriteFile(
          stateFilePath,
          Buffer.from(JSON.stringify({ updatedAt, state: body }, null, 2), 'utf8'),
        );
        return sendJson(res, 200, { ok: true, updatedAt });
      }
      return sendJson(res, 405, { error: 'Method not allowed' });
    }

    // /api/packs
    if (rawSegments.length === 2 && rawSegments[1] === 'packs') {
      if (method === 'GET') {
        let entries = [];
        try {
          entries = await fsp.readdir(packsDir, { withFileTypes: true });
        } catch (err) {
          if (err && err.code === 'ENOENT') {
            return sendJson(res, 200, { packs: [] });
          }
          throw err;
        }

        const packs = [];
        for (const entry of entries) {
          if (!entry.isDirectory() || !isValidId(entry.name)) continue;
          const packDir = path.join(packsDir, entry.name);
          if (!isContained(packsDir, packDir, { allowSame: false })) continue;
          const packFile = path.join(packDir, 'pack.json');
          try {
            const raw = await fsp.readFile(packFile, 'utf8');
            const pack = JSON.parse(raw);
            let mediaCount = 0;
            try {
              const mediaEntries = await fsp.readdir(path.join(packDir, 'media'), {
                withFileTypes: true,
              });
              mediaCount = mediaEntries.filter((m) => m.isFile() && isValidFilename(m.name)).length;
            } catch (mediaErr) {
              if (!mediaErr || mediaErr.code !== 'ENOENT') throw mediaErr;
            }
            packs.push({
              id: typeof pack.id === 'string' ? pack.id : entry.name,
              name: typeof pack.name === 'string' ? pack.name : entry.name,
              description: typeof pack.description === 'string' ? pack.description : '',
              createdAt: typeof pack.createdAt === 'string' ? pack.createdAt : '',
              questionCount: Array.isArray(pack.questions)
                ? pack.questions.length
                : typeof pack.questionCount === 'number'
                  ? pack.questionCount
                  : 0,
              mediaCount,
            });
          } catch (readErr) {
            if (readErr && (readErr.code === 'ENOENT' || readErr instanceof SyntaxError)) {
              continue;
            }
            throw readErr;
          }
        }

        packs.sort((a, b) => {
          const cmp = b.createdAt.localeCompare(a.createdAt);
          return cmp !== 0 ? cmp : a.id.localeCompare(b.id);
        });
        return sendJson(res, 200, { packs });
      }

      if (method === 'POST') {
        const body = await readJsonBody(req);
        const pack = body && typeof body === 'object' ? body.pack : null;
        if (!pack || typeof pack !== 'object' || Array.isArray(pack)) {
          return sendJson(res, 400, { error: 'Request body must include a pack object' });
        }
        if (!isValidId(pack.id)) {
          return sendJson(res, 400, { error: 'Invalid pack id' });
        }
        const packDir = path.join(packsDir, pack.id);
        if (!isContained(packsDir, packDir, { allowSame: false })) {
          return sendJson(res, 403, { error: 'Forbidden path' });
        }
        const packFile = path.join(packDir, 'pack.json');
        await atomicWriteFile(packFile, Buffer.from(JSON.stringify(pack, null, 2), 'utf8'));
        return sendJson(res, 200, { ok: true, id: pack.id });
      }

      return sendJson(res, 405, { error: 'Method not allowed' });
    }

    // /api/packs/:id
    if (rawSegments.length === 3 && rawSegments[1] === 'packs') {
      const id = safeDecodeSegment(rawSegments[2]);
      if (!isValidId(id)) {
        return sendJson(res, 400, { error: 'Invalid pack id' });
      }
      const packDir = path.join(packsDir, id);
      if (!isContained(packsDir, packDir, { allowSame: false })) {
        return sendJson(res, 403, { error: 'Forbidden path' });
      }
      const packFile = path.join(packDir, 'pack.json');

      if (method === 'GET') {
        try {
          const raw = await fsp.readFile(packFile, 'utf8');
          const pack = JSON.parse(raw);
          return sendJson(res, 200, { pack });
        } catch (err) {
          if (err && err.code === 'ENOENT') {
            return sendJson(res, 404, { error: 'Pack not found' });
          }
          throw err;
        }
      }

      if (method === 'DELETE') {
        await fsp.rm(packDir, { recursive: true, force: true });
        return sendJson(res, 200, { ok: true });
      }

      return sendJson(res, 405, { error: 'Method not allowed' });
    }

    // /api/packs/:id/media/:filename
    if (rawSegments.length === 5 && rawSegments[1] === 'packs' && rawSegments[3] === 'media') {
      const id = safeDecodeSegment(rawSegments[2]);
      const filename = safeDecodeSegment(rawSegments[4]);
      if (!isValidId(id) || !isValidFilename(filename)) {
        return sendJson(res, 400, { error: 'Invalid pack id or media filename' });
      }
      const packDir = path.join(packsDir, id);
      const mediaDir = path.join(packDir, 'media');
      const mediaFile = path.join(mediaDir, filename);
      if (
        !isContained(packsDir, packDir, { allowSame: false }) ||
        !isContained(mediaDir, mediaFile, { allowSame: false })
      ) {
        return sendJson(res, 403, { error: 'Forbidden path' });
      }

      if (method === 'PUT') {
        if (!isAllowedMediaContentType(req.headers['content-type'])) {
          return sendJson(res, 415, { error: 'Unsupported media type' });
        }
        const buf = await readBody(req, MAX_MEDIA_BYTES);
        await atomicWriteFile(mediaFile, buf);
        return sendJson(res, 200, {
          ok: true,
          url: `/api/packs/${id}/media/${filename}`,
        });
      }

      if (method === 'GET' || method === 'HEAD') {
        let stat;
        try {
          stat = await fsp.stat(mediaFile);
        } catch (err) {
          if (err && err.code === 'ENOENT') {
            return sendJson(res, 404, { error: 'Media file not found' });
          }
          throw err;
        }
        if (!stat.isFile()) {
          return sendJson(res, 404, { error: 'Media file not found' });
        }
        streamFileWithRange(req, res, mediaFile, stat, { cacheControl: 'private, max-age=3600' });
        return;
      }

      return sendJson(res, 405, { error: 'Method not allowed' });
    }

    return sendJson(res, 404, { error: 'API route not found' });
  }

  async function handleStatic(req, res, rawPathname) {
    const method = req.method || 'GET';
    if (method !== 'GET' && method !== 'HEAD') {
      return sendJson(res, 405, { error: 'Method not allowed' });
    }

    const decoded = safeDecodeSegment(rawPathname);
    if (decoded === null || decoded.includes('\0') || decoded.includes('\\')) {
      return sendJson(res, 400, { error: 'Invalid path' });
    }

    const relativeReqPath = decoded.replace(/^\/+/, '');
    const candidate = path.resolve(resolvedDistDir, relativeReqPath);
    if (!isContained(resolvedDistDir, candidate)) {
      return sendJson(res, 403, { error: 'Forbidden path' });
    }

    const serveCandidate = async (filePath) => {
      try {
        const stat = await fsp.stat(filePath);
        if (stat.isFile()) {
          streamFileWithRange(req, res, filePath, stat, {
            cacheControl: path.extname(filePath) === '.html' ? 'no-cache' : 'public, max-age=3600',
          });
          return true;
        }
      } catch (err) {
        if (!err || err.code !== 'ENOENT') throw err;
      }
      return false;
    };

    if (relativeReqPath !== '' && (await serveCandidate(candidate))) {
      return;
    }

    const indexPath = path.join(resolvedDistDir, 'index.html');
    if (await serveCandidate(indexPath)) {
      return;
    }

    return sendJson(res, 404, { error: 'index.html not found in distDir' });
  }

  const server = http.createServer(async (req, res) => {
    try {
      const rawUrl = req.url || '/';
      const qIndex = rawUrl.indexOf('?');
      const rawPathname = qIndex === -1 ? rawUrl : rawUrl.slice(0, qIndex);

      if (
        rawPathname.includes('\0') ||
        /%00/i.test(rawPathname) ||
        rawPathname.includes('\\') ||
        /%5c/i.test(rawPathname)
      ) {
        return sendJson(res, 400, { error: 'Invalid path' });
      }

      const rawSegments = rawPathname.split('/').filter((seg) => seg.length > 0);
      if (rawSegments.some((seg) => seg === '..' || seg === '.')) {
        return sendJson(res, 400, { error: 'Path traversal rejected' });
      }

      if (rawSegments[0] === 'api') {
        await handleApi(req, res, rawSegments);
        return;
      }

      await handleStatic(req, res, rawPathname);
    } catch (err) {
      if (err instanceof HttpError) {
        if (!res.headersSent) {
          const extraHeaders = err.statusCode === 413 ? { Connection: 'close' } : {};
          sendJson(res, err.statusCode, { error: err.message }, extraHeaders);
        } else {
          res.end();
        }
        return;
      }
      console.error('[server.mjs] Request error:', err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: 'Internal server error' });
      } else {
        res.end();
      }
    }
  });

  function start() {
    return new Promise((resolve, reject) => {
      const onError = (err) => {
        server.removeListener('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        server.removeListener('error', onError);
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          boundPort = addr.port;
        }
        resolve({
          port: boundPort,
          lanUrls: getLanUrls(boundPort),
          dataDir: resolvedDataDir,
        });
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port, '0.0.0.0');
    });
  }

  function close() {
    return new Promise((resolve, reject) => {
      if (!server.listening) {
        resolve();
        return;
      }
      server.close((err) => {
        if (err) reject(err);
        else resolve();
      });
      server.closeAllConnections?.();
    });
  }

  return { server, start, close };
}

function normalizeEntryPath(filePath) {
  const resolved = path.resolve(filePath);
  let canonical = resolved;
  try {
    canonical = fs.realpathSync(resolved);
  } catch {
    // Fall back to resolved path if realpath is unavailable.
  }
  return process.platform === 'win32' ? canonical.toLowerCase() : canonical;
}

const isMain =
  Boolean(process.argv[1]) &&
  normalizeEntryPath(process.argv[1]) === normalizeEntryPath(fileURLToPath(import.meta.url));

if (isMain) {
  const port = Number(process.env.PORT || 5173);
  const app = createAppServer({ port });
  app
    .start()
    .then(({ port: boundPort, lanUrls, dataDir }) => {
      console.log('');
      console.log('=== TOEIC 700 Studio Server ===');
      console.log(`PC:   http://localhost:${boundPort}`);
      if (lanUrls.length > 0) {
        console.log('Phone / LAN (cung Wi-Fi):');
        for (const url of lanUrls) {
          console.log(`      ${url}`);
        }
      } else {
        console.log('Phone / LAN: (khong tim thay IPv4 LAN)');
      }
      console.log(`Data: ${dataDir}`);
      console.log('Nhan Ctrl+C de dung server.');
      console.log('');
    })
    .catch((err) => {
      console.error('Khong the khoi dong server:', err);
      process.exit(1);
    });
}
