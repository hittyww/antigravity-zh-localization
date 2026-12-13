---
name: zh-localization
description: >-
  Engineering-grade Simplified Chinese (zh-CN) localization workflow for open-source
  repositories, web/desktop apps, browser/VS Code/Obsidian plugins, CLIs, and docs.
  Use when translating a codebase, generating or updating zh-CN locale bundles,
  syncing upstream i18n changes, extracting hardcoded UI strings, or auditing
  placeholders, syntax, Markdown structure, and glossary consistency.
  Do not use merely to reply to the user in Chinese.
---

# 项目汉化工程闭环（`zh-localization` v2.0）

将任意软件仓库或文档项目系统化汉化为地道简体中文（`zh-CN`），通过「扫描侦察 → 术语锁定 → 分片翻译 → 保序写回 → 脚本铁壁门禁 → 原生构建验收」六段闭环消除漏键、占位符损坏、乱序 Diff、翻译腔与逻辑误改。

> **运行时铁律**：本技能全部脚本为零依赖 Node.js ES Module（`.mjs`，Node >= 20），**必须使用 `node` 调用**，切勿假设本机存在 Python 3。

---

## 工作流 SOP（按序推进，禁止跳步校验）

### Phase 0：仓库侦察（Recon）
先运行 `scan-project.mjs` 摸清技术栈、i18n 框架、语言包（JSON/JSONC/PO/Properties/YAML/ARB/Android XML/Apple `.strings` & `.xcstrings`）与文档分布：
```powershell
node "<skill-dir>/scripts/scan-project.mjs" "<targetDir>"
```
若推荐模式为 `hardcoded-source` 或 `hybrid`，接着运行源码硬编码提取器摸清用户可见 UI/CLI 文案位置：
```powershell
node "<skill-dir>/scripts/extract-hardcoded.mjs" "<targetDir>" --out ".l10n-tmp/hardcoded.json"
```

### Phase 1：锁定模式与完成定义（DoD）
根据侦察结果与用户诉求锁定工作模式，并在动手前明确完成标准：
1. **`i18n-files`**：存在标准语言包 → 新增或补齐 `zh-CN` 文件，保序写回并检查语言注册/切换入口。
2. **`hardcoded-source`**：无 i18n 框架 → 严格区分「用户可见 UI/CLI 文案」与「代码逻辑字面量」，原地替换或抽离轻量 `zh-CN` 映射表。
3. **`docs-only`**：以 `README.md` 和 `docs/` 为主 → 默认新建 `README_zh-CN.md` 并加顶部双语导航，除非用户明确要求原地覆盖英文文档。
4. **`hybrid`**：语言包 + 硬编码补充文案 + 文档组合；或上游追更场景。

若仓库已有中文译文且风格明显为紧凑排版，沿用或向用户确认；**无历史中文时默认严格执行盘古之白**。

### Phase 2：按需加载规范与初始化术语表
1. 通读 [style-and-glossary.md](./references/style-and-glossary.md)，统一三级术语策略与盘古之白排版。
2. 仅阅读 [format-playbooks.md](./references/format-playbooks.md) 中与当前项目匹配的生态章节。
3. **中大型项目（> 500 个词条或 > 5 个文件）**：
   - 生成项目专属 `glossary.json`（审计器支持英文复数词形自动匹配）。
   - 维护分块进度清单，逐块记录完成与校验状态。

### Phase 3：分片翻译与保序合回

**增量提取与自动分片**（补全、大仓库切分或上游升级时）：
```powershell
node "<skill-dir>/scripts/diff-sync.mjs" --src "<enFile>" --tgt "<zhFile>" --base "<oldEnFile>" --chunk-size 120 --chunk-dir ".l10n-tmp/chunks"
```
- **大仓库并行策略**：超过 10 个文件或 > 500 词条时，先锁定 `glossary.json` 与 `chunks/`，再用 `invoke_subagent` 按模块或 `chunk-*.json` 并行翻译（只填每条的 `"tgt"` 字段）。
- **保序无损写回**（严格按源语言 Key 顺序重组，最小化 Git Diff，自动保留 Chrome `messages.json` 元数据并可选加盘古之白）：
```powershell
node "<skill-dir>/scripts/merge-l10n.mjs" --src "<enFile>" --tgt "<zhFile>" --patch ".l10n-tmp/chunks/chunk-*.json" --pangu
```

