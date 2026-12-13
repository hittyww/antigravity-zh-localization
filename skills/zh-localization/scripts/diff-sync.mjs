#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { parseLocalizationFile } from './lib/parsers.mjs';

const HELP = `Usage: node diff-sync.mjs --src <sourceFile> --tgt <targetFile> [options]

Options:
  --src <file>         Current source locale file (e.g. en.json)
  --tgt <file>         Existing target locale file (e.g. zh-CN.json)
  --base <file>        Optional previous source locale file (prior upstream baseline)
  --format <fmt>       auto|json|jsonc|properties|po|yaml|xml|strings|xcstrings
  --out <file>         Write JSON diff report to file
  --chunk-size <N>     Split pending (added + changed) items into N-sized chunks
  --chunk-dir <dir>    Directory to write chunk-001.json ... and manifest.json
  --json               Print JSON output to stdout`;

const { values } = parseArgs({
  args: process.argv.slice(2),
  options: {
    src: { type: 'string' },
    tgt: { type: 'string' },
    base: { type: 'string' },
    format: { type: 'string', default: 'auto' },
    out: { type: 'string' },
    'chunk-size': { type: 'string' },
    'chunk-dir': { type: 'string' },
    json: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (values.help) {
  console.log(HELP);
  process.exit(0);
}

if (!values.src || !values.tgt) {
  console.error('Error: Both --src and --tgt are required.\n' + HELP);
  process.exit(1);
}

const srcPath = path.resolve(values.src);
const tgtPath = path.resolve(values.tgt);
const basePath = values.base ? path.resolve(values.base) : null;

let srcParsed;
let tgtParsed;
let baseParsed = null;

try {
  srcParsed = parseLocalizationFile(srcPath, values.format);
  tgtParsed = fs.existsSync(tgtPath)
    ? parseLocalizationFile(tgtPath, values.format)
    : { format: srcParsed.format, entries: new Map(), warnings: [] };
  if (basePath) {
    baseParsed = parseLocalizationFile(basePath, values.format);
  }
} catch (err) {
  console.error(`Parse Error: ${err.message}`);
  process.exit(1);
}

const added = [];
const changed = [];
const removed = [];

for (const [key, srcVal] of srcParsed.entries.entries()) {
  const hasTarget = tgtParsed.entries.has(key);
  const tgtVal = hasTarget ? tgtParsed.entries.get(key) : undefined;
  const isEmptyTarget =
    !hasTarget || (typeof srcVal === 'string' && typeof tgtVal === 'string' && srcVal.trim() !== '' && tgtVal.trim() === '');

  if (isEmptyTarget) {
    added.push({ key, src: srcVal });
    continue;
  }

  if (baseParsed && baseParsed.entries.has(key)) {
    const oldSrc = baseParsed.entries.get(key);
    if (oldSrc !== srcVal) {
      changed.push({
        key,
        oldSrc,
        newSrc: srcVal,
        currentTgt: tgtVal,
      });
    }
  }
}

for (const [key, currentTgt] of tgtParsed.entries.entries()) {
  if (!srcParsed.entries.has(key)) {
    removed.push({ key, currentTgt });
  }
}

const chunkSize = values['chunk-size'] ? parseInt(values['chunk-size'], 10) : 0;
const chunkDir = values['chunk-dir'] ? path.resolve(values['chunk-dir']) : null;
const chunkFiles = [];

if (chunkSize > 0 && chunkDir) {
  const pending = [
    ...added.map((a) => ({ key: a.key, type: 'added', src: a.src, tgt: '' })),
    ...changed.map((c) => ({
      key: c.key,
      type: 'changed',
      src: c.newSrc,
      oldSrc: c.oldSrc,
      currentTgt: c.currentTgt,
      tgt: '',
    })),
  ];

  fs.mkdirSync(chunkDir, { recursive: true });
  const totalChunks = Math.ceil(pending.length / chunkSize);

  for (let i = 0; i < totalChunks; i++) {
    const slice = pending.slice(i * chunkSize, (i + 1) * chunkSize);
    const chunkName = `chunk-${String(i + 1).padStart(3, '0')}.json`;
    const chunkPath = path.join(chunkDir, chunkName);
    fs.writeFileSync(
      chunkPath,
      JSON.stringify({ chunkIndex: i + 1, totalChunks, items: slice }, null, 2) + '\n',
      'utf8'
    );
    chunkFiles.push({ file: chunkName, path: chunkPath, count: slice.length });
  }

  fs.writeFileSync(
    path.join(chunkDir, 'manifest.json'),
    JSON.stringify(
      {
        src: srcPath,
        tgt: tgtPath,
        chunkSize,
        totalPending: pending.length,
        totalChunks,
        chunks: chunkFiles,
      },
      null,
      2
    ) + '\n',
    'utf8'
  );
}

const report = {
  src: srcPath,
  tgt: tgtPath,
  base: basePath,
  format: srcParsed.format,
  summary: {
    added: added.length,
    changed: changed.length,
    removed: removed.length,
    totalPendingWork: added.length + changed.length,
  },
  chunks: chunkFiles,
  added,
  changed,
  removed,
};

if (values.out) {
  const outPath = path.resolve(values.out);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
}

if (values.json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`=== Localization Diff Sync (${srcParsed.format}) ===`);
  console.log(`Source : ${srcPath}`);
  console.log(`Target : ${tgtPath}`);
  if (basePath) console.log(`Base   : ${basePath}`);
  console.log(`Summary: +${added.length} added, ~${changed.length} changed, -${removed.length} removed`);
  if (values.out) console.log(`Saved  : ${path.resolve(values.out)}`);
  if (chunkFiles.length > 0) console.log(`Chunks : ${chunkFiles.length} file(s) written to ${chunkDir}`);

  if (added.length > 0) {
    console.log('\nAdded / Untranslated Keys:');
    added.forEach((item) => console.log(`  + ${item.key}: ${JSON.stringify(item.src)}`));
  }
  if (changed.length > 0) {
    console.log('\nChanged Source Keys (Need Re-translation):');
    changed.forEach((item) =>
      console.log(`  ~ ${item.key}: ${JSON.stringify(item.oldSrc)} -> ${JSON.stringify(item.newSrc)}`)
    );
  }
  if (removed.length > 0) {
    console.log('\nRemoved Keys (Orphaned in Target):');
    removed.forEach((item) => console.log(`  - ${item.key}`));
  }
}
