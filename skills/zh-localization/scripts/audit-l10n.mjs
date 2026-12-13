#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { applyPangu, findPanguIssues, maskProtectedSegments } from './lib/pangu.mjs';
import { detectFormat, parseLocalizationFile, readUtf8Text } from './lib/parsers.mjs';

const HELP = `Usage: node audit-l10n.mjs --src <sourceFile> --tgt <targetFile> [options]

Options:
  --src <file>         Source locale file (e.g. en.json)
  --tgt <file>         Target locale file (e.g. zh-CN.json)
  --format <fmt>       auto|json|jsonc|properties|po|yaml|xml|strings|xcstrings
  --src-lang <code >   Source language for .xcstrings (default: source)
  --tgt-lang <code>    Target language for .xcstrings (default: zh-Hans)
  --glossary <file>    Optional glossary.json path
  --no-pangu           Disable CJK-Latin/digit spacing warnings
  --fix                Auto-fix Pangu spacing in JSON / properties target file
  --strict             Exit with code 1 when warnings are present
  --json               Output machine-readable JSON`;

const { values } = parseArgs({
  args: process.argv.slice(2),
  options: {
    src: { type: 'string' },
    tgt: { type: 'string' },
    format: { type: 'string', default: 'auto' },
    'src-lang': { type: 'string', default: 'source' },
    'tgt-lang': { type: 'string', default: 'zh-Hans' },
    glossary: { type: 'string' },
    'no-pangu': { type: 'boolean', default: false },
    fix: { type: 'boolean', default: false },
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

let glossary = null;
if (values.glossary) {
  try {
    glossary = JSON.parse(readUtf8Text(path.resolve(values.glossary)));
  } catch (err) {
    console.error(`Failed to parse glossary JSON: ${err.message}`);
    process.exit(1);
  }
}

function escapePropertiesValue(val) {
  return String(val)
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t');
}

function applyPanguToJsonInPlace(filePath) {
  const raw = readUtf8Text(filePath);
  const indentMatch = raw.match(/\n([ \t]+)"/);
  const indent = indentMatch ? indentMatch[1] : 2;
  const parsed = JSON.parse(raw);
  let fixedCount = 0;

  const isChrome =
    parsed &&
    typeof parsed === 'object' &&
    !Array.isArray(parsed) &&
    Object.keys(parsed).length > 0 &&
    Object.values(parsed).every((v) => v && typeof v === 'object' && !Array.isArray(v) && 'message' in v);

  const transform = (node) => {
    if (typeof node === 'string') {
      const updated = applyPangu(node);
      if (updated !== node) fixedCount++;
      return updated;
    }
    if (Array.isArray(node)) return node.map(transform);
    if (node && typeof node === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(node)) {
        if (k.startsWith('@')) {
          out[k] = v;
        } else {
          out[k] = transform(v);
        }
      }
      return out;
    }
    return node;
  };

  let result;
  if (isChrome) {
    result = {};
    for (const [k, v] of Object.entries(parsed)) {
      const nextMsg = typeof v.message === 'string' ? applyPangu(v.message) : v.message;
      if (nextMsg !== v.message) fixedCount++;
      result[k] = { ...v, message: nextMsg };
    }
  } else {
    result = transform(parsed);
  }

  if (fixedCount > 0) {
    const trailingNl = raw.endsWith('\n') ? '\n' : '';
    fs.writeFileSync(filePath, JSON.stringify(result, null, indent) + trailingNl, 'utf8');
  }
  return fixedCount;
}

function applyPanguToPropertiesInPlace(filePath) {
  const raw = readUtf8Text(filePath);
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const lines = raw.split(/\r?\n/);
  let fixedCount = 0;

  const nextLines = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('!') || line.endsWith('\\')) {
      return line;
    }
    const eqIdx = line.indexOf('=');
    const colIdx = line.indexOf(':');
    const sepIdx = eqIdx !== -1 && (colIdx === -1 || eqIdx < colIdx) ? eqIdx : colIdx;
    if (sepIdx === -1) return line;
    const prefix = line.slice(0, sepIdx + 1);
    const valPart = line.slice(sepIdx + 1);
    const leadingWs = valPart.match(/^\s*/)[0];
    const body = valPart.slice(leadingWs.length);
    const unescaped = body.replace(/\\n/g, '\n').replace(/\\t/g, '\t');
    const fixed = applyPangu(unescaped);
    if (fixed !== unescaped) {
      fixedCount++;
      return `${prefix}${leadingWs}${escapePropertiesValue(fixed)}`;
    }
    return line;
  });

  if (fixedCount > 0) {
    fs.writeFileSync(filePath, nextLines.join(eol), 'utf8');
  }
  return fixedCount;
}

