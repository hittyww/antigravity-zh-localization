import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { applyPangu, findPanguIssues } from '../skills/zh-localization/scripts/lib/pangu.mjs';
import {
  isBackupOrTempFilename,
  parseAndroidXml,
  parseAppleStrings,
  parseJsonc,
  parseLocalizationFile,
  parsePo,
  parseProperties,
  parseSimpleYaml,
  parseXcstrings,
} from '../skills/zh-localization/scripts/lib/parsers.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const SCRIPTS_DIR = path.join(REPO_ROOT, 'skills', 'zh-localization', 'scripts');

const tmpRoots = [];
function makeTmpDir(prefix = 'zh-l10n-test-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpRoots.push(dir);
  return dir;
}

function runScript(scriptName, args) {
  const scriptPath = path.join(SCRIPTS_DIR, scriptName);
  return spawnSync(process.execPath, [scriptPath, ...args], {
    encoding: 'utf8',
    cwd: REPO_ROOT,
  });
}

after(() => {
  for (const dir of tmpRoots) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('pangu.mjs', () => {
  it('detects and fixes CJK-Latin/digit boundaries while protecting code, URLs, placeholders, and punctuation', () => {
    const input = '支持GitHub仓库，耗时100ms，查看 `npm run build` 与 https://github.com/a/b 并欢迎 {name}，完成100%。';
    const issues = findPanguIssues(input);
    assert.ok(issues.length >= 2);
    const fixed = applyPangu(input);
    assert.equal(
      fixed,
      '支持 GitHub 仓库，耗时 100ms，查看 `npm run build` 与 https://github.com/a/b 并欢迎 {name}，完成 100%。'
    );
    assert.equal(findPanguIssues(fixed).length, 0);
  });
});

describe('parsers.mjs', () => {
  it('parses JSONC with comments, trailing commas, and URLs inside strings intact', () => {
    const data = parseJsonc(`{
      // top comment
      "docsUrl": "https://example.com/a//b", /* inline comment */
      "label": "Save",
    }`);
    assert.equal(data.docsUrl, 'https://example.com/a//b');
    assert.equal(data.label, 'Save');
  });

  it('parses YAML nested mappings and | / > multiline block scalars', () => {
    const yaml = `
app:
  title: "Workspace"
  literal: |
    Line one
    Line two
  folded: >
    First sentence
    continues here
`;
    const { entries } = parseSimpleYaml(yaml);
    assert.equal(entries.get('app.title'), 'Workspace');
    assert.equal(entries.get('app.literal'), 'Line one\nLine two');
    assert.equal(entries.get('app.folded'), 'First sentence continues here');
  });

  it('parses Android strings.xml skipping translatable="false" and parsing plurals', () => {
    const xml = `
<resources>
  <string name="app_name" translatable="false">BrandName</string>
  <string name="greeting">Hello &amp; welcome\\n%1$s</string>
  <plurals name="items">
    <item quantity="one">%d item</item>
    <item quantity="other">%d items</item>
  </plurals>
</resources>`;
    const { entries } = parseAndroidXml(xml);
    assert.equal(entries.has('app_name'), false);
    assert.equal(entries.get('greeting'), 'Hello & welcome\n%1$s');
    assert.equal(entries.get('items[other]'), '%d items');
  });

  it('parses Apple .strings and .xcstrings catalogs', () => {
    const stringsRes = parseAppleStrings(`
      /* Header */
      "save_btn" = "保存";
      "url_info" = "https://apple.com"; // trailing comment
    `);
    assert.equal(stringsRes.entries.get('save_btn'), '保存');
    assert.equal(stringsRes.entries.get('url_info'), 'https://apple.com');

    const xcJson = JSON.stringify({
      sourceLanguage: 'en',
      strings: {
        'Save changes': {
          localizations: {
            'zh-Hans': { stringUnit: { state: 'translated', value: '保存更改' } },
          },
        },
        'Internal ID': { shouldTranslate: false },
      },
    });
    const srcEntries = parseXcstrings(xcJson, { lang: 'en' }).entries;
    const tgtEntries = parseXcstrings(xcJson, { lang: 'zh-Hans' }).entries;
    assert.equal(srcEntries.get('Save changes'), 'Save changes');
    assert.equal(tgtEntries.get('Save changes'), '保存更改');
    assert.equal(srcEntries.has('Internal ID'), false);
  });

  it('parses PO msgctxt, multiline entries, fuzzy warnings, and Properties continuations', () => {
    const po = `
msgid ""
msgstr ""
"Content-Type: text/plain; charset=UTF-8\\n"

#, fuzzy
msgctxt "menu"
msgid "Open "
"file"
msgstr "打开文件"
`;
    const poRes = parsePo(po);
    assert.equal(poRes.entries.get('menu::Open file'), '打开文件');
    assert.equal(poRes.warnings.length, 1);

    const propRes = parseProperties('k1=First \\\n  Second\nk2=\\u4e2d\\u6587');
    assert.equal(propRes.entries.get('k1'), 'First Second');
    assert.equal(propRes.entries.get('k2'), '中文');

    assert.equal(isBackupOrTempFilename('en.old.json'), true);
    assert.equal(isBackupOrTempFilename('en.json'), false);
  });
});

describe('scan-project.mjs', () => {
  it('skips backup files and detects multi-format locale pairs accurately', () => {
    const dir = makeTmpDir();
    fs.mkdirSync(path.join(dir, 'locales'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ dependencies: { i18next: '^23.0.0' } }));
    fs.writeFileSync(path.join(dir, 'locales', 'en.json'), JSON.stringify({ hello: 'Hello' }));
    fs.writeFileSync(path.join(dir, 'locales', 'en.old.json'), JSON.stringify({ hello: 'Old' }));
    fs.writeFileSync(path.join(dir, 'locales', 'zh-CN.json'), JSON.stringify({ hello: '你好' }));

    const res = runScript('scan-project.mjs', [dir, '--json']);
    assert.equal(res.status, 0);
    const report = JSON.parse(res.stdout);
    assert.equal(report.recommendedMode, 'i18n-files');
    assert.ok(report.i18nFrameworks.includes('i18next'));
    assert.equal(report.candidatePairs.length, 1);
    assert.equal(report.candidatePairs[0].source, 'locales/en.json');
    assert.equal(report.candidatePairs[0].targetExists, true);
  });
});

describe('audit-l10n.mjs', () => {
  it('catches errors, warnings, plural glossary terms, allows Chinese ICU other-only, and auto-fixes Pangu', () => {
    const dir = makeTmpDir();
    const srcPath = path.join(dir, 'en.json');
    const tgtPath = path.join(dir, 'zh-CN.json');
    const glossaryPath = path.join(dir, 'glossary.json');

    fs.writeFileSync(
      srcPath,
      JSON.stringify(
        {
          pluginsTitle: 'Installed Plugins',
          greeting: 'Hi {name}',
          docs: 'Read [guide](https://example.com/docs)',
          items: '{count, plural, one {# item} other {# items}}',
          shortBtn: 'Save',
          multiline: 'Line 1\nLine 2',
          missingKey: 'Missing',
        },
        null,
        2
      )
    );

    fs.writeFileSync(
      tgtPath,
      JSON.stringify(
        {
          pluginsTitle: '已安装的扩展', // Glossary expects 插件 for Plugin/Plugins
          greeting: '你好 {user}', // Placeholder mismatch
          docs: '阅读[指南](https://evil.com)', // Broken URL
          items: '{count, plural, other {共 # 个项目}}', // Valid Chinese ICU other-only
          shortBtn: '保存当前全部的超级长按钮文本内容测试', // UI overflow
          multiline: '单行文本，包含英文逗号,测试', // Newline mismatch + mixed punctuation + Pangu?
        },
        null,
        2
      )
    );

    fs.writeFileSync(glossaryPath, JSON.stringify({ Plugin: '插件' }));

    const res = runScript('audit-l10n.mjs', ['--src', srcPath, '--tgt', tgtPath, '--glossary', glossaryPath, '--json']);
    assert.equal(res.status, 1);
    const audit = JSON.parse(res.stdout);
    assert.deepEqual(audit.errors.missingKeys, ['missingKey']);
    assert.equal(audit.errors.placeholderMismatch.length, 1); // greeting only, NOT items
    assert.equal(audit.errors.brokenMarkdownUrls.length, 1);
    assert.equal(audit.warnings.glossaryViolations.length, 1);
    assert.equal(audit.warnings.uiLengthOverflow.length, 1);
    assert.equal(audit.warnings.newlineMismatch.length, 1);
    assert.equal(audit.warnings.mixedPunctuation.length, 1);

    // Test --fix repairs Pangu spacing on clean JSON
    const cleanSrc = path.join(dir, 'clean.en.json');
    const cleanTgt = path.join(dir, 'clean.zh-CN.json');
    fs.writeFileSync(cleanSrc, JSON.stringify({ msg: 'Support GitHub repo' }, null, 2));
    fs.writeFileSync(cleanTgt, JSON.stringify({ msg: '支持GitHub仓库' }, null, 2));

    const fixRes = runScript('audit-l10n.mjs', ['--src', cleanSrc, '--tgt', cleanTgt, '--fix', '--strict', '--json']);
    assert.equal(fixRes.status, 0);
    const fixAudit = JSON.parse(fixRes.stdout);
    assert.equal(fixAudit.fixedPanguCount, 1);
    assert.equal(JSON.parse(fs.readFileSync(cleanTgt, 'utf8')).msg, '支持 GitHub 仓库');
  });
});

describe('diff-sync.mjs & merge-l10n.mjs', () => {
  it('chunks upstream diffs and merges patches back in exact source key order', () => {
    const dir = makeTmpDir();
    const basePath = path.join(dir, 'en.base.json');
    const srcPath = path.join(dir, 'en.json');
    const tgtPath = path.join(dir, 'zh-CN.json');
    const chunkDir = path.join(dir, 'chunks');

    fs.writeFileSync(basePath, JSON.stringify({ a: 'One', b: 'Two', old: 'Legacy' }, null, 2));
    fs.writeFileSync(srcPath, JSON.stringify({ a: 'One', b: 'Two v2', c: 'Three', d: 'Four' }, null, 2));
    fs.writeFileSync(tgtPath, JSON.stringify({ old: '旧的', b: '二', a: '一' }, null, 2));

    const diffRes = runScript('diff-sync.mjs', [
      '--src',
      srcPath,
      '--tgt',
      tgtPath,
      '--base',
      basePath,
      '--chunk-size',
      '2',
      '--chunk-dir',
      chunkDir,
      '--json',
    ]);
    assert.equal(diffRes.status, 0);
    const diff = JSON.parse(diffRes.stdout);
    assert.equal(diff.summary.added, 2);
    assert.equal(diff.summary.changed, 1);
    assert.equal(diff.summary.removed, 1);
    assert.equal(diff.chunks.length, 2);

    // Fill translated values in chunk-001 and chunk-002
    const c1 = JSON.parse(fs.readFileSync(path.join(chunkDir, 'chunk-001.json'), 'utf8'));
    c1.items[0].tgt = '三';
    c1.items[1].tgt = '四';
    fs.writeFileSync(path.join(chunkDir, 'chunk-001.json'), JSON.stringify(c1, null, 2));

    const c2 = JSON.parse(fs.readFileSync(path.join(chunkDir, 'chunk-002.json'), 'utf8'));
    c2.items[0].tgt = '支持GitHub新版二';
    fs.writeFileSync(path.join(chunkDir, 'chunk-002.json'), JSON.stringify(c2, null, 2));

    const mergeRes = runScript('merge-l10n.mjs', [
      '--src',
      srcPath,
      '--tgt',
      tgtPath,
      '--patch',
      path.join(chunkDir, 'chunk-001.json'),
      '--patch',
      path.join(chunkDir, 'chunk-002.json'),
      '--prune',
      '--pangu',
      '--json',
    ]);
    assert.equal(mergeRes.status, 0);
    const merged = JSON.parse(fs.readFileSync(tgtPath, 'utf8'));
    assert.deepEqual(Object.keys(merged), ['a', 'b', 'c', 'd']);
    assert.equal(merged.b, '支持 GitHub 新版二');
    assert.equal(merged.old, undefined);
  });

  it('preserves Chrome messages.json description and placeholders during merge', () => {
    const dir = makeTmpDir();
    const srcPath = path.join(dir, 'en.messages.json');
    const tgtPath = path.join(dir, 'zh.messages.json');
    const patchPath = path.join(dir, 'patch.json');

    fs.writeFileSync(
      srcPath,
      JSON.stringify({
        welcome: {
          message: 'Welcome $USER$',
          description: 'Greeting',
          placeholders: { user: { content: '$1' } },
        },
      })
    );
    fs.writeFileSync(patchPath, JSON.stringify({ welcome: '欢迎 $USER$' }));

    const res = runScript('merge-l10n.mjs', ['--src', srcPath, '--tgt', tgtPath, '--patch', patchPath, '--json']);
    assert.equal(res.status, 0);
    const out = JSON.parse(fs.readFileSync(tgtPath, 'utf8'));
    assert.equal(out.welcome.message, '欢迎 $USER$');
    assert.equal(out.welcome.description, 'Greeting');
    assert.deepEqual(out.welcome.placeholders, { user: { content: '$1' } });
  });
});

describe('audit-md.mjs & extract-hardcoded.mjs', () => {
  it('audits Markdown fences, URLs, tables, and auto-fixes prose Pangu without touching code blocks', () => {
    const dir = makeTmpDir();
    const srcMd = path.join(dir, 'README.md');
    const tgtMd = path.join(dir, 'README_zh-CN.md');

    fs.writeFileSync(
      srcMd,
      [
        '# Demo',
        '',
        'Supports GitHub repos. See [Docs](https://example.com/docs).',
        '',
        '| A | B |',
        '| --- | --- |',
        '| 1 | 2 |',
        '',
        '```bash',
        'echo "hello"',
        '```',
        '',
      ].join('\n')
    );

    fs.writeFileSync(
      tgtMd,
      [
        '# 示例',
        '',
        '支持GitHub仓库。查看[文档](https://example.com/docs)。',
        '',
        '| 甲 | 乙 |',
        '| --- | --- |',
        '| 1 | 2 |',
        '',
        '```bash',
        'echo "hello支持GitHub不该被修改"',
        '```',
        '',
      ].join('\n')
    );

    const fixRes = runScript('audit-md.mjs', ['--src', srcMd, '--tgt', tgtMd, '--fix', '--strict', '--json']);
    assert.equal(fixRes.status, 0);
    const updated = fs.readFileSync(tgtMd, 'utf8');
    assert.ok(updated.includes('支持 GitHub 仓库'));
    assert.ok(updated.includes('echo "hello支持GitHub不该被修改"'));
  });

  it('extracts hardcoded UI/CLI strings while filtering imports and identifiers', () => {
    const dir = makeTmpDir();
    fs.writeFileSync(
      path.join(dir, 'Panel.tsx'),
      [
        'import React from "react";',
        'const apiPath = "/v1/users/profile";',
        'export function Panel() {',
        '  toast.success("Workspace saved successfully");',
        '  return <button title="Open settings">Save Changes</button>;',
        '}',
      ].join('\n')
    );

    const res = runScript('extract-hardcoded.mjs', [dir, '--json']);
    assert.equal(res.status, 0);
    const report = JSON.parse(res.stdout);
    const texts = report.candidates.map((c) => c.text);
    assert.ok(texts.includes('Workspace saved successfully'));
    assert.ok(texts.includes('Open settings'));
    assert.ok(texts.includes('Save Changes'));
    assert.equal(texts.includes('/v1/users/profile'), false);
  });
});
