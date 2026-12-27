import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'src', 'data');
const OUT_PATH = path.join(__dirname, 'audio-manifest.json');

const DATA_FILES = [
  { file: 'part1.ts', part: 1, questionExports: ['PART1_QUESTIONS'], groupExports: [] },
  { file: 'part2.ts', part: 2, questionExports: ['PART2_QUESTIONS'], groupExports: [] },
  { file: 'part3.ts', part: 3, questionExports: ['PART3_QUESTIONS'], groupExports: ['PART3_GROUPS'] },
  { file: 'part4.ts', part: 4, questionExports: ['PART4_QUESTIONS'], groupExports: ['PART4_GROUPS'] },
];

async function loadTsModule(filePath) {
  const source = await fs.readFile(filePath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    fileName: filePath,
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      importsNotUsedAsValues: ts.ImportsNotUsedAsValues.Remove,
      verbatimModuleSyntax: false,
    },
    reportDiagnostics: true,
  });

  const errors = (transpiled.diagnostics ?? []).filter(
    (d) => d.category === ts.DiagnosticCategory.Error,
  );
  if (errors.length > 0) {
    const formatted = errors
      .map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'))
      .join('; ');
    throw new Error(`TypeScript transpile errors in ${filePath}: ${formatted}`);
  }

  const jsCode = transpiled.outputText;
  if (/^\s*(import|export\s+\*?\s*from)\s/m.test(jsCode)) {
    throw new Error(`Unexpected runtime import found after transpiling ${filePath}`);
  }

  const dataUrl = `data:text/javascript;base64,${Buffer.from(jsCode, 'utf8').toString('base64')}`;
  return import(dataUrl);
}

function assertNormalizedUrl(url, expectedPrefix, context) {
  if (typeof url !== 'string' || !url.startsWith(expectedPrefix) || url.includes('..') || url.includes('\\')) {
    throw new Error(`Invalid URL "${url}" in ${context} (expected prefix "${expectedPrefix}")`);
  }
}

async function main() {
  const clipsByUrl = new Map();
  const imageUrlSet = new Set();
  const issues = [];

  const registerTurn = (turn, part, sourceId, idx) => {
    const ctx = `${sourceId} turn[${idx}]`;
    if (!turn || typeof turn !== 'object') {
      issues.push(`Malformed turn at ${ctx}`);
      return;
    }
    if (!turn.audioUrl) {
      issues.push(`Missing audioUrl at ${ctx}`);
      return;
    }
    if (!turn.voice || typeof turn.voice !== 'string') {
      issues.push(`Missing voice at ${ctx}`);
      return;
    }
    if (!turn.accent || typeof turn.accent !== 'string') {
      issues.push(`Missing accent at ${ctx}`);
      return;
    }
    if (!turn.text || typeof turn.text !== 'string' || !turn.text.trim()) {
      issues.push(`Empty text at ${ctx}`);
      return;
    }
    assertNormalizedUrl(turn.audioUrl, `/audio/p${part}/`, ctx);

    const existing = clipsByUrl.get(turn.audioUrl);
    if (existing) {
      if (
        existing.voice !== turn.voice ||
        existing.accent !== turn.accent ||
        existing.text !== turn.text
      ) {
        issues.push(`Conflicting duplicate audioUrl "${turn.audioUrl}" at ${ctx}`);
      }
      return;
    }

    clipsByUrl.set(turn.audioUrl, {
      audioUrl: turn.audioUrl,
      voice: turn.voice,
      accent: turn.accent,
      text: turn.text,
      part,
      sourceId,
    });
  };

  for (const spec of DATA_FILES) {
    const filePath = path.join(DATA_DIR, spec.file);
    const mod = await loadTsModule(filePath);

    for (const exportName of spec.questionExports) {
      const list = mod[exportName];
      if (!Array.isArray(list)) {
        throw new Error(`Expected array export "${exportName}" in ${spec.file}`);
      }
      for (const q of list) {
        if (q.imageUrl) {
          assertNormalizedUrl(q.imageUrl, '/images/', `question ${q.id}`);
          imageUrlSet.add(q.imageUrl);
        }
        if (Array.isArray(q.audioTurns)) {
          q.audioTurns.forEach((turn, idx) => registerTurn(turn, spec.part, q.id, idx));
        }
      }
    }

    for (const exportName of spec.groupExports) {
      const list = mod[exportName];
      if (!Array.isArray(list)) {
        throw new Error(`Expected array export "${exportName}" in ${spec.file}`);
      }
      for (const g of list) {
        if (g.graphic?.imageUrl) {
          assertNormalizedUrl(g.graphic.imageUrl, '/images/', `group ${g.id} graphic`);
          imageUrlSet.add(g.graphic.imageUrl);
        }
        if (Array.isArray(g.audioTurns)) {
          g.audioTurns.forEach((turn, idx) => registerTurn(turn, spec.part, g.id, idx));
        }
      }
    }
  }

  const imageUrls = Array.from(imageUrlSet).sort();
  if (imageUrls.length !== 12) {
    issues.push(`Expected 12 unique imageUrls across Part 1-4, found ${imageUrls.length}`);
  }
  for (const img of imageUrls) {
    if (!img.startsWith('/images/part1/') || !img.endsWith('.png')) {
      issues.push(`Unexpected Part 1 imageUrl format: "${img}"`);
    }
  }

  if (issues.length > 0) {
    console.error('Audio manifest validation failed:');
    for (const issue of issues) {
      console.error(`  - ${issue}`);
    }
    process.exit(1);
  }

  const clips = Array.from(clipsByUrl.values()).sort((a, b) =>
    a.audioUrl.localeCompare(b.audioUrl),
  );

  const byPart = {};
  const byAccent = {};
  const byVoice = {};
  for (const clip of clips) {
    const pKey = `p${clip.part}`;
    byPart[pKey] = (byPart[pKey] ?? 0) + 1;
    byAccent[clip.accent] = (byAccent[clip.accent] ?? 0) + 1;
    byVoice[clip.voice] = (byVoice[clip.voice] ?? 0) + 1;
  }

  const manifest = {
    version: 1,
    totalClips: clips.length,
    totalImages: imageUrls.length,
    byPart,
    byAccent,
    byVoice,
    imageUrls,
    clips,
  };

  await fs.writeFile(OUT_PATH, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  console.log(`Exported ${clips.length} unique audio clips and ${imageUrls.length} image URLs -> ${path.relative(ROOT, OUT_PATH)}`);
  console.log(`  By part:   ${JSON.stringify(byPart)}`);
  console.log(`  By accent: ${JSON.stringify(byAccent)}`);
  console.log(`  By voice:  ${JSON.stringify(byVoice)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
