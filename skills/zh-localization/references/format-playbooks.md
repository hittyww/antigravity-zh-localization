# 多生态项目汉化专项避坑手册

按项目类型查阅对应章节，避免破坏语法、运行时逻辑或 UI 布局。

---

## 1. Web / 前端 i18n（`i18next` / `vue-i18n` / `next-intl` / `FormatJS`）

- **嵌套 JSON 与点路径**：保持层级结构与 Key 完全一致；使用 `merge-l10n.mjs` 按源文 Key 顺序写回，避免 Git Diff 出现整文件乱序。
- **JSONC 带注释语言包**：支持 `//`、`/* ... */` 与尾随逗号；使用 `audit-l10n.mjs` 可无损解析字符串内的 `https://` 链接而不误裁。
- **插值变量严禁翻译**：
  - `i18next`：`{{count}}`、`{{name}}`
  - `vue-i18n` / `next-intl` / `FormatJS`：`{name}`、`{0}`
  - 富文本标签组件（`<Trans>` / `<0>...</0>` / `<link>...</link>`）：标签名与成对闭合必须原样保留，仅翻译标签包裹的文本。
- **ICU MessageFormat 复数规则**：
  - 英文常见 `{count, plural, =0 {No items} one {# item} other {# items}}`。
  - 中文（`zh-CN`）在 CLDR 复数规则中只有 `other`（可保留明确语义的 `=0` 特例）。**必须保留外层变量名 `count` 和关键字 `plural`、`other`**，仅翻译花括号内文本，例如：`{count, plural, =0 {暂无项目} other {共 # 个项目}}`。
- **语言注册与切换入口**：新增 `zh-CN` / `zh` 文件后，检查 `i18n.ts` / `index.ts` 中的语言列表、Switcher 下拉项、HTML `<html lang="zh-CN">` 及日期/数字格式化器是否同步接入。

---

## 2. Electron / VS Code 扩展 / 浏览器插件 / Obsidian 插件

- **VS Code 扩展**：
  - 主菜单/命令面板配置文案通常在 `package.nls.json` → 新建 `package.nls.zh-cn.json`（注意小写 `zh-cn`）。
  - 代码运行期文案使用 `vscode.l10n.t()` → 对应 `l10n/bundle.l10n.zh-cn.json`。
- **Chrome / WebExtension（`_locales/`）**：
  - 从 `_locales/en/messages.json` 复制并新建 `_locales/zh_CN/messages.json`（注意下划线 `zh_CN`）。
  - **仅翻译每个条目下的 `"message"` 字段**；`"description"` 与 `"placeholders"` 块不要修改，`$VAR$` 占位符原样保留。`merge-l10n.mjs` 会自动保留原文件中的 `"description"` 和 `"placeholders"` 结构。
- **Obsidian 插件**：
  - 优先汉化源码（`src/`、i18n 模块），再运行打包生成 `main.js`；若仅有无源码的发行版 `main.js`，改动前必须先备份且严禁改变 AST 结构与变量绑定。
- **UI 截断风险**：侧边栏、状态栏、按钮与选项卡宽度有限，中文词组尽量精炼。`audit-l10n.mjs` 会对短 UI 标签自动计算中英文视觉宽度并预警潜在溢出。

---

## 3. 无 i18n 框架的硬编码源码（TS / JS / Python / Go / Rust）

先使用 `extract-hardcoded.mjs` 扫出候选字符串，再人工确认并**严守逻辑与展示边界**：

### 应当汉化（用户可见文案）
- JSX / TSX / Vue / Svelte 模板中的纯文本节点及 `title`、`placeholder`、`aria-label`、`alt` 属性值。
- 弹窗、通知、Toast、Confirm、Alert、Obsidian `new Notice()`、VS Code `showInformationMessage()` 文本。
- CLI `--help` 描述、参数 `description`、终端进度提示与面向用户的报错信息。

### 严禁修改（代码逻辑字面量）
- 对象键名、JSON/API 字段名、GraphQL/SQL 查询语句。
- `switch / case` 分支值、状态枚举（如 `'pending' | 'done'`）、路由路径、CSS 选择器、正则。
- IPC 通道名、事件名（`addEventListener('click', ...)`、`ipcRenderer.on(...)`）。
- CLI 命令名与 flag 名（如 `build`、`--dry-run`）。
- 机器解析的结构化日志键名或协议常量。

### 落地策略
- 若用户要求**直接汉化版**且字符串不多：原地替换用户可见字面量，完成后必须执行项目原生 `build` / `typecheck` / `test`。
- 若希望**兼顾多语言或后续追更**：抽离轻量 `locales/zh-CN.ts`（或最小 `t()` 映射表），避免把大段中文散落进业务逻辑。

---

## 4. Gettext（`.po`）、Java（`.properties`）、YAML、Flutter（`.arb`）、Android / Apple

- **Gettext（`.po` / `.pot`）**：
  - 保留文件头 `msgid ""` 元信息，将 `Content-Type` 设为 `charset=UTF-8`，`Plural-Forms: nplurals=1; plural=0;\n`。
  - 转义引号 `\"` 与换行 `\n`；人工核对完带 `#, fuzzy` 标记的条目后移除 `fuzzy` 标记（否则运行时不生效）。
- **Java `.properties`**：
  - 注意 `MessageFormat` 单引号转义规则：存在 `{0}` 占位符的串中，字面量单引号必须写为 `''`。
  - 支持 `merge-l10n.mjs` 按源文顺序合并以及 `audit-l10n.mjs --fix` 自动修盘古之白。
- **YAML（`.yml` / `.yaml`）**：
  - 支持嵌套映射以及多行块标量（`|`、`|-`、`>`、`>-`）。保持缩进一致，遇到含特殊冒号的字符串使用引号包裹。
- **Flutter `.arb`**：
  - 新建 `app_zh.arb` / `app_zh_CN.arb`，将 `"@@locale"` 改为 `"zh_CN"`。
  - **所有以 `@` 开头的元数据键（如 `@welcomeMessage`）仅描述占位符类型，不要翻译。**
- **Android `strings.xml`**：
  - 目标文件放于 `res/values-zh-rCN/strings.xml`。
  - `audit-l10n.mjs` 原生解析 `<string>` 与 `<plurals>`，自动跳过 `translatable="false"`；译文中需转义 `\'`、`\"`、`&amp;`、`&lt;`、`&gt;` 并保留 `%1$s`。
- **Apple `.strings` / `.xcstrings`**：
  - `.strings` 每行以分号 `;` 结尾，转义 `\"` 和 `\n`；`.xcstrings` 支持用 `audit-l10n.mjs --src-lang en --tgt-lang zh-Hans` 对同文件内的源语言与 `zh-Hans` 进行审计。

---

## 5. 文档类（`README.md`、`docs/`）

- **默认非破坏策略**：除非用户明确指定原地覆盖英文文档，否则**新建 `README_zh-CN.md`**，并在英文 `README.md` 顶部加入双语切换导航：
  ```markdown
  English | [简体中文](./README_zh-CN.md)
  ```
  同时在 `README_zh-CN.md` 顶部放回链：`[English](./README.md) | 简体中文`。
- **文档确定性审计（`audit-md.mjs`）**：
  - 汉化完任何 Markdown 后，运行 `node "<skill-dir>/scripts/audit-md.mjs" --src README.md --tgt README_zh-CN.md --fix`，自动校验代码块数量与语言标记、图片与链接 URL 完整性、表格列数、标题层级，并仅对正文行自动修复盘古之白（严格跳过 frontmatter 和代码块）。
