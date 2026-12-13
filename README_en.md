[简体中文](./README.md) | English

# Antigravity Chinese Localization Workflow (`zh-localization`)

An engineering-grade Simplified Chinese (`zh-CN`) localization plugin and zero-dependency Node.js CLI toolchain for **Google Antigravity**. It equips Antigravity agents to systematically localize open-source repositories, web/desktop apps, browser/VS Code/Obsidian plugins, CLIs, and technical documentation.

> **Scope Note**: This plugin teaches Antigravity how to localize *your codebases, apps, and documentation* into Simplified Chinese; it is not a client UI patch for the Antigravity desktop app itself.

## Key Capabilities (v2.0.0)

| Module | Problem Solved | How It Works |
| :--- | :--- | :--- |
| **Project Scanner** (`scan-project.mjs`) | Unclear i18n architecture and false positives on backup files | Detects 17+ i18n libraries and 8 locale formats, ignores `.old`/`.bak` artifacts, and recommends a workflow |
| **Multi-Format Linter** (`audit-l10n.mjs`) | Missing keys, broken `{var}`/`%s`/HTML/ICU placeholders, missing CJK-Latin spacing | Supports JSON/JSONC/YAML/PO/Properties/ARB/Android XML/Apple `.strings` & `.xcstrings`, plus `--fix` for Pangu spacing |
| **Diff & Chunking** (`diff-sync.mjs`) | Hard to track upstream edits or fit massive locale files in context | Compares against `--base` to emit added/changed/removed entries and `--chunk-size` slices for parallel subagents |
| **Order-Preserving Merge** (`merge-l10n.mjs`) | Manual JSON edits cause syntax errors or noisy reordered Git diffs | Rebuilds targets strictly in `--src` key order while preserving Chrome `messages.json` metadata and optional Pangu spacing |
| **Markdown Auditor** (`audit-md.mjs`) | Translated docs break code fences, URLs, or Markdown table columns | Verifies fenced code blocks, link/image URLs, table column counts, and headings, with prose-only `--fix` |
| **Hardcoded Extractor** (`extract-hardcoded.mjs`) | Manual grepping misses UI text or breaks logic string literals | Scans JSX text, UI attributes, and toast/CLI calls while filtering imports, URLs, CSS tokens, and constants |

## Installation for Antigravity

Prerequisite: **Node.js >= 20** (all scripts use built-in modules only, no `npm install` required).

**Windows (PowerShell):**

```powershell
git clone https://github.com/hittyww/antigravity-zh-localization.git
cd antigravity-zh-localization
powershell -ExecutionPolicy Bypass -File install.ps1
```

**macOS / Linux:**

```bash
git clone https://github.com/hittyww/antigravity-zh-localization.git
cd antigravity-zh-localization
sh install.sh
```

The installer deploys the plugin bundle to `~/.gemini/config/plugins/zh-localization/` and activates automatically on your next Antigravity turn (manageable under **Customizations → Plugins**).

## Repository Layout

```text
antigravity-zh-localization/
├── plugin.json                        # Antigravity plugin manifest
├── package.json                       # npm scripts & test runner
├── install.ps1 / install.sh           # Cross-platform install & uninstall scripts
├── assets/logo.svg                    # Plugin icon
├── test/selftest.mjs                  # Automated regression suite (node --test)
└── skills/zh-localization/
    ├── SKILL.md                       # 6-phase closed-loop localization SOP
    ├── references/
    │   ├── style-and-glossary.md      # Pangu spacing, anti-translationese & glossary
    │   └── format-playbooks.md        # Ecosystem-specific playbooks & gotchas
    └── scripts/
        ├── lib/pangu.mjs              # Protected CJK-Latin spacing detector & fixer
        ├── lib/parsers.mjs            # Zero-dependency multi-format parser engine
        ├── scan-project.mjs           # Repo scanner & mode recommender
        ├── audit-l10n.mjs             # Deterministic i18n auditor & --fix
        ├── diff-sync.mjs              # Upstream diff & chunk generator
        ├── merge-l10n.mjs             # Key-order-preserving patch merger
        ├── audit-md.mjs               # Markdown structural integrity auditor
        └── extract-hardcoded.mjs      # Hardcoded UI/CLI string extractor
```

## CLI Cheatsheet

Antigravity invokes these tools automatically via `SKILL.md`, or you can run them directly:

```bash
# 1. Scan repository structure and candidate locale pairs
npm run scan -- /path/to/repo

# 2. Extract hardcoded UI/CLI strings from source code
npm run extract -- /path/to/repo --out .l10n-tmp/hardcoded.json

# 3. Diff against upstream baseline and split into 120-key chunks
npm run diff -- --src en.json --tgt zh-CN.json --base en.old.json --chunk-size 120 --chunk-dir .l10n-tmp/chunks

# 4. Merge translated chunks strictly in source key order with Pangu spacing
npm run merge -- --src en.json --tgt zh-CN.json --patch .l10n-tmp/chunks/chunk-001.json --pangu

# 5. Audit placeholders, ICU plurals, URLs, Pangu spacing, and glossary
npm run audit -- --src en.json --tgt zh-CN.json --glossary glossary.json --fix

# 6. Audit localized Markdown docs (prose-only Pangu auto-fix)
npm run audit:md -- --src README.md --tgt README_zh-CN.md --fix
```

## Running Tests

```bash
npm test
```

## License

Released under the [MIT License](./LICENSE).
