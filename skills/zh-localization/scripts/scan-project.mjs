#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import {
  IGNORED_DIRS,
  isBackupOrTempFilename,
  parseLocalizationFile,
  readUtf8Text,
} from './lib/parsers.mjs';

const HELP = `Usage: node scan-project.mjs <targetDir> [--json] [--max-files 5000]

Scan a repository to inspect its ecosystems, i18n frameworks, locale bundles
(JSON/JSONC/PO/Properties/YAML/ARB/Android XML/Apple .strings & .xcstrings),
documentation files, and source stats, and recommend a localization mode.`;

const { values, positionals } = parseArgs({
  args: process.argv.slice(2),
  options: {
    json: { type: 'boolean', default: false },
    'max-files': { type: 'string', default: '5000' },
    help: { type: 'boolean', short: 'h', default: false },
  },
  allowPositionals: true,
});

if (values.help) {
  console.log(HELP);
  process.exit(0);
}

const targetDir = path.resolve(positionals[0] || '.');
const maxFiles = Math.max(100, parseInt(values['max-files'], 10) || 5000);

if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
  console.error(`Error: targetDir does not exist or is not a directory: ${targetDir}`);
  process.exit(1);
}

const KNOWN_I18N_DEPS = [
  'i18next',
  'react-i18next',
  'next-i18next',
  'vue-i18n',
  'next-intl',
  'react-intl',
  '@formatjs/intl',
  '@lingui/core',
  '@lingui/react',
  'svelte-i18n',
  'typesafe-i18n',
  'vscode-nls',
  '@vscode/l10n',
  'rosetta',
  'polyglot',
  'intl-messageformat',
  'gettext-parser',
];

const SOURCE_EXTS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte',
  '.py', '.go', '.rs', '.java', '.kt', '.swift',
]);

const ecosystems = new Set();
const i18nFrameworks = new Set();
const localeFiles = { json: [], po: [], properties: [], yaml: [], arb: [], xml: [], apple: [] };
const docsFiles = { rootReadmes: [], docsMarkdownCount: 0, sampleDocs: [] };
const sourceStats = { totalSourceFiles: 0, byExtension: {} };

let scannedFiles = 0;
let truncated = false;