let fixedCount = 0;
if (values.fix) {
  try {
    const tgtFmt = detectFormat(tgtPath, values.format);
    if (tgtFmt === 'json') {
      fixedCount = applyPanguToJsonInPlace(tgtPath);
    } else if (tgtFmt === 'properties') {
      fixedCount = applyPanguToPropertiesInPlace(tgtPath);
    }
  } catch (err) {
    console.error(`Auto-fix Error: ${err.message}`);
    process.exit(1);
  }
}

let srcParsed;
let tgtParsed;
try {
  srcParsed = parseLocalizationFile(srcPath, values.format, { lang: values['src-lang'] });
  tgtParsed = parseLocalizationFile(tgtPath, values.format, { lang: values['tgt-lang'] });
} catch (err) {
  const errPayload = { status: 'error', parseError: err.message };
  if (values.json) console.log(JSON.stringify(errPayload, null, 2));
  else console.error(`Parse Error: ${err.message}`);
  process.exit(1);
}

const errors = {
  missingKeys: [],
  typeMismatch: [],
  placeholderMismatch: [],
  brokenMarkdownUrls: [],
};

const warnings = {
  parserWarnings: [...srcParsed.warnings, ...tgtParsed.warnings],
  extraKeys: [],
  possiblyUntranslated: [],
  panguSpacing: [],
  mixedPunctuation: [],
  newlineMismatch: [],
  uiLengthOverflow: [],
  glossaryViolations: [],
};

function parseIcuInfo(text) {
  const icuMatch = text.match(/\{\s*([A-Za-z0-9_]+)\s*,\s*(plural|select|selectordinal)\s*,/);
  if (!icuMatch) return null;

  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}') {
      depth--;
      if (depth < 0) return { valid: false, reason: 'unmatched closing brace }' };
    }
  }
  if (depth !== 0) return { valid: false, reason: 'unclosed brace {' };

  const outerVars = [];
  const icuRe = /\{\s*([A-Za-z0-9_]+)\s*,\s*(?:plural|select|selectordinal)\s*,/g;
  let m;
  while ((m = icuRe.exec(text)) !== null) outerVars.push(m[1]);

  const innerVars = [];
  const simpleRe = /\{([A-Za-z0-9_.-]+)\}/g;
  while ((m = simpleRe.exec(text)) !== null) innerVars.push(m[1]);

  return { valid: true, outerVars: outerVars.sort(), innerVars: Array.from(new Set(innerVars)).sort() };
}

function multisetCompare(aList, bList) {
  const count = (arr) => {
    const map = new Map();
    for (const item of arr) map.set(item, (map.get(item) || 0) + 1);
    return map;
  };
  const aMap = count(aList);
  const bMap = count(bList);
  const missing = [];
  const extra = [];
  for (const [k, v] of aMap.entries()) {
    const diff = v - (bMap.get(k) || 0);
    if (diff > 0) missing.push(`${k} (x${diff})`);
  }
  for (const [k, v] of bMap.entries()) {
    const diff = v - (aMap.get(k) || 0);
    if (diff > 0) extra.push(`${k} (x${diff})`);
  }
  return { ok: missing.length === 0 && extra.length === 0, missing, extra };
}

