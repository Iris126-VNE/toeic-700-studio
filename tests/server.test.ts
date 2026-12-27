import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createAppServer } from '../server.mjs';

interface StartedServer {
  baseUrl: string;
  port: number;
  dataDir: string;
  distDir: string;
  close: () => Promise<void>;
}

async function rawHttpRequest(
  port: number,
  method: string,
  rawPath: string,
  body?: Buffer | string,
  headers?: Record<string, string>,
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        method,
        path: rawPath,
        headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
          });
        });
      },
    );
    req.on('error', reject);
    if (body !== undefined) {
      req.write(body);
    }
    req.end();
  });
}

describe('server.mjs integration', () => {
  let ctx: StartedServer;

  beforeEach(async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'toeic700-server-test-'));
    const dataDir = path.join(tmpRoot, 'data');
    const distDir = path.join(tmpRoot, 'dist');
    await fs.mkdir(dataDir, { recursive: true });
    await fs.mkdir(path.join(distDir, 'assets'), { recursive: true });
    await fs.writeFile(
      path.join(distDir, 'index.html'),
      '<!doctype html><html lang="vi"><body><div id="root">TOEIC SPA</div></body></html>',
      'utf8',
    );
    await fs.writeFile(
      path.join(distDir, 'assets', 'app.js'),
      'console.log("toeic");',
      'utf8',
    );
    await fs.writeFile(
      path.join(distDir, 'assets', 'style.css'),
      'body { margin: 0; }',
      'utf8',
    );

    const app = createAppServer({ distDir, dataDir, port: 0 });
    const started = await app.start();
    const port: number = started.port;

    ctx = {
      baseUrl: `http://127.0.0.1:${port}`,
      port,
      dataDir,
      distDir,
      close: async () => {
        await app.close();
        await fs.rm(tmpRoot, { recursive: true, force: true });
      },
    };
  });

  afterEach(async () => {
    if (ctx) {
      await ctx.close();
    }
  });

  it('test_state_roundtrip', async () => {
    const initial = await fetch(`${ctx.baseUrl}/api/state`);
    expect(initial.status).toBe(200);
    expect(await initial.json()).toEqual({ state: null });

    const payload = { version: 1, estimatedScore: 580 };
    const putRes = await fetch(`${ctx.baseUrl}/api/state`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    expect(putRes.status).toBe(200);
    const putBody = (await putRes.json()) as { ok: boolean; updatedAt: string };
    expect(putBody.ok).toBe(true);
    expect(typeof putBody.updatedAt).toBe('string');
    expect(Number.isNaN(Date.parse(putBody.updatedAt))).toBe(false);

    const after = await fetch(`${ctx.baseUrl}/api/state`);
    expect(after.status).toBe(200);
    expect(await after.json()).toEqual({ state: payload });

    const dataFiles = await fs.readdir(ctx.dataDir);
    expect(dataFiles.some((f) => f.endsWith('.tmp'))).toBe(false);
  });

  it('test_pack_and_media_lifecycle', async () => {
    const pack = {
      id: 'ets-2025-1',
      name: 'Đề ETS 2025 – Bộ 1',
      description: 'Bộ đề thử nghiệm có tiếng Việt',
      createdAt: '2026-12-27T15:00:00.000Z',
      questions: [
        { id: 'q1', part: 1, prompt: 'Look at the picture.' },
        { id: 'q2', part: 2, prompt: 'Listen to the question.' },
      ],
    };

    const createRes = await fetch(`${ctx.baseUrl}/api/packs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pack }),
    });
    expect(createRes.status).toBe(200);
    expect(await createRes.json()).toEqual({ ok: true, id: 'ets-2025-1' });

    const listBefore = await fetch(`${ctx.baseUrl}/api/packs`);
    expect(listBefore.status).toBe(200);
    expect(await listBefore.json()).toEqual({
      packs: [
        {
          id: 'ets-2025-1',
          name: 'Đề ETS 2025 – Bộ 1',
          description: 'Bộ đề thử nghiệm có tiếng Việt',
          createdAt: '2026-12-27T15:00:00.000Z',
          questionCount: 2,
          mediaCount: 0,
        },
      ],
    });

    const getRes = await fetch(`${ctx.baseUrl}/api/packs/ets-2025-1`);
    expect(getRes.status).toBe(200);
    expect(await getRes.json()).toEqual({ pack });

    const mp3Bytes = Buffer.from([0x49, 0x44, 0x33, 0x03, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05]);
    const uploadRes = await fetch(`${ctx.baseUrl}/api/packs/ets-2025-1/media/q1.mp3`, {
      method: 'PUT',
      headers: { 'Content-Type': 'audio/mpeg' },
      body: mp3Bytes,
    });
    expect(uploadRes.status).toBe(200);
    expect(await uploadRes.json()).toEqual({
      ok: true,
      url: '/api/packs/ets-2025-1/media/q1.mp3',
    });

    const listAfterMedia = await fetch(`${ctx.baseUrl}/api/packs`);
    const listAfterBody = (await listAfterMedia.json()) as {
      packs: Array<{ mediaCount: number }>;
    };
    expect(listAfterBody.packs[0].mediaCount).toBe(1);

    const mediaRes = await fetch(`${ctx.baseUrl}/api/packs/ets-2025-1/media/q1.mp3`);
    expect(mediaRes.status).toBe(200);
    expect(mediaRes.headers.get('content-type')).toContain('audio/mpeg');
    expect(mediaRes.headers.get('accept-ranges')).toBe('bytes');
    expect(Buffer.from(await mediaRes.arrayBuffer())).toEqual(mp3Bytes);

    const rangeRes = await fetch(`${ctx.baseUrl}/api/packs/ets-2025-1/media/q1.mp3`, {
      headers: { Range: 'bytes=0-3' },
    });
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.headers.get('content-type')).toContain('audio/mpeg');
    expect(rangeRes.headers.get('content-range')).toBe(`bytes 0-3/${mp3Bytes.length}`);
    expect(Buffer.from(await rangeRes.arrayBuffer())).toEqual(mp3Bytes.subarray(0, 4));

    const delRes = await fetch(`${ctx.baseUrl}/api/packs/ets-2025-1`, {
      method: 'DELETE',
    });
    expect(delRes.status).toBe(200);
    expect(await delRes.json()).toEqual({ ok: true });

    const missingPack = await fetch(`${ctx.baseUrl}/api/packs/ets-2025-1`);
    expect(missingPack.status).toBe(404);

    const missingMedia = await fetch(`${ctx.baseUrl}/api/packs/ets-2025-1/media/q1.mp3`);
    expect(missingMedia.status).toBe(404);

    await expect(fs.access(path.join(ctx.dataDir, 'packs', 'ets-2025-1'))).rejects.toThrow();
  });

  it('test_rejects_path_traversal', async () => {
    const secretFile = path.join(ctx.dataDir, 'progress.json');
    await fs.writeFile(secretFile, JSON.stringify({ secret: true }), 'utf8');

    const traversalCases: Array<{ method: string; rawPath: string; body?: Buffer }> = [
      {
        method: 'GET',
        rawPath: '/api/packs/demo/media/..%2F..%2Fprogress.json',
      },
      {
        method: 'PUT',
        rawPath: '/api/packs/demo/media/..%2F..%2Fprogress.json',
        body: Buffer.from('pwned'),
      },
      {
        method: 'GET',
        rawPath: '/api/packs/..%2Fevil',
      },
      {
        method: 'DELETE',
        rawPath: '/api/packs/..%2Fevil',
      },
      {
        method: 'GET',
        rawPath: '/api/packs/demo/media/../../progress.json',
      },
      {
        method: 'PUT',
        rawPath: '/api/packs/demo/media/../../progress.json',
        body: Buffer.from('pwned'),
      },
      {
        method: 'GET',
        rawPath: '/api/packs/../evil',
      },
      {
        method: 'GET',
        rawPath: '/api/packs/demo/media/.hidden.mp3',
      },
      {
        method: 'GET',
        rawPath: '/api/packs/demo/media/bad%00.mp3',
      },
    ];

    for (const tc of traversalCases) {
      const headers: Record<string, string> = {};
      if (tc.body) {
        headers['Content-Type'] = 'application/octet-stream';
        headers['Content-Length'] = String(tc.body.length);
      }
      const res = await rawHttpRequest(ctx.port, tc.method, tc.rawPath, tc.body, headers);
      expect(
        [400, 403].includes(res.status),
        `Expected 400/403 for ${tc.method} ${tc.rawPath}, got ${res.status}`,
      ).toBe(true);
    }

    const intact = JSON.parse(await fs.readFile(secretFile, 'utf8'));
    expect(intact).toEqual({ secret: true });
  });

  it('test_info_endpoint_returns_lan_urls', async () => {
    const res = await fetch(`${ctx.baseUrl}/api/info`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      port: number;
      lanUrls: string[];
      dataDir: string;
    };
    expect(body.port).toBe(ctx.port);
    expect(Array.isArray(body.lanUrls)).toBe(true);
    for (const url of body.lanUrls) {
      expect(url).toMatch(/^http:\/\/\d{1,3}(\.\d{1,3}){3}:\d+$/);
    }
    expect(body.dataDir).toBe(path.resolve(ctx.dataDir));
  });

  it('test_static_and_spa_fallback', async () => {
    const indexRes = await fetch(`${ctx.baseUrl}/`);
    expect(indexRes.status).toBe(200);
    expect(indexRes.headers.get('content-type')).toContain('text/html');
    expect(await indexRes.text()).toContain('TOEIC SPA');

    const jsRes = await fetch(`${ctx.baseUrl}/assets/app.js`);
    expect(jsRes.status).toBe(200);
    expect(jsRes.headers.get('content-type')).toContain('javascript');
    expect(await jsRes.text()).toContain('console.log("toeic")');

    const cssRes = await fetch(`${ctx.baseUrl}/assets/style.css`);
    expect(cssRes.status).toBe(200);
    expect(cssRes.headers.get('content-type')).toContain('text/css');

    const spaRes = await fetch(`${ctx.baseUrl}/practice/part-5`);
    expect(spaRes.status).toBe(200);
    expect(spaRes.headers.get('content-type')).toContain('text/html');
    expect(await spaRes.text()).toContain('TOEIC SPA');

    const api404 = await fetch(`${ctx.baseUrl}/api/unknown-endpoint`);
    expect(api404.status).toBe(404);
    expect(api404.headers.get('content-type')).toContain('application/json');
  });

  it('returns clean HTTP 413 JSON for oversized payloads instead of resetting the connection', async () => {
    const oversized = Buffer.alloc(10 * 1024 * 1024 + 1024, 0x61);
    const res = await rawHttpRequest(ctx.port, 'PUT', '/api/state', oversized, {
      'Content-Type': 'application/json',
      'Content-Length': String(oversized.length),
    });
    expect(res.status).toBe(413);
    expect(res.headers['content-type']).toContain('application/json');
    expect(res.headers.connection).toBe('close');
    expect(JSON.parse(res.body.toString('utf8'))).toEqual({ error: 'Payload too large' });
  });

  it('serializes concurrent state writes without corrupting JSON or leaving temp files', async () => {
    const responses = await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        fetch(`${ctx.baseUrl}/api/state`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ version: 1, seq: idx }),
        }),
      ),
    );
    for (const res of responses) {
      expect(res.status).toBe(200);
    }

    const finalRes = await fetch(`${ctx.baseUrl}/api/state`);
    expect(finalRes.status).toBe(200);
    const finalBody = (await finalRes.json()) as { state: { version: number; seq: number } };
    expect(finalBody.state.version).toBe(1);
    expect(typeof finalBody.state.seq).toBe('number');

    const dataFiles = await fs.readdir(ctx.dataDir);
    expect(dataFiles.some((f) => f.endsWith('.tmp'))).toBe(false);
  });
});
