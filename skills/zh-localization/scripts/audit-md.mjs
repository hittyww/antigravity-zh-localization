#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { applyPangu, findPanguIssues } from './lib/pangu.mjs';
import { readUtf8Text } from './lib/parsers.mjs';

const HELP = `Usage: node audit-md.mjs --src <source.md> --tgt <target.md> [options]

Audit localized Markdown documentation against its English source:
  - Unclosed code fences, fenced code block count & language tags
  - Preserved link & image URLs (excluding README bilingual switcher links)
  - Pipe table column counts
  - Heading level structure & prose Pangu spacing

Options:
  --src <file>    Source Markdown file (e.g. README.md)
  --tgt <file>    Localized Markdown file (e.g. README_zh-CN.md)
  --fix           Auto-fix Pangu spacing ONLY on prose lines outside code/frontmatter
  --no-pangu      Disable Pangu spacing warnings
  --strict        Exit with code 1 when warnings are present
  --json          Output machine-readable JSON`;

const { values } = parseArgs({
  args: process.argv.slice(2),
  options: {
    src: { type: 'string' },
    tgt: { type: 'string' },
    fix: { type: 'boolean', default: false },
    'no-pangu': { type: 'boolean', default: false },
    strict: { type: 'boolean', default: false },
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

function parseMarkdownStructure(text) {
  const lines = text.split(/\r?\n/);
  const codeBlocks = [];
  const headings = [];
  const urls = [];
  const tables = [];
  const proseLines = [];

  let i = 0;
  // Skip YAML frontmatter if present at line 0
  if (lines[0]?.trim() === '---') {
    i = 1;
    while (i < lines.length && lines[i].trim() !== '---') i++;
    i++;
  }

  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  let inTable = false;
  let currentTableCols = [];

  const flushTable = () => {
    if (inTable && currentTableCols.length > 0) {
      tables.push(currentTableCols[0]);
      inTable = false;
      currentTableCols = [];
    }
  };

  for (; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      const info = fenceMatch[2].trim().split(/\s+/)[0] || '';
      if (!inFence) {
        flushTable();
        inFence = true;
        fenceChar = marker[0];
        fenceLen = marker.length;
        codeBlocks.push({ line: i + 1, lang: info.toLowerCase() });
        continue;
      } else if (marker[0] === fenceChar && marker.length >= fenceLen && fenceMatch[2].trim() === '') {
        inFence = false;
        fenceChar = '';
        fenceLen = 0;
        continue;
      }
    }

    if (inFence) continue;

    // Headings
    const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      flushTable();
      headings.push({ line: i + 1, level: headingMatch[1].length });
    }

    // Pipe tables (heuristic: line starts/contains pipes and next/prev row is separator or row)
    if (/^\|.*\|$/.test(trimmed)) {
      const cells = trimmed.slice(1, -1).split('|').length;
      if (!inTable) {
        inTable = true;
        currentTableCols = [cells];
      } else {
        currentTableCols.push(cells);
      }
    } else {
      flushTable();
    }

    // Strip inline code before scanning URLs
    const withoutInlineCode = line.replace(/`[^`]+`/g, '');
    const linkRe = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
    let lm;
    while ((lm = linkRe.exec(withoutInlineCode)) !== null) {
      const url = lm[1];
      // Ignore pure anchor links (#...) and bilingual switcher README links
      if (url.startsWith('#')) continue;
      if (/^(?:\.\/)?README(?:[_.-][A-Za-z-]+)?\.md$/i.test(url)) continue;
      urls.push(url);
    }

    // Prose line candidate for Pangu check
    if (trimmed && !trimmed.startsWith('<!--') && !trimmed.startsWith('<img') && !trimmed.startsWith('![')) {
      proseLines.push({ lineIndex: i, lineNumber: i + 1, text: line });
    }
  }
  flushTable();

  return {
    unclosedFence: inFence,
    codeBlocks,
    headings,
    urls,
    tables,
    proseLines,
    lines,
  };
}

let fixedLinesCount = 0;
if (values.fix) {
  const raw = readUtf8Text(tgtPath);
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const parsed = parseMarkdownStructure(raw);
  const proseLineSet = new Set(parsed.proseLines.map((p) => p.lineIndex));
  const updatedLines = parsed.lines.map((line, idx) => {
    if (!proseLineSet.has(idx)) return line;
    const next = applyPangu(line);
    if (next !== line) fixedLinesCount++;
    return next;
  });
  if (fixedLinesCount > 0) {
    fs.writeFileSync(tgtPath, updatedLines.join(eol), 'utf8');
  }
}

const srcMd = parseMarkdownStructure(readUtf8Text(srcPath));
const tgtMd = parseMarkdownStructure(readUtf8Text(tgtPath));

const errors = {
  unclosedFence: tgtMd.unclosedFence,
  codeBlockMismatch: [],
  brokenLinks: [],
  tableColumnMismatch: [],
};

const warnings = {
  headingMismatch: [],
  panguSpacing: [],
};

if (srcMd.codeBlocks.length !== tgtMd.codeBlocks.length) {
  errors.codeBlockMismatch.push(
    `Code block count mismatch: src=${srcMd.codeBlocks.length}, tgt=${tgtMd.codeBlocks.length}`
  );
} else {
  for (let i = 0; i < srcMd.codeBlocks.length; i++) {
    if (srcMd.codeBlocks[i].lang !== tgtMd.codeBlocks[i].lang) {
      errors.codeBlockMismatch.push(
        `Code block #${i + 1} language mismatch: src="${srcMd.codeBlocks[i].lang}", tgt="${tgtMd.codeBlocks[i].lang}" (line ${tgtMd.codeBlocks[i].line})`
      );
    }
  }
}