function extractTokens(text) {
  const braceVars = [];
  const printfVars = [];
  const htmlTags = [];

  let masked = text;
  const bracePatterns = [
    /\{\{\s*([^{}]+?)\s*\}\}/g,
    /\$\{\s*([A-Za-z0-9_.-]+)\s*\}/g,
    /\$[A-Z0-9_]+\$/g,
    /\{([A-Za-z0-9_.-]+)\}/g,
  ];
  for (const re of bracePatterns) {
    masked = masked.replace(re, (full, inner) => {
      braceVars.push(inner ? `{${inner.trim()}}` : full);
      return ' ';
    });
  }

  const withoutEscapedPercent = masked.replace(/%%/g, ' ');
  const printfRe = /%(?:[1-9]\$)?[+-]?(?:\d+|\*)?(?:\.(?:\d+|\*))?[sdifuxXoebcpgG]/g;
  let pm;
  while ((pm = printfRe.exec(withoutEscapedPercent)) !== null) {
    printfVars.push(pm[0]);
  }

  const tagRe = /<(\/?)([a-zA-Z0-9_-]+)(?:\s[^>]*)?(\/?)>/g;
  let tm;
  while ((tm = tagRe.exec(text)) !== null) {
    const closing = tm[1] === '/';
    const selfClosing = tm[3] === '/';
    const name = tm[2];
    htmlTags.push(closing ? `</${name}>` : selfClosing ? `<${name}/>` : `<${name}>`);
  }

  return { braceVars, printfVars, htmlTags };
}

function checkPlaceholders(key, srcText, tgtText) {
  const srcIcu = parseIcuInfo(srcText);
  const tgtIcu = parseIcuInfo(tgtText);

  if (srcIcu) {
    if (!srcIcu.valid) {
      errors.placeholderMismatch.push({ key, reason: `Source ICU syntax invalid: ${srcIcu.reason}` });
      return;
    }
    if (!tgtIcu || !tgtIcu.valid) {
      errors.placeholderMismatch.push({
        key,
        reason: tgtIcu ? `Target ICU syntax invalid: ${tgtIcu.reason}` : 'Target missing valid ICU plural/select structure',
      });
      return;
    }
    const outerCmp = multisetCompare(srcIcu.outerVars, tgtIcu.outerVars);
    if (!outerCmp.ok) {
      errors.placeholderMismatch.push({
        key,
        reason: `ICU outer variable mismatch (missing: ${outerCmp.missing.join(', ') || 'none'}, extra: ${outerCmp.extra.join(', ') || 'none'})`,
      });
      return;
    }
    for (const v of srcIcu.innerVars) {
      if (!tgtIcu.innerVars.includes(v)) {
        errors.placeholderMismatch.push({ key, reason: `Missing inner ICU placeholder {${v}}` });
        return;
      }
    }
    return;
  }

  const srcTokens = extractTokens(srcText);
  const tgtTokens = extractTokens(tgtText);

  const braceCmp = multisetCompare(srcTokens.braceVars, tgtTokens.braceVars);
  if (!braceCmp.ok) {
    errors.placeholderMismatch.push({
      key,
      reason: `Brace placeholder mismatch (missing: ${braceCmp.missing.join(', ') || 'none'}, extra: ${braceCmp.extra.join(', ') || 'none'})`,
    });
  }

  const printfCmp = multisetCompare(srcTokens.printfVars, tgtTokens.printfVars);
  if (!printfCmp.ok) {
    errors.placeholderMismatch.push({
      key,
      reason: `Printf placeholder mismatch (missing: ${printfCmp.missing.join(', ') || 'none'}, extra: ${printfCmp.extra.join(', ') || 'none'})`,
    });
  }

  const tagCmp = multisetCompare(srcTokens.htmlTags, tgtTokens.htmlTags);
  if (!tagCmp.ok) {
    errors.placeholderMismatch.push({
      key,
      reason: `HTML/JSX tag mismatch (missing: ${tagCmp.missing.join(', ') || 'none'}, extra: ${tagCmp.extra.join(', ') || 'none'})`,
    });
  }
}

