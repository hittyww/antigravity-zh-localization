#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { IGNORED_DIRS, readUtf8Text } from './lib/parsers.mjs';

const HELP = `Usage: node extract-hardcoded.mjs <targetDir> [options]

Extract candidate hardcoded user-visible English UI/CLI strings from source code
(JSX text, UI attributes, alert/toast/Notice/VS Code notifications, CLI descriptions)
while filtering out imports, URLs, paths, CSS classes, and code identifiers.

Options:
  --ext <list>       Comma-separated extensions (default: .ts,.tsx,.js,.jsx,.vue,.svelte,.py)
  --min-len <N>      Minimum candidate length (default: 3)
  --max-files <N>    Maximum source files to scan (default: 2000)
  --out <file>       Write JSON report to file
  --json             Print JSON output to stdout`;

const { values, positionals } = parseArgs({
  args: process.argv.slice(2),
  options: {
    ext: { type: 'string', default: '.ts,.tsx,.js,.jsx,.vue,.svelte,.py' },
    'min-len': { type: 'string', default: '3' },
    'max-files': { type: 'string', default: '2000' },
    out: { type: 'string' },
    json: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
  allowPositionals: true,
});

if (values.help) {
  console.log(HELP);
  process.exit(0);
}

const targetDir = path.resolve(positionals[0] || '.');
if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
  console.error(`Error: targetDir does not exist or is not a directory: ${targetDir}`);
  process.exit(1);
}

const allowedExts = new Set(
  values.ext
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
);
const minLen = Math.max(1, parseInt(values['min-len'], 10) || 3);
const maxFiles = Math.max(1, parseInt(values['max-files'], 10) || 2000);

function isNoiseText(raw) {
  const s = raw.trim();
  if (s.length < minLen) return true;
  if (/[\u4e00-\u9fff]/.test(s)) return true; // Already localized
  if (!/[A-Za-z]{2,}/.test(s)) return true;
  if (/^https?:\/\//i.test(s)) return true;
  if (/^[./\\~@]/.test(s) || /^[\w-]+\/[\w./-]+$/.test(s)) return true; // File path
  if (/^[a-z]+(?:-[a-z0-9]+)+$/.test(s)) return true; // kebab-case token / css class
  if (/^[a-z]+[A-Z][A-Za-z0-9]*$/.test(s)) return true; // camelCase identifier
  if (/^[A-Z0-9_]+$/.test(s)) return true; // CONSTANT_NAME
  if (/^[a-z0-9_]+(?:\.[a-z0-9_]+)+$/.test(s)) return true; // i18n.key.path
  return false;
}

const UI_ATTR_RE =
  /\b(?:title|placeholder|aria-label|alt|label|tooltip|description)\s*=\s*(?:"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)')/g;
const UI_CALL_RE =
  /(?:\b(?:alert|confirm|prompt)\s*\(|\btoast(?:\.\w+)?\s*\(|\bnotify\w*\s*\(|\bnew\s+(?:Notice|Error)\s*\(|\bshow(?:Information|Warning|Error)Message\s*\(|\.(?:description|setName|setDesc|setTooltip|setPlaceholder|setButtonText)\s*\(|\bconsole\.(?:warn|error)\s*\()\s*(?:"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)'|`([^`\\$]*(?:\\.[^`\\$]*)*)`)/g;
const JSX_TEXT_RE = />([^<>{}\r\n]+)</g;

const candidates = [];
let scannedSourceFiles = 0;

function extractFromFile(fullPath, relPath, ext) {
  const text = readUtf8Text(fullPath);
  const lines = text.split(/\r?\n/);
  const isMarkupCapable = ['.tsx', '.jsx', '.vue', '.svelte', '.html'].includes(ext);

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*') || trimmed.startsWith('#')) {
      continue;
    }
    if (/^(?:import|export\s+\*|from)\b/.test(trimmed) || /\brequire\s*\(/.test(trimmed)) {
      continue;
    }

    const lineHits = new Set();
    const record = (category, rawText) => {
      const cleaned = rawText.replace(/\s+/g, ' ').trim();
      if (isNoiseText(cleaned)) return;
      const sig = `${category}::${cleaned}`;
      if (lineHits.has(sig)) return;
      lineHits.add(sig);
      candidates.push({ file: relPath, line: idx + 1, category, text: cleaned });
    };

    let m;
    UI_ATTR_RE.lastIndex = 0;
    while ((m = UI_ATTR_RE.exec(line)) !== null) {
      record('ui-attr', m[1] ?? m[2] ?? '');
    }

    UI_CALL_RE.lastIndex = 0;
    while ((m = UI_CALL_RE.exec(line)) !== null) {
      record('ui-call', m[1] ?? m[2] ?? m[3] ?? '');
    }

    if (isMarkupCapable) {
      JSX_TEXT_RE.lastIndex = 0;
      while ((m = JSX_TEXT_RE.exec(line)) !== null) {
        const inner = m[1].trim();
        // Exclude pure JS comparison remnants like " 0 &&" or "=> ("
        if (/[;={}]|=>|&&|\|\|/.test(inner)) continue;
        record('jsx-text', inner);
      }
    }
  }
}

function walk(dir) {
  if (scannedSourceFiles >= maxFiles) return;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (scannedSourceFiles >= maxFiles) return;
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name) || entry.name === '__tests__') continue;
      walk(path.join(dir, entry.name));
      continue;
    }
    if (!entry.isFile()) continue;
    if (/\.(test|spec|d)\.[a-z]+$/i.test(entry.name)) continue;

    const ext = path.extname(entry.name).toLowerCase();
    if (!allowedExts.has(ext)) continue;

    scannedSourceFiles++;
    const fullPath = path.join(dir, entry.name);
    const relPath = path.relative(targetDir, fullPath).replace(/\\/g, '/');
    extractFromFile(fullPath, relPath, ext);
  }
}

walk(targetDir);

const byFile = {};
for (const c of candidates) {
  byFile[c.file] = (byFile[c.file] || 0) + 1;
}

const report = {
  targetDir,
  scannedSourceFiles,
  totalCandidates: candidates.length,
  byFile,
  candidates,
};

if (values.out) {
  const outPath = path.resolve(values.out);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
}

if (values.json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`=== Hardcoded UI/CLI String Scan: ${targetDir} ===`);
  console.log(`Scanned source files : ${scannedSourceFiles}`);
  console.log(`Candidate strings    : ${candidates.length}`);
  if (values.out) console.log(`Saved report         : ${path.resolve(values.out)}`);
  if (candidates.length > 0) {
    console.log('\nSample candidates (up to 40):');
    candidates.slice(0, 40).forEach((c) => {
      console.log(`  - ${c.file}:${c.line} [${c.category}] ${JSON.stringify(c.text)}`);
    });
  }
}
