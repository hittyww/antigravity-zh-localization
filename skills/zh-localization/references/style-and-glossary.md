# 中文（zh-CN）本地化风格与术语规范

## 1. 核心翻译原则

1. **信达雅与 UI 克制**：准确传达原意，符合中文技术社区习惯；UI 文案优先短小精悍，避免冗长解释。
2. **拒绝翻译腔**：
   - 避免机械直译英文被动语态（如“被成功保存了”）和多余人称代词（如频繁使用“您的”“它”“这”）。
   - 避免啰嗦问句（如“您确定要删除这个文件吗？” → “确认删除此文件？”）。
   - 合并英文拆句，按中文逻辑重排语序（先条件/前提，后结果/操作）。

### 反翻译腔对照示例

| 原文 | 机械翻译腔（避免） | 推荐中文 |
| :--- | :--- | :--- |
| Are you sure you want to delete this item? | 您确定您想要删除这个项目吗？ | 确认删除此项？ |
| Failed to connect to the server. Please check your network. | 连接到服务器失败了。请检查您的网络。 | 无法连接服务器，请检查网络设置。 |
| The file has been saved successfully. | 该文件已被成功保存。 | 文件已保存 |
| No results were found for your query. | 没有为您的查询找到结果。 | 未找到匹配结果 |
| Click here to learn more about plugins. | 点击这里以了解更多关于插件的信息。 | 了解插件详情 |
| Changes will take effect after restarting. | 更改将在重启之后生效。 | 重启后生效 |

---

## 2. 排版规范：盘古之白（默认）

1. **中英文 / 数字混排间距**：
   - 中文与英文字母、阿拉伯数字之间**加一个半角空格**：`支持 GitHub 仓库`、`共 12 个文件`、`启用 MCP 服务`。
2. **必须豁免空格的场景**：
   - **中文与全角标点之间不加空格**：`支持 GitHub 仓库，自动同步。`（错误：`支持 GitHub 仓库 ，自动同步。`）
   - **代码、URL、命令行参数与占位符内部不加空格**：`` `npm run build` ``、`{count} 个文件`、`--strict`、`https://example.com`。
   - **紧凑单位与百分比按常见中文技术排版处理**：`100%`、`50px`、`v2.0`、`30ms`（前接中文时加空格，如 `耗时 30ms`、`进度 100%`）。
3. **标点符号规范**：
   - 中文完整句子使用全角标点：`，。？！：；（）【】《》“”`。
   - 按钮、菜单项、标签页标题、表格表头**不加句号**；省略号统一用 `…` 或 `...`（与原项目 UI 风格保持一致）。
   - 数值/版本区间使用 `–` 或 `~`（如 `10–20 个`、`v1.0 ~ v2.0`）。

---

## 3. 面向操作的 UI 文案约定

- **按钮 / 菜单项**：优先 2–4 字动宾短语，如 `保存`、`导出配置`、`新建工作区`、`检查更新`、`取消`。
- **确认弹窗 / 提示框**：标题简明点出动作（`删除工作区？`），正文说明不可逆后果（`删除后将移除本地配置，无法恢复。`），主操作按钮用具体动词（`删除`）而非泛化的`确定`。
- **错误提示**：遵循「发生了什么 + 为什么/怎么修」结构（如 `配置文件格式错误：请检查第 12 行的 JSON 语法。`）。
- **状态与空状态**：进行中使用`正在…`（`正在同步…`），空列表给出引导动作（`暂无插件，点击右上角添加。`）。

---

## 4. 三级技术术语词典

### 4.1 保留英文原词（不硬翻）

以下通用技术缩写、协议与专有名词在中文语境下直接保留英文更自然：

- **接口与数据格式**：`API`、`SDK`、`CLI`、`GUI`、`JSON`、`JSONC`、`YAML`、`TOML`、`XML`、`CSV`、`Markdown`、`HTML`、`CSS`、`SQL`、`Regex`
- **网络与鉴权**：`URL`、`URI`、`HTTP`、`HTTPS`、`SSH`、`SSL/TLS`、`Token`、`OAuth`、`JWT`、`CORS`、`Webhook`、`WebSocket`
- **开发与版本控制**：`Git`、`GitHub`、`PR`、`Commit`、`Diff`、`Fork`、`Docker`、`Node.js`、`npm`、`pnpm`、`MCP`、`IDE`、`UI`、`UX`、`AI`、`LLM`

### 4.2 标准化中文术语（优先统一使用）

| 英文原词 | 标准中文 | 备注 |
| :--- | :--- | :--- |
| Repository | 仓库 | 长文档首次可按需用“代码仓库” |
| Workspace | 工作区 | — |
| Branch | 分支 | — |
| Merge | 合并 | — |
| Settings | 设置 | — |
| Preferences | 偏好设置 | — |
| Configuration / Config | 配置 | — |
| Plugin | 插件 | — |
| Extension | 扩展 | VS Code / 浏览器场景常用“扩展” |
| Dependency | 依赖 | — |
| Cache | 缓存 | — |
| Build | 构建 | — |
| Deploy | 部署 | — |
| Lint | 代码检查 | — |
| Snippet | 代码片段 | — |
| Toggle | 切换 | 开关控件可用“启用/禁用”或“开关” |
| Fallback | 回退 / 兜底 | 策略降级用“回退”，默认值用“兜底” |
| Deprecated | 已弃用 | — |
| Dry run | 演练模式 / 试运行 | — |
| Sandbox | 沙盒 | — |
| Dashboard | 仪表盘 / 控制台 | — |
| Sidebar | 侧边栏 | — |
| Modal / Dialog | 弹窗 / 对话框 | — |
| Tooltip | 提示信息 / 悬停提示 | — |
| Toast | 轻提示 / 通知提示 | — |
| Permission | 权限 | — |
| Credential | 凭据 | — |
| Environment variable | 环境变量 | — |
| Template | 模板 | — |
| Schema | 模式 / 结构定义 | — |

### 4.3 语境敏感术语（按上下文二选一）

| 英文原词 | 语境 A | 语境 B |
| :--- | :--- | :--- |
| `Key` | 键 / 键名（字典、JSON、快捷键） | 密钥（API Key、加密密钥） |
| `Prompt` | 提示词（AI / LLM 场景） | 提示符 / 确认提示（终端 / 弹窗） |
| `Issue` | 议题（GitHub Issue） | 问题（故障排查） |
| `Release` | 发布版本（软件版本） | 释放（资源/锁释放） |
| `Agent` | 智能体（AI Agent） | 代理（网络/系统守护进程） |
| `Stream` | 流式传输（LLM / 网络输出） | 数据流（文件/I/O） |
| `Profile` | 配置文件 / 个人资料 | 性能剖析（Profiling） |
| `Host` | 主机 / 宿主机 | 托管 / 宿主应用 |

---

## 5. 项目术语表格式（`glossary.json`）

在项目根目录或 `.l10n/`、`locales/` 下维护 `glossary.json`，供 `audit-l10n.mjs --glossary` 自动校验（已内置英文复数词形匹配，例如 `Repository` 会自动匹配 `Repositories`，`Branch` 匹配 `Branches`）：

```json
{
  "Workspace": "工作区",
  "Repository": ["仓库", "代码库"],
  "Plugin": "插件",
  "Extension": "扩展",
  "Fallback": ["回退", "兜底"],
  "Deprecated": "已弃用"
}
```