function extractMarkdownUrls(text) {
  const urls = [];
  const re = /\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    urls.push(m[1]);
  }
  return urls;
}

const KEEP_ENGLISH_ALLOWLIST = new Set([
  'github', 'gitlab', 'json', 'jsonc', 'yaml', 'toml', 'html', 'css', 'http', 'https',
  'oauth', 'markdown', 'docker', 'nodejs', 'typescript', 'javascript', 'python',
  'token', 'webhook', 'regex', 'default', 'auto', 'email', 'localhost', 'readme',
]);

function looksUntranslated(srcText, tgtText) {
  if (srcText !== tgtText) return false;
  if (/[\u4e00-\u9fff]/.test(tgtText)) return false;

  const { masked } = maskProtectedSegments(srcText);
  const stripped = masked.replace(/\uE000\d+\uE001/g, ' ').trim();
  if (!stripped) return false;
  const words = stripped.match(/[A-Za-z]{4,}/g) || [];
  if (words.length === 0) return false;
  if (words.length === 1 && KEEP_ENGLISH_ALLOWLIST.has(words[0].toLowerCase())) {
    return false;
  }
  return true;
}

function findMixedPunctuation(tgtText) {
  const cjkMatches = tgtText.match(/[\u4e00-\u9fff]/g);
  if (!cjkMatches || cjkMatches.length < 4) return null;
  const { masked } = maskProtectedSegments(tgtText);
  const cleaned = masked
    .replace(/\uE000\d+\uE001/g, ' ')
    .replace(/\b\d+(?:[.,:]\d+)+\b/g, ' ')
    .replace(/\bv?\d+\.\d+(?:\.\d+)?\b/gi, ' ');

  const hit = cleaned.match(/[\u4e00-\u9fff][,.?!:;]/);
  return hit ? hit[0] : null;
}

