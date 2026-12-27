import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function parseArgs(argv) {
  const opts = {
    manifest: path.join(__dirname, 'audio-manifest.json'),
    publicDir: path.join(ROOT, 'public'),
    withImages: false,
    minAudioBytes: 2048,
    minImageBytes: 1024,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--with-images') {
      opts.withImages = true;
    } else if (arg === '--manifest' && argv[i + 1]) {
      opts.manifest = path.resolve(argv[++i]);
    } else if (arg === '--public-dir' && argv[i + 1]) {
      opts.publicDir = path.resolve(argv[++i]);
    } else if (arg === '--min-audio-bytes' && argv[i + 1]) {
      opts.minAudioBytes = Number(argv[++i]);
    } else if (arg === '--min-image-bytes' && argv[i + 1]) {
      opts.minImageBytes = Number(argv[++i]);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

function resolveUnderPublic(publicDir, url) {
  if (typeof url !== 'string' || !url.startsWith('/') || url.includes('\\') || url.split('/').includes('..')) {
    throw new Error(`Unsafe asset URL: ${url}`);
  }
  const resolvedRoot = path.resolve(publicDir);
  const resolvedTarget = path.resolve(resolvedRoot, url.slice(1));
  if (!resolvedTarget.startsWith(resolvedRoot + path.sep)) {
    throw new Error(`Resolved path escapes public directory: ${resolvedTarget}`);
  }
  return resolvedTarget;
}

async function readMagic(filePath, length) {
  const handle = await fs.open(filePath, 'r');
  try {
    const buf = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buf, 0, length, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

function isMp3Header(buf) {
  if (buf.length < 2) return false;
  if (buf.length >= 3 && buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) return true; // ID3
  return buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0; // MPEG frame sync
}

function isPngHeader(buf) {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (buf.length < sig.length) return false;
  return sig.every((byte, idx) => buf[idx] === byte);
}

function isJpegHeader(buf) {
  return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
}

function isWebpHeader(buf) {
  if (buf.length < 12) return false;
  return (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  );
}

function isValidImageHeader(buf) {
  return isJpegHeader(buf) || isPngHeader(buf) || isWebpHeader(buf);
}

async function checkFileList(urls, { publicDir, minBytes, kind }) {
  const missing = [];
  const invalid = [];
  let totalBytes = 0;

  for (const url of urls) {
    const filePath = resolveUnderPublic(publicDir, url);
    let stat;
    try {
      stat = await fs.stat(filePath);
    } catch {
      missing.push(url);
      continue;
    }

    if (!stat.isFile()) {
      invalid.push(`${url} (not a file)`);
      continue;
    }
    if (stat.size <= minBytes) {
      invalid.push(`${url} (${stat.size} bytes <= ${minBytes})`);
      continue;
    }

    const magic = await readMagic(filePath, 12);
    if (kind === 'audio' && !isMp3Header(magic)) {
      invalid.push(`${url} (invalid MP3 header: ${magic.subarray(0, 4).toString('hex')})`);
      continue;
    }
    if (kind === 'image' && !isValidImageHeader(magic)) {
      invalid.push(`${url} (invalid image header: ${magic.subarray(0, 8).toString('hex')})`);
      continue;
    }

    totalBytes += stat.size;
  }

  return {
    total: urls.length,
    valid: urls.length - missing.length - invalid.length,
    missing,
    invalid,
    totalBytes,
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const raw = JSON.parse(await fs.readFile(opts.manifest, 'utf8'));
  const clips = Array.isArray(raw) ? raw : raw.clips;
  const imageUrls = Array.isArray(raw?.imageUrls) ? raw.imageUrls : [];

  if (!Array.isArray(clips) || clips.length === 0) {
    throw new Error(`No audio clips found in manifest: ${opts.manifest}`);
  }

  const audioUrls = Array.from(new Set(clips.map((c) => c.audioUrl)));
  const audioRes = await checkFileList(audioUrls, {
    publicDir: opts.publicDir,
    minBytes: opts.minAudioBytes,
    kind: 'audio',
  });

  const audioMb = (audioRes.totalBytes / (1024 * 1024)).toFixed(2);
  let hasError = audioRes.missing.length > 0 || audioRes.invalid.length > 0;

  let summary = `AUDIO: ${audioRes.valid}/${audioRes.total} valid, ${audioRes.missing.length} missing, ${audioRes.invalid.length} empty/corrupt (${audioMb} MB)`;
  let imgRes = null;

  if (opts.withImages) {
    if (imageUrls.length === 0) {
      throw new Error('Manifest has no imageUrls to verify for --with-images');
    }
    imgRes = await checkFileList(imageUrls, {
      publicDir: opts.publicDir,
      minBytes: opts.minImageBytes,
      kind: 'image',
    });
    const imgMb = (imgRes.totalBytes / (1024 * 1024)).toFixed(2);
    summary += ` | IMAGES: ${imgRes.valid}/${imgRes.total} valid, ${imgRes.missing.length} missing, ${imgRes.invalid.length} empty/corrupt (${imgMb} MB)`;
    if (imgRes.missing.length > 0 || imgRes.invalid.length > 0) {
      hasError = true;
    }
  }

  console.log(summary);

  if (audioRes.missing.length > 0) {
    console.error('Missing audio:', audioRes.missing.join(', '));
  }
  if (audioRes.invalid.length > 0) {
    console.error('Invalid audio:', audioRes.invalid.join(', '));
  }
  if (imgRes && imgRes.missing.length > 0) {
    console.error('Missing images:', imgRes.missing.join(', '));
  }
  if (imgRes && imgRes.invalid.length > 0) {
    console.error('Invalid images:', imgRes.invalid.join(', '));
  }
  if (hasError) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
