简体中文 | [English](./README_en.md)

# Antigravity 项目汉化工程闭环（`zh-localization`）

面向 **Google Antigravity** 的工程级简体中文（`zh-CN`）本地化插件与零依赖 Node.js 工具链，帮助 AI Agent 系统化汉化任意开源仓库、Web/桌面应用、浏览器/VS Code/Obsidian 插件、CLI 工具与技术文档。

> **定位说明**：本插件用于**让 Antigravity 帮你把其他开源项目、代码库与文档汉化成简体中文**；它不是修改 Antigravity 桌面端自身界面的 UI 补丁。

## 核心能力（v2.0.0）

| 能力模块 | 解决的痛点 | 实现机制 |
| :--- | :--- | :--- |
| **仓库侦察** (`scan-project.mjs`) | 摸不清项目用的哪种 i18n 方案、漏扫或多扫备份文件 | 自动识别 17+ i18n 框架、8 种语言文件格式，过滤 `.old`/`.bak` 临时文件并推荐模式 |
| **多格式确定性审计** (`audit-l10n.mjs`) | 漏 Key、改坏 `{var}`/`%s`/HTML/ICU 占位符、盘古之白缺失 | 支持 JSON/JSONC/YAML/PO/Properties/ARB/Android XML/Apple `.strings` & `.xcstrings`；支持 `--fix` 一键修复盘古之白 |
| **增量 Diff 与自动分片** (`diff-sync.mjs`) | 上游英文更新后人工比对困难、大语言包超出单次上下文 | 对比 `--base` 提取新增/变更/废弃词条，支持 `--chunk-size` 自动分片给并行子 Agent |
| **保序无损写回** (`merge-l10n.mjs`) | 手改 JSON 破坏语法、打乱原 Key 顺序导致 Git Diff 爆炸 | 严格按源文 Key 顺序重组写回，保留 Chrome `messages.json` 元数据与可选盘古之白 |
| **Markdown 文档审计** (`audit-md.mjs`) | 翻译 README 后改坏代码块、URL 断链、表格错列 | 校验代码块数量与语言标记、链接完整性、表格列数与标题结构，支持仅修正文 `--fix` |
| **硬编码源码提取** (`extract-hardcoded.mjs`) | 无 i18n 框架项目中人工 `grep` 效率低、易误改逻辑字符串 | 自动扫描 JSX 文本、UI 属性与通知/CLI 调用，过滤 import、URL、CSS 类与枚举常量 |

## 安装到 Antigravity

前置要求：**Node.js >= 20**（全部脚本均为零依赖 ESM，无需 `npm install`）。

**Windows（PowerShell）：**

```powershell
git clone https://github.com/hittyww/antigravity-zh-localization.git
cd antigravity-zh-localization
powershell -ExecutionPolicy Bypass -File install.ps1
```

**macOS / Linux：**

```bash
git clone https://github.com/hittyww/antigravity-zh-localization.git
cd antigravity-zh-localization
sh install.sh
```

安装完成后，插件会被部署到 `~/.gemini/config/plugins/zh-localization/`，下一轮对话起即可在 Antigravity 中直接生效（可在 **Customizations → Plugins** 页面随时启用或禁用）。

## 目录结构

```text
antigravity-zh-localization/
├── plugin.json                        # Antigravity 插件元数据清单
├── package.json                       # npm 脚本与自测入口
├── install.ps1 / install.sh           # 一键安装与卸载脚本
├── assets/logo.svg                    # 插件图标
├── test/selftest.mjs                  # 自动化回归测试套件（node --test）
└── skills/zh-localization/
    ├── SKILL.md                       # Antigravity 6 阶段汉化工程闭环 SOP
    ├── references/
    │   ├── style-and-glossary.md      # 盘古之白、反翻译腔与三级技术术语表
    │   └── format-playbooks.md        # 多生态本地化专项避坑手册
    └── scripts/
        ├── lib/pangu.mjs              # 盘古之白检测与保护性自动修复库
        ├── lib/parsers.mjs            # 多格式零依赖解析引擎
        ├── scan-project.mjs           # 仓库结构与语言包扫描器
        ├── audit-l10n.mjs             # 语言包质量门禁与 --fix 工具
        ├── diff-sync.mjs              # 增量同步与大仓库自动分片器
        ├── merge-l10n.mjs             # 按源 Key 保序合并写回器
        ├── audit-md.mjs               # Markdown 文档完整性审计器
        └── extract-hardcoded.mjs      # 硬编码 UI/CLI 文案扫描器
```

## CLI 工具速查

你可以让 Antigravity 自动调度这些脚本，也可以在命令行独立运行：

```bash
# 1. 扫描项目结构与候选语言文件对
npm run scan -- /path/to/repo

# 2. 提取硬编码 UI/CLI 字符串
npm run extract -- /path/to/repo --out .l10n-tmp/hardcoded.json

# 3. 对比上游更新并按每 120 条切分为并行分片
npm run diff -- --src en.json --tgt zh-CN.json --base en.old.json --chunk-size 120 --chunk-dir .l10n-tmp/chunks

# 4. 将翻译后的分片按源语言 Key 顺序无损合回（自动加盘古之白）
npm run merge -- --src en.json --tgt zh-CN.json --patch .l10n-tmp/chunks/chunk-001.json --pangu

# 5. 执行占位符、ICU、URL、盘古之白与术语表审计（支持 --fix）
npm run audit -- --src en.json --tgt zh-CN.json --glossary glossary.json --fix

# 6. 审计双语 README / docs（仅对正文自动修复盘古之白）
npm run audit:md -- --src README.md --tgt README_zh-CN.md --fix
```

## 运行自动化自测

```bash
npm test
```

## 开源协议

基于 [MIT License](./LICENSE) 开源。
