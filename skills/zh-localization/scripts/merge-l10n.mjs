#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { applyPangu } from './lib/pangu.mjs';
import {
  detectFormat,
  flattenObjectEntries,
  isChromeMessagesObject,
  parseJsonc,
  parseProperties,
  readUtf8Text,
} from './lib/parsers.mjs';

const HELP = `Usage: node merge-l10n.mjs --src <sourceFile> --tgt <targetFile> --patch <patchFile> [options]

Merge translated patch/chunk files into target locale file while strictly
preserving the source file's key order and structure (JSON / Chrome messages.json / .properties).

Options:
  --src <file>       Source locale file (authoritative key order)
  --tgt <file>       Existing target locale file (optional if creating new)
  --patch <file>     Translated patch file (repeatable: flat JSON, nested JSON, or diff-sync chunk)
  --format <fmt>     auto|json|properties
  --prune            Remove target keys absent from --src
  --pangu            Apply Pangu spacing to merged string values
  --out <file>       Write output to <file> instead of overwriting --tgt
  --json             Print machine-readable summary`;

const { values } = parseArgs({
  args: process.argv.slice(2),
  options: {
    src: { type: 'string' },
    tgt: { type: 'string' },
    patch: { type: 'string', multiple: true },
    format: { type: 'string', default: 'auto' },
    prune: { type: 'boolean', default: false },
    pangu: { type: 'boolean', default: false },
    out: { type: 'string' },
    json: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (values.help) {
  console.log(HELP);
  process.exit(0);
}

if (!values.src || !values.tgt) {
  console.error('Error: --src and --tgt are required.\n' + HELP);
  process.exit(1);
}

const srcPath = path.resolve(values.src);
const tgtPath = path.resolve(values.tgt);
const outPath = values.out ? path.resolve(values.out) : tgtPath;
const format = detectFormat(srcPath, values.format);

if (format !== 'json' && format !== 'jsonc' && format !== 'properties') {
  console.error(`Error: merge-l10n.mjs supports json/jsonc/properties, got "${format}".`);
  process.exit(1);
}

const patchMap = new Map();
for (const patchFile of values.patch || []) {
  const pPath = path.resolve(patchFile);
  const raw = JSON.parse(readUtf8Text(pPath));
  if (raw && Array.isArray(raw.items)) {
    for (const item of raw.items) {
      if (item && typeof item.key === 'string' && typeof item.tgt === 'string' && item.tgt !== '') {
        patchMap.set(item.key, item.tgt);
      }
    }
  } else if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const flat = flattenObjectEntries(raw, { detectChromeMessages: true }).entries;
    for (const [k, v] of flat.entries()) {
      if (v !== undefined && v !== null) {
        patchMap.set(k, v);
      }
    }
  }
}

let updatedCount = 0;
let keptCount = 0;
let prunedCount = 0;

if (format === 'json' || format === 'jsonc') {
  const srcRawText = readUtf8Text(srcPath);
  const srcObj = format === 'jsonc' ? parseJsonc(srcRawText) : JSON.parse(srcRawText);
  const indentMatch = srcRawText.match(/\n([ \t]+)"/);
  const indent = indentMatch ? indentMatch[1] : 2;
  const trailingNl = srcRawText.endsWith('\n') ? '\n' : '';

  let existingObj = {};
  let existingFlat = new Map();
  if (fs.existsSync(tgtPath)) {
    const tgtText = readUtf8Text(tgtPath);
    existingObj = format === 'jsonc' ? parseJsonc(tgtText) : JSON.parse(tgtText);
    existingFlat = flattenObjectEntries(existingObj, { detectChromeMessages: true }).entries;
  }

  const normalizeVal = (val) => (values.pangu && typeof val === 'string' ? applyPangu(val) : val);

  let mergedObj;
  if (isChromeMessagesObject(srcObj)) {
    mergedObj = {};
    for (const [key, entry] of Object.entries(srcObj)) {
      let nextMessage = entry.message;
      if (patchMap.has(key)) {
        nextMessage = normalizeVal(patchMap.get(key));
        updatedCount++;
      } else if (existingFlat.has(key)) {
        nextMessage = normalizeVal(existingFlat.get(key));
        keptCount++;
      }
      mergedObj[key] = { ...entry, message: nextMessage };
    }
    if (!values.prune && existingObj && typeof existingObj === 'object') {
      for (const [k, v] of Object.entries(existingObj)) {
        if (!Object.prototype.hasOwnProperty.call(mergedObj, k)) {
          mergedObj[k] = v;
        }
      }
    } else if (existingObj && typeof existingObj === 'object') {
      for (const k of Object.keys(existingObj)) {
        if (!Object.prototype.hasOwnProperty.call(srcObj, k)) prunedCount++;
      }
    }
  } else {
    const rebuild = (srcNode, prefix) => {
      if (Array.isArray(srcNode)) {
        return srcNode.map((item, idx) => rebuild(item, `${prefix}[${idx}]`));
      }
      if (srcNode !== null && typeof srcNode === 'object') {
        const out = {};
        for (const [k, v] of Object.entries(srcNode)) {
          const nextKey = prefix ? `${prefix}.${k}` : k;
          if (k.startsWith('@')) {
            out[k] = v;
          } else {
            out[k] = rebuild(v, nextKey);
          }
        }
        return out;
      }
      if (patchMap.has(prefix)) {
        updatedCount++;
        return normalizeVal(patchMap.get(prefix));
      }
      if (existingFlat.has(prefix)) {
        keptCount++;
        return normalizeVal(existingFlat.get(prefix));
      }
      return srcNode;
    };

    mergedObj = rebuild(srcObj, '');

    if (!values.prune && existingObj && typeof existingObj === 'object' && !Array.isArray(existingObj)) {
      const srcFlat = flattenObjectEntries(srcObj).entries;
      const appendExtra = (targetNode, srcNode, prefix) => {
        if (!targetNode || typeof targetNode !== 'object' || Array.isArray(targetNode)) return;
        for (const [k, v] of Object.entries(targetNode)) {
          const fullKey = prefix ? `${prefix}.${k}` : k;
          if (!srcNode || typeof srcNode !== 'object' || !Object.prototype.hasOwnProperty.call(srcNode, k)) {
            if (typeof v === 'object' && v !== null && !Array.isArray(v)) {
              const branch = {};
              let cur = mergedObj;
              const parts = prefix ? prefix.split('.') : [];
              for (const p of parts) {
                if (!cur[p] || typeof cur[p] !== 'object') cur[p] = {};
                cur = cur[p];
              }
              cur[k] = v;
            } else if (!srcFlat.has(fullKey)) {
              let cur = mergedObj;
              const parts = prefix ? prefix.split('.') : [];
              for (const p of parts) {
                if (!cur[p] || typeof cur[p] !== 'object') cur[p] = {};
                cur = cur[p];
              }
              cur[k] = v;
            }
          } else if (v && typeof v === 'object' && !Array.isArray(v)) {
            appendExtra(v, srcNode[k], fullKey);
          }
        }
      };
      appendExtra(existingObj, srcObj, '');
    } else if (values.prune) {
      const srcFlat = flattenObjectEntries(srcObj).entries;
      for (const k of existingFlat.keys()) {
        if (!srcFlat.has(k)) prunedCount++;
      }
    }
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(mergedObj, null, indent) + trailingNl, 'utf8');
} else {
  // .properties order-preserving merge
  const srcRawText = readUtf8Text(srcPath);
  const eol = srcRawText.includes('\r\n') ? '\r\n' : '\n';
  const srcEntries = parseProperties(srcRawText).entries;
  const tgtEntries = fs.existsSync(tgtPath) ? parseProperties(readUtf8Text(tgtPath)).entries : new Map();

  const escapePropVal = (val) =>
    String(val)
      .replace(/\\/g, '\\\\')
      .replace(/\n/g, '\\n')
      .replace(/\r/g, '\\r')
      .replace(/\t/g, '\\t');

  const lines = [];
  for (const [k, srcVal] of srcEntries.entries()) {
    let val = srcVal;
    if (patchMap.has(k)) {
      val = patchMap.get(k);
      updatedCount++;
    } else if (tgtEntries.has(k)) {
      val = tgtEntries.get(k);
      keptCount++;
    }
    if (values.pangu && typeof val === 'string') val = applyPangu(val);
    lines.push(`${k}=${escapePropVal(val)}`);
  }

  if (!values.prune) {
    for (const [k, v] of tgtEntries.entries()) {
      if (!srcEntries.has(k)) {
        lines.push(`${k}=${escapePropVal(values.pangu ? applyPangu(v) : v)}`);
      }
    }
  } else {
    for (const k of tgtEntries.keys()) {
      if (!srcEntries.has(k)) prunedCount++;
    }
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, lines.join(eol) + eol, 'utf8');
}

const summary = {
  src: srcPath,
  tgt: outPath,
  format,
  updatedCount,
  keptCount,
  prunedCount,
};

if (values.json) {
  console.log(JSON.stringify(summary, null, 2));
} else {
  console.log(`=== Merge Localization (${format}) ===`);
  console.log(`Output : ${outPath}`);
  console.log(`Summary: ${updatedCount} patched, ${keptCount} preserved, ${prunedCount} pruned`);
}