function getVisualWidth(text) {
  let width = 0;
  for (const ch of text) {
    width += /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(ch) ? 2 : 1;
  }
  return width;
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Build plural/inflection-aware English term regex for glossary checks.
 * E.g. "Repository" matches Repository/Repositories; "Branch" matches Branch/Branches.
 */
function buildTermRegex(term) {
  const trimmed = term.trim();
  if (!/^[A-Za-z]+$/.test(trimmed)) {
    return new RegExp(`\\b${escapeRegExp(trimmed)}\\b`, 'i');
  }
  const lower = trimmed.toLowerCase();
  if (lower.endsWith('y') && lower.length > 2 && !/[aeiou]y$/.test(lower)) {
    const stem = escapeRegExp(trimmed.slice(0, -1));
    return new RegExp(`\\b${stem}(?:y|ies)\\b`, 'i');
  }
  if (/(?:s|sh|ch|x|z)$/i.test(lower)) {
    return new RegExp(`\\b${escapeRegExp(trimmed)}(?:es)?\\b`, 'i');
  }
  return new RegExp(`\\b${escapeRegExp(trimmed)}s?\\b`, 'i');
}

function checkGlossary(key, srcText, tgtText) {
  if (!glossary) return;
  for (const [term, expectedRaw] of Object.entries(glossary)) {
    const allowedList = Array.isArray(expectedRaw) ? expectedRaw : [expectedRaw];
    const termRe = buildTermRegex(term);
    if (termRe.test(srcText)) {
      const matched = allowedList.some((zh) => tgtText.includes(zh));
      if (!matched) {
        warnings.glossaryViolations.push({ key, term, expected: allowedList, actual: tgtText });
      }
    }
  }
}

// Run comparisons
for (const [key, srcVal] of srcParsed.entries.entries()) {
  if (!tgtParsed.entries.has(key)) {
    errors.missingKeys.push(key);
    continue;
  }
  const tgtVal = tgtParsed.entries.get(key);
  if (typeof srcVal !== typeof tgtVal) {
    errors.typeMismatch.push({ key, srcType: typeof srcVal, tgtType: typeof tgtVal });
    continue;
  }
  if (typeof srcVal !== 'string') continue;

  if (srcVal.trim().length > 0 && tgtVal.trim().length === 0) {
    errors.missingKeys.push(`${key} (empty value)`);
    continue;
  }

  checkPlaceholders(key, srcVal, tgtVal);

  const srcUrls = extractMarkdownUrls(srcVal);
  if (srcUrls.length > 0) {
    const tgtUrls = extractMarkdownUrls(tgtVal);
    const urlCmp = multisetCompare(srcUrls, tgtUrls);
    if (!urlCmp.ok) {
      errors.brokenMarkdownUrls.push({
        key,
        reason: `Markdown URL mismatch (missing: ${urlCmp.missing.join(', ') || 'none'}, extra: ${urlCmp.extra.join(', ') || 'none'})`,
      });
    }
  }

  if (looksUntranslated(srcVal, tgtVal)) {
    warnings.possiblyUntranslated.push({ key, value: tgtVal });
  }
  if (!values['no-pangu']) {
    const issues = findPanguIssues(tgtVal);
    if (issues.length > 0) {
      warnings.panguSpacing.push({ key, snippet: issues[0], value: tgtVal });
    }
  }
  const punctHit = findMixedPunctuation(tgtVal);
  if (punctHit) {
    warnings.mixedPunctuation.push({ key, snippet: punctHit, value: tgtVal });
  }

  const srcNl = (srcVal.match(/\n/g) || []).length;
  const tgtNl = (tgtVal.match(/\n/g) || []).length;
  if ((srcNl > 0 && tgtNl === 0) || Math.abs(srcNl - tgtNl) >= 2) {
    warnings.newlineMismatch.push({ key, srcNewlines: srcNl, tgtNewlines: tgtNl });
  }

  if (srcVal.length <= 35 && !srcVal.includes('\n') && !/\{|\}/.test(srcVal)) {
    const tgtWidth = getVisualWidth(tgtVal);
    const limit = Math.max(24, Math.ceil(srcVal.length * 1.45));
    if (tgtWidth > limit) {
      warnings.uiLengthOverflow.push({ key, srcLen: srcVal.length, tgtVisualWidth: tgtWidth, limit, value: tgtVal });
    }
  }

  checkGlossary(key, srcVal, tgtVal);
}

for (const key of tgtParsed.entries.keys()) {
  if (!srcParsed.entries.has(key)) {
    warnings.extraKeys.push(key);
  }
}

const errorCount =
  errors.missingKeys.length +
  errors.typeMismatch.length +
  errors.placeholderMismatch.length +
  errors.brokenMarkdownUrls.length;

const warningCount =
  warnings.parserWarnings.length +
  warnings.extraKeys.length +
  warnings.possiblyUntranslated.length +
  warnings.panguSpacing.length +
  warnings.mixedPunctuation.length +
  warnings.newlineMismatch.length +
  warnings.uiLengthOverflow.length +
  warnings.glossaryViolations.length;

const exitCode = errorCount > 0 || (values.strict && warningCount > 0) ? 1 : 0;

const result = {
  src: srcPath,
  tgt: tgtPath,
  format: srcParsed.format,
  fixedPanguCount: fixedCount,
  totalSourceKeys: srcParsed.entries.size,
  totalTargetKeys: tgtParsed.entries.size,
  errorCount,
  warningCount,
  errors,
  warnings,
  passed: exitCode === 0,
};

if (values.json) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(`=== Localization Audit (${srcParsed.format}) ===`);
  console.log(`Source : ${srcPath} (${srcParsed.entries.size} keys)`);
  console.log(`Target : ${tgtPath} (${tgtParsed.entries.size} keys)`);
  if (values.fix) console.log(`AutoFix: Pangu spacing fixed in ${fixedCount} key(s)`);
  console.log(`Result : ${exitCode === 0 ? 'PASS' : 'FAIL'} — ${errorCount} error(s), ${warningCount} warning(s)`);

  if (errors.missingKeys.length) {
    console.log(`\n[ERROR] Missing/Empty Keys (${errors.missingKeys.length}):`);
    errors.missingKeys.forEach((k) => console.log(`  - ${k}`));
  }
  if (errors.typeMismatch.length) {
    console.log(`\n[ERROR] Type Mismatches (${errors.typeMismatch.length}):`);
    errors.typeMismatch.forEach((e) => console.log(`  - ${e.key}: src=${e.srcType}, tgt=${e.tgtType}`));
  }
  if (errors.placeholderMismatch.length) {
    console.log(`\n[ERROR] Placeholder / Tag / ICU Mismatches (${errors.placeholderMismatch.length}):`);
    errors.placeholderMismatch.forEach((e) => console.log(`  - ${e.key}: ${e.reason}`));
  }
  if (errors.brokenMarkdownUrls.length) {
    console.log(`\n[ERROR] Broken Markdown URLs (${errors.brokenMarkdownUrls.length}):`);
    errors.brokenMarkdownUrls.forEach((e) => console.log(`  - ${e.key}: ${e.reason}`));
  }
  if (warnings.extraKeys.length) {
    console.log(`\n[WARN] Extra Keys in Target (${warnings.extraKeys.length}):`);
    warnings.extraKeys.forEach((k) => console.log(`  - ${k}`));
  }
  if (warnings.possiblyUntranslated.length) {
    console.log(`\n[WARN] Possibly Untranslated (${warnings.possiblyUntranslated.length}):`);
    warnings.possiblyUntranslated.forEach((w) => console.log(`  - ${w.key}: "${w.value}"`));
  }
  if (warnings.panguSpacing.length) {
    console.log(`\n[WARN] Pangu Spacing Missing (${warnings.panguSpacing.length}):`);
    warnings.panguSpacing.forEach((w) => console.log(`  - ${w.key}: around "${w.snippet}" in "${w.value}"`));
  }
  if (warnings.mixedPunctuation.length) {
    console.log(`\n[WARN] Half-Width Punctuation Adjacent to CJK (${warnings.mixedPunctuation.length}):`);
    warnings.mixedPunctuation.forEach((w) => console.log(`  - ${w.key}: around "${w.snippet}" in "${w.value}"`));
  }
  if (warnings.newlineMismatch.length) {
    console.log(`\n[WARN] Newline Structure Mismatch (${warnings.newlineMismatch.length}):`);
    warnings.newlineMismatch.forEach((w) => console.log(`  - ${w.key}: src=${w.srcNewlines} \\n, tgt=${w.tgtNewlines} \\n`));
  }
  if (warnings.uiLengthOverflow.length) {
    console.log(`\n[WARN] Short UI Label Length Risk (${warnings.uiLengthOverflow.length}):`);
    warnings.uiLengthOverflow.forEach((w) =>
      console.log(`  - ${w.key}: width=${w.tgtVisualWidth} > limit=${w.limit} ("${w.value}")`)
    );
  }
  if (warnings.glossaryViolations.length) {
    console.log(`\n[WARN] Glossary Mismatches (${warnings.glossaryViolations.length}):`);
    warnings.glossaryViolations.forEach((w) =>
      console.log(`  - ${w.key}: term "${w.term}" expects [${w.expected.join(' / ')}], got "${w.actual}"`)
    );
  }
  if (warnings.parserWarnings.length) {
    console.log(`\n[WARN] Parser Notes (${warnings.parserWarnings.length}):`);
    warnings.parserWarnings.forEach((w) => console.log(`  - ${w}`));
  }
}

process.exit(exitCode);