**五项不可妥协的不变量（Hard Invariants）**：
1. **占位符与标签绝对保真**：`{{var}}`、`{var}`、`${var}`、`$VAR$`、`%s`、`%1$s`、`<0>...</0>`、`<Trans>` 与 ICU `{count, plural, other {...}}` 必须完好无损。
2. **绝不翻译逻辑字面量**：键名、API 路径、枚举常量、IPC/事件名、CLI 命令与 `--flag`、SQL/正则、ARB `@key`、`translatable="false"` 严禁修改。
3. **拒绝机械翻译腔**：用自然中文动宾短语表达 UI 操作，省略冗余“您/的/被”。
4. **盘古之白（默认）**：`支持 GitHub 仓库`、`共 12 个文件`；全角标点、行内代码、URL 与占位符内部不加空格。
5. **非破坏性文档交付**：`README.md` 默认生成 `README_zh-CN.md` 并双向互链。

### Phase 4：确定性质量门禁与原生构建验收
对每一个已汉化的语言文件对执行审计（先 `--fix` 自动修盘古之白，再确认 **`0` error** / Exit Code `0`）：
```powershell
node "<skill-dir>/scripts/audit-l10n.mjs" --src "<enFile>" --tgt "<zhFile>" --glossary "<glossary.json>" --fix
```
- **Error（Exit Code `1`）**：语法错误、漏 Key/空值、类型不匹配、占位符/标签/ICU 异常、Markdown URL 损坏 → **必须全部修复直到 Exit Code 为 `0`**。
- **Warning**：多余 Key、未翻残余、盘古之白缺失、中英混排半角标点、换行结构差异、短 UI 标签超长风险、复数词形术语违规 → 逐条复核修正；若不用盘古之白可加 `--no-pangu`。
- **Markdown 文档审计**（只修正文盘古之白，绝不碰代码块和 frontmatter）：
```powershell
node "<skill-dir>/scripts/audit-md.mjs" --src README.md --tgt README_zh-CN.md --fix
```
- **源码改动必验原生工程**：凡涉及源码修改或新增语言注册，必须运行项目原生 `typecheck`、`lint`、`build` 或单元测试。

### Phase 5：清理与交付
- 删除临时 `.l10n-tmp/` 目录（勿将临时碎片提交到目标仓库）。
- 交付改动文件清单、`audit-l10n.mjs` / `audit-md.mjs` 实测数据、原生构建测试结果与人工 UI 抽检建议。

---

## 命令速查（Windows PowerShell / macOS / Linux 通用）

```powershell
# 1. 扫描项目生态与语言包
node "<skill-dir>/scripts/scan-project.mjs" "<repoPath>"

# 2. 提取硬编码 UI/CLI 字符串
node "<skill-dir>/scripts/extract-hardcoded.mjs" "<repoPath>" --out ".l10n-tmp/hardcoded.json"

# 3. 增量提取与自动分片
node "<skill-dir>/scripts/diff-sync.mjs" --src en.json --tgt zh-CN.json --base en.old.json --chunk-size 120 --chunk-dir ".l10n-tmp/chunks"

# 4. 按源 Key 顺序无损合并写回（支持多 --patch）
node "<skill-dir>/scripts/merge-l10n.mjs" --src en.json --tgt zh-CN.json --patch chunk-001.json --pangu

# 5. 多格式本地化审计（支持 --fix 自动修盘古之白）
node "<skill-dir>/scripts/audit-l10n.mjs" --src en.json --tgt zh-CN.json --glossary glossary.json --fix

# 6. Markdown 文档审计（支持 --fix）
node "<skill-dir>/scripts/audit-md.mjs" --src README.md --tgt README_zh-CN.md --fix
```
