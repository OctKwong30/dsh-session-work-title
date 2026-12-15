# dsh-session-work-title

DeepSeek Harness（DSH）插件：把当前会话的**整段工作**——最初的用户请求、后续追加的需求、助手进展、工具调用统计、最新待办——总结成一条侧边栏标题，而不是只看最近几轮对话。Web GUI 会话头部提供 **Retitle** 按钮，一键重写标题。

静态 Cordis 插件（Host + Client 双半包），随 Harness 启动加载，不依赖动态 `cordis_define`，重启后仍然生效。

## 为什么需要它

DSH 自动生成的会话标题通常只反映最近一轮对话：会话从「修一个 bug」一路演进到「重构 + 写文档」后，标题还停在第一句话上；反过来，如果用户最后只是在微调措辞，标题又会丢掉最初的任务。本插件把会话事件流整体 digest 后交给模型，并要求它覆盖**全程弧线**——原始请求加上后续工作，而不是最后一轮。

## 三个入口

| 入口 | 说明 |
| --- | --- |
| **Retitle 按钮** | Web GUI 会话头部操作区。点击后经 Typert Remote 调用 Host，按钮旁显示「已更新 / 生成结果相同 / 失败原因」 |
| `/title` 命令 | 在当前会话执行，结果以命令消息返回 |
| `summarize_session_title` 工具 | 供 agent 主动调用；参数 `sessionId` 可选，缺省为当前会话 |

## 它怎么工作

### 摘要素材（不发原文全文）

插件读取会话事件流，构造一份受限的 JSON digest：

- **用户请求**：最多 24 条，保留开头 8 条、其余取最近的；每条截 400 字。只统计真实用户输入，插件或系统注入的消息不算。
- **助手进展**：最多 8 条（开头 2 条 + 最近 6 条），每条截 280 字；`reasoning` 块忽略。
- **工具调用**：不占条目配额，只保留工具名与调用次数（按次数排序，最多展示 16 个），另附最近 12 个工具名。
- **待办**：取最新一份 todo 清单，最多 8 行。

整帧上限 12000 字符，超限先逐级截短、再硬截断。digest 里没有任何用户、助手、工具或待办工作时直接返回 `no-work`，不调用模型。

### 标题生成

- 路由按「**默认模型 → 会话路由 → agent 路由**」顺序去重收集；**非推理模型优先**（稳定排序，同级保持原顺序）。
- 推理模型附加 `off` / `low` / `minimal` 中第一个被该路由支持的推理力度；路由不支持该力度时去掉参数、按原预算重试。
- `maxTokens` 上限**包含推理 token**：按 **256 → 2048 → 8192** 升档重试；思考路由最高 2048，预算烧完仍无正文就落到下一个路由，而不是白等。
- 只有干净 `stop` 的输出才算标题；`max-tokens` 截断的半截标题（哪怕已经吐出字）一律不采纳，继续升档或换路由。
- 单次尝试 30 秒超时；全部路由失败才报错，错误信息带最后一次的具体原因。
- 标题长度：最多约 30 字（英文还会先按 16 词裁剪）；写入内核仍受 80 字节 UTF-8 上限约束。

### 状态与失败语义

按钮旁实时显示结果：

- **已更新**：`旧标题 → 新标题`。
- **生成结果相同**：模型给出的标题与当前一致。
- **失败原因**，附在按钮旁：
  - `not-live`：会话不在内存（历史会话），先打开再试；
  - `no-work`：还没有可总结的工作；
  - `no-model`：没有可用的 LLM 服务；
  - `no-route`：会话还没有模型路由；
  - `generate-failed`：标题模型失败，附具体原因；
  - `empty-title`：无法从会话工作里提炼标题。

## 安装

从 GitHub 安装：

```powershell
dsh plugin --profile web add github:OctKwong30/dsh-session-work-title
```

本地安装（在本仓库的父目录执行）：

```powershell
dsh plugin --profile web add ./dsh-session-work-title
```

装好后**重启 Harness**（或重启 `dsh web`），回到 Web GUI 即可在会话头部看到 **Retitle**。也可手动把依赖写进 profile 的 `package.json` 再 `pnpm install`——插件的 bundle patch（`cordis.patch.yml`）会自动把插件行插进 profile。

## 兼容性

- DSH `>= 0.1.5-rc.3 || >= 0.1.7-rc.2`（桌面端 0.2.x 满足）。
- Client 半包面向 web 平台：`__ModuleLoader__` 静态包 JavaScript，无 JSX/TS。
- wire schema 是手写的 zod-like 对象（`_zod` + `parse` + `create()` 工厂），满足 0.1.7-rc.1+ typert-loader 对 strict codec 的要求，不打包 zod。

## License

MIT