function guessLocale(relPath) {
  const norm = relPath.replace(/\\/g, '/');
  if (/(?:^|\/|_|\.)(zh[-_]?cn|zh[-_]?hans|zh[-_]?r?cn|zh_cn)(?=\.|\/|$)/i.test(norm)) return 'zh-CN';
  if (/zh-Hans\.lproj\//i.test(norm)) return 'zh-CN';
  if (/(?:^|\/|_|\.)(zh[-_]?tw|zh[-_]?hk|zh[-_]?hant|zh-rTW)(?=\.|\/|$)/i.test(norm)) return 'zh-TW';
  if (/(?:^|\/|_|\.)(en[-_]?us|en[-_]?gb|en)(?=\.|\/|$)/i.test(norm)) return 'en';
  if (/en\.lproj\//i.test(norm)) return 'en';
  if (/package\.nls\.json$/i.test(norm)) return 'en';
  if (/bundle\.l10n\.json$/i.test(norm)) return 'en';
  if (/values\/strings\.xml$/i.test(norm)) return 'en';
  if (/\.xcstrings$/i.test(norm)) return 'xcstrings';
  return 'unknown';
}

function isLikelyLocaleJson(relPath) {
  const norm = relPath.replace(/\\/g, '/');
  if (/package\.nls(\.[a-z-]+)?\.json$/i.test(norm)) return true;
  if (/bundle\.l10n(\.[a-z-]+)?\.json$/i.test(norm)) return true;
  if (/\/_locales\/[^/]+\/messages\.json$/i.test(`/${norm}`)) return true;
  if (/\/(locales?|i18n|lang|langs|translations?|l10n|messages)\//i.test(`/${norm}`)) return true;
  if (/(?:^|\/)(en|en[-_]?us|zh|zh[-_]?cn|zh[-_]?tw|ja|ko|fr|de|es)\.jsonc?$/i.test(norm)) return true;
  return false;
}

function isLikelyLocaleYaml(relPath) {
  const norm = relPath.replace(/\\/g, '/');
  if (/\/(locales?|i18n|lang|langs|translations?|l10n)\//i.test(`/${norm}`)) return true;
  if (/(?:^|\/)(en|zh[-_]?cn|zh[-_]?tw|zh)\.(yml|yaml)$/i.test(norm)) return true;
  return false;
}

function safeKeyCount(fullPath, format, options = {}) {
  try {
    return parseLocalizationFile(fullPath, format, options).entries.size;
  } catch {
    return null;
  }
}

function inspectPackageJson(fullPath) {
  try {
    const pkg = JSON.parse(readUtf8Text(fullPath));
    const allDeps = {
      ...(pkg.dependencies || {}),
      ...(pkg.devDependencies || {}),
      ...(pkg.peerDependencies || {}),
    };
    for (const dep of KNOWN_I18N_DEPS) {
      if (Object.prototype.hasOwnProperty.call(allDeps, dep)) {
        i18nFrameworks.add(dep);
      }
    }
    if (pkg.engines?.vscode) ecosystems.add('vscode-extension');
    if (allDeps.obsidian) ecosystems.add('obsidian-plugin');
    if (allDeps.electron) ecosystems.add('electron');
  } catch {
    // Ignore malformed package.json during scan
  }
}

function walk(dir) {
  if (scannedFiles >= maxFiles) {
    truncated = true;
    return;
  }
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (scannedFiles >= maxFiles) {
      truncated = true;
      return;
    }
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      walk(path.join(dir, entry.name));
      continue;
    }
    if (!entry.isFile()) continue;
    scannedFiles++;

    const fullPath = path.join(dir, entry.name);
    const relPath = path.relative(targetDir, fullPath).replace(/\\/g, '/');
    const lowerName = entry.name.toLowerCase();
    const ext = path.extname(lowerName);

    // Manifest & ecosystem detection
    if (lowerName === 'package.json') {
      ecosystems.add('node');
      inspectPackageJson(fullPath);
    } else if (lowerName === 'pyproject.toml' || lowerName === 'setup.py' || lowerName === 'requirements.txt') {
      ecosystems.add('python');
    } else if (lowerName === 'cargo.toml') {
      ecosystems.add('rust');
    } else if (lowerName === 'go.mod') {
      ecosystems.add('go');
    } else if (lowerName === 'pubspec.yaml') {
      ecosystems.add('flutter');
    } else if (lowerName === 'androidmanifest.xml') {
      ecosystems.add('android');
    } else if (lowerName === 'info.plist') {
      ecosystems.add('apple');
    } else if (lowerName === 'manifest.json') {
      try {
        const mf = JSON.parse(readUtf8Text(fullPath));
        if (mf.manifest_version) ecosystems.add('browser-extension');
        else if (mf.minAppVersion) ecosystems.add('obsidian-plugin');
      } catch {
        // Ignore
      }
    }

    // Documentation detection
    if ((ext === '.md' || ext === '.mdx') && !isBackupOrTempFilename(entry.name)) {
      if (/^readme/i.test(relPath)) {
        docsFiles.rootReadmes.push(relPath);
      } else if (/^docs?\//i.test(relPath)) {
        docsFiles.docsMarkdownCount++;
        if (docsFiles.sampleDocs.length < 20) docsFiles.sampleDocs.push(relPath);
      }
    }

    // Locale files detection (skip backup/temp artifacts like en.old.json)
    if (!isBackupOrTempFilename(entry.name)) {
      if ((ext === '.json' || ext === '.jsonc') && isLikelyLocaleJson(relPath)) {
        const fmt = ext === '.jsonc' ? 'jsonc' : 'json';
        localeFiles.json.push({
          path: relPath,
          locale: guessLocale(relPath),
          keys: safeKeyCount(fullPath, fmt),
        });
      } else if (ext === '.po' || ext === '.pot') {
        i18nFrameworks.add('gettext');
        localeFiles.po.push({ path: relPath, locale: guessLocale(relPath), keys: safeKeyCount(fullPath, 'po') });
      } else if (ext === '.properties') {
        localeFiles.properties.push({
          path: relPath,
          locale: guessLocale(relPath),
          keys: safeKeyCount(fullPath, 'properties'),
        });
      } else if ((ext === '.yml' || ext === '.yaml') && isLikelyLocaleYaml(relPath)) {
        localeFiles.yaml.push({ path: relPath, locale: guessLocale(relPath), keys: safeKeyCount(fullPath, 'yaml') });
      } else if (ext === '.arb') {
        i18nFrameworks.add('flutter-arb');
        localeFiles.arb.push({ path: relPath, locale: guessLocale(relPath), keys: safeKeyCount(fullPath, 'json') });
      } else if (ext === '.xml' && /values[^/]*\/strings\.xml$/i.test(relPath)) {
        ecosystems.add('android');
        localeFiles.xml.push({ path: relPath, locale: guessLocale(relPath), keys: safeKeyCount(fullPath, 'xml') });
      } else if (ext === '.strings') {
        ecosystems.add('apple');
        localeFiles.apple.push({ path: relPath, locale: guessLocale(relPath), keys: safeKeyCount(fullPath, 'strings') });
      } else if (ext === '.xcstrings') {
        ecosystems.add('apple');
        localeFiles.apple.push({
          path: relPath,
          locale: 'xcstrings',
          keys: safeKeyCount(fullPath, 'xcstrings', { lang: 'source' }),
          zhKeys: safeKeyCount(fullPath, 'xcstrings', { lang: 'zh-Hans' }),
        });
      }
    }

    if (SOURCE_EXTS.has(ext)) {
      sourceStats.totalSourceFiles++;
      sourceStats.byExtension[ext] = (sourceStats.byExtension[ext] || 0) + 1;
    }
  }
}

walk(targetDir);

const allLocaleEntries = Object.values(localeFiles).flat();
const totalLocaleFiles = allLocaleEntries.length;
const enLocales = allLocaleEntries.filter((f) => f.locale === 'en');
const zhLocales = allLocaleEntries.filter((f) => f.locale === 'zh-CN');

// Build candidate source -> target pairs
const candidatePairs = [];
for (const enFile of enLocales) {
  const suggestedZh = enFile.path
    .replace(/\/_locales\/en\/messages\.json$/i, '/_locales/zh_CN/messages.json')
    .replace(/^_locales\/en\/messages\.json$/i, '_locales/zh_CN/messages.json')
    .replace(/package\.nls\.json$/i, 'package.nls.zh-cn.json')
    .replace(/bundle\.l10n\.json$/i, 'bundle.l10n.zh-cn.json')
    .replace(/values\/strings\.xml$/i, 'values-zh-rCN/strings.xml')
    .replace(/en\.lproj\//i, 'zh-Hans.lproj/')
    .replace(/(^|\/|_|\.)(en[-_]?us|en[-_]?gb|en)(\.[a-z0-9]+)$/i, (_, p1, p2, p3) => {
      const zhTag = p2.includes('_') ? 'zh_CN' : 'zh-CN';
      return `${p1}${zhTag}${p3}`;
    });

  const matchedExisting =
    zhLocales.find((z) => z.path === suggestedZh) ||
    zhLocales.find((z) => z.path.toLowerCase() === suggestedZh.toLowerCase()) ||
    zhLocales.find((z) => z.path === suggestedZh.replace(/zh-CN/i, 'zh_CN')) ||
    null;

  candidatePairs.push({
    source: enFile.path,
    target: matchedExisting ? matchedExisting.path : suggestedZh,
    targetExists: Boolean(matchedExisting),
    sourceKeys: enFile.keys,
    targetKeys: matchedExisting ? matchedExisting.keys : 0,
  });
}

// Also surface .xcstrings catalogs directly
for (const xc of localeFiles.apple.filter((f) => f.locale === 'xcstrings')) {
  candidatePairs.push({
    source: `${xc.path} (sourceLanguage)`,
    target: `${xc.path} (zh-Hans)`,
    targetExists: (xc.zhKeys || 0) > 0,
    sourceKeys: xc.keys,
    targetKeys: xc.zhKeys || 0,
  });
}

let recommendedMode = 'docs-only';
let rationale = '';
if (totalLocaleFiles > 0) {
  recommendedMode = zhLocales.length > 0 || enLocales.length > 0 || localeFiles.apple.some((f) => f.locale === 'xcstrings')
    ? 'i18n-files'
    : 'hybrid';
  rationale = `Detected ${totalLocaleFiles} locale file(s) (${enLocales.length} en, ${zhLocales.length} zh-CN) alongside ${sourceStats.totalSourceFiles} source file(s).`;
} else if (sourceStats.totalSourceFiles > 0) {
  recommendedMode = 'hardcoded-source';
  rationale = `Detected ${sourceStats.totalSourceFiles} source file(s) with no dedicated locale bundle files; UI/CLI strings likely live in source code.`;
} else if (docsFiles.rootReadmes.length > 0 || docsFiles.docsMarkdownCount > 0) {
  recommendedMode = 'docs-only';
  rationale = 'Detected documentation files without source code or i18n bundles.';
} else {
  recommendedMode = 'hybrid';
  rationale = 'Minimal standard structure detected; inspect directory manually before editing.';
}

const report = {
  targetDir,
  scannedFiles,
  truncated,
  ecosystems: Array.from(ecosystems),
  i18nFrameworks: Array.from(i18nFrameworks),
  localeFiles,
  candidatePairs,
  docsFiles,
  sourceStats,
  recommendedMode,
  rationale,
};

if (values.json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`=== Localization Scan: ${targetDir} ===`);
  console.log(`Scanned files : ${scannedFiles}${truncated ? ' (truncated at max-files)' : ''}`);
  console.log(`Ecosystems    : ${report.ecosystems.join(', ') || 'none'}`);
  console.log(`i18n libs     : ${report.i18nFrameworks.join(', ') || 'none'}`);
  console.log(`Source files  : ${sourceStats.totalSourceFiles}`);
  console.log(`Locale files  : ${totalLocaleFiles} (en: ${enLocales.length}, zh-CN: ${zhLocales.length})`);
  console.log(`Docs          : root READMEs=${docsFiles.rootReadmes.length}, docs/*.md=${docsFiles.docsMarkdownCount}`);
  console.log(`Recommended   : ${recommendedMode} — ${rationale}`);
  if (candidatePairs.length > 0) {
    console.log('\nCandidate source -> target pairs:');
    for (const pair of candidatePairs) {
      const status = pair.targetExists ? `exists (${pair.targetKeys ?? '?'} keys)` : 'missing';
      console.log(`  - ${pair.source} (${pair.sourceKeys ?? '?'} keys) -> ${pair.target} [${status}]`);
    }
  }
}