// Compare URLs multiset
const countMap = (arr) => {
  const m = new Map();
  for (const x of arr) m.set(x, (m.get(x) || 0) + 1);
  return m;
};
const srcUrlCounts = countMap(srcMd.urls);
const tgtUrlCounts = countMap(tgtMd.urls);
for (const [url, cnt] of srcUrlCounts.entries()) {
  const diff = cnt - (tgtUrlCounts.get(url) || 0);
  if (diff > 0) errors.brokenLinks.push(`Missing URL in target: ${url} (x${diff})`);
}
for (const [url, cnt] of tgtUrlCounts.entries()) {
  const diff = cnt - (srcUrlCounts.get(url) || 0);
  if (diff > 0) errors.brokenLinks.push(`Extra/altered URL in target: ${url} (x${diff})`);
}

if (srcMd.tables.length !== tgtMd.tables.length) {
  errors.tableColumnMismatch.push(`Table count mismatch: src=${srcMd.tables.length}, tgt=${tgtMd.tables.length}`);
} else {
  for (let i = 0; i < srcMd.tables.length; i++) {
    if (srcMd.tables[i] !== tgtMd.tables[i]) {
      errors.tableColumnMismatch.push(
        `Table #${i + 1} column count mismatch: src=${srcMd.tables[i]}, tgt=${tgtMd.tables[i]}`
      );
    }
  }
}

if (srcMd.headings.length !== tgtMd.headings.length) {
  warnings.headingMismatch.push(
    `Heading count mismatch: src=${srcMd.headings.length}, tgt=${tgtMd.headings.length}`
  );
} else {
  for (let i = 0; i < srcMd.headings.length; i++) {
    if (srcMd.headings[i].level !== tgtMd.headings[i].level) {
      warnings.headingMismatch.push(
        `Heading #${i + 1} level mismatch: src=H${srcMd.headings[i].level}, tgt=H${tgtMd.headings[i].level} (line ${tgtMd.headings[i].line})`
      );
    }
  }
}

if (!values['no-pangu']) {
  for (const item of tgtMd.proseLines) {
    // Strip Markdown link text brackets? No, Pangu checks prose inside [text] too!
    const issues = findPanguIssues(item.text);
    if (issues.length > 0) {
      warnings.panguSpacing.push({ line: item.lineNumber, snippet: issues[0], text: item.text.trim() });
    }
  }
}

const errorCount =
  (errors.unclosedFence ? 1 : 0) +
  errors.codeBlockMismatch.length +
  errors.brokenLinks.length +
  errors.tableColumnMismatch.length;

const warningCount = warnings.headingMismatch.length + warnings.panguSpacing.length;
const exitCode = errorCount > 0 || (values.strict && warningCount > 0) ? 1 : 0;

const result = {
  src: srcPath,
  tgt: tgtPath,
  fixedLinesCount,
  errorCount,
  warningCount,
  errors,
  warnings,
  passed: exitCode === 0,
};

if (values.json) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log('=== Markdown Localization Audit ===');
  console.log(`Source : ${srcPath}`);
  console.log(`Target : ${tgtPath}`);
  if (values.fix) console.log(`AutoFix: Pangu fixed on ${fixedLinesCount} prose line(s)`);
  console.log(`Result : ${exitCode === 0 ? 'PASS' : 'FAIL'} — ${errorCount} error(s), ${warningCount} warning(s)`);

  if (errors.unclosedFence) console.log('\n[ERROR] Target contains an unclosed fenced code block.');
  if (errors.codeBlockMismatch.length) {
    console.log('\n[ERROR] Code Block Mismatches:');
    errors.codeBlockMismatch.forEach((m) => console.log(`  - ${m}`));
  }
  if (errors.brokenLinks.length) {
    console.log('\n[ERROR] Link / Image URL Mismatches:');
    errors.brokenLinks.forEach((m) => console.log(`  - ${m}`));
  }
  if (errors.tableColumnMismatch.length) {
    console.log('\n[ERROR] Table Column Mismatches:');
    errors.tableColumnMismatch.forEach((m) => console.log(`  - ${m}`));
  }
  if (warnings.headingMismatch.length) {
    console.log('\n[WARN] Heading Structure Mismatches:');
    warnings.headingMismatch.forEach((m) => console.log(`  - ${m}`));
  }
  if (warnings.panguSpacing.length) {
    console.log(`\n[WARN] Pangu Spacing Missing (${warnings.panguSpacing.length}):`);
    warnings.panguSpacing.forEach((w) => console.log(`  - Line ${w.line}: around "${w.snippet}"`));
  }
}

process.exit(exitCode);
