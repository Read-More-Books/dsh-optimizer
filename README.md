# dsh-optimizer

面向 DeepSeek Harness（DSH）的运行时体验插件：**修好折叠后的尾部跟随、把缩放做顺、减少同一页面里的重复只读目录请求，并把卡顿看清楚。**

当前版本 `0.3.0`，面向本机 DSH `0.3.0-rc.3` 的 Web 客户端。插件没有运行时第三方依赖；采样与设置只在本机内存或当前浏览器的 localStorage 中。

## 功能

| 功能 | 默认 | 行为 |
|---|---|---|
| 思考折叠后回到底部 | 开 | 识别过程组和单条思考的展开按钮；回收折叠后延迟写入的 spacer；必要时点击 DSH 自己的「回到底部」按钮恢复跟随。 |
| 合并只读目录请求 | 开 | 同一页面里多个组件同时或连续请求模型、技能、命令、预设等**只读清单**时共用一个网络请求；按调用方自己的 `rpcId` 重放回复。不拦截写入、同步、会话或账号请求。 |
| 界面缩放 | 100% | 设置页按钮、滑杆，或 `Ctrl/⌘ + 滚轮`；范围 80%–160%，5% 一档。 |
| 平滑滚轮缩放 | 开 | 把连续滚轮/触控板输入累计合并，每个动画帧最多提交一档缩放。 |
| 减少聊天区动效 | 关 | 把聊天流内的 transition / animation 压到 1ms，保留展开/收起状态。 |
| 本地性能诊断 | 关 | 可选 HUD 显示 FPS、p95 帧间隔、最慢帧、长任务次数/总耗时、DOM 节点数、可用时的 JS 堆；设置页另显示本页的只读启动基线。 |

快捷键：`Ctrl/⌘ + Alt + =` 放大，`Ctrl/⌘ + Alt + -` 缩小，`Ctrl/⌘ + Alt + 0` 重置到 100%。原生 `Ctrl/⌘ + = / - / 0` 不被抢占。开启诊断后，右上角悬浮条还提供缩小 / 百分比重置 / 放大按钮。

设置通过 DSH 设置页的 `dsh-optimizer` 分区管理，并只保存在当前浏览器的 localStorage。关闭诊断开关会停止 rAF 采样、断开 PerformanceObserver；HUD 通过 DSH 的 `shell.overlay` 槽位渲染，不向 `<body>` 追加属于插件的节点。禁用或卸载插件会移除样式、DOM 标记、监听器和槽位。

## 0.3.0 的只读请求共享

DSH 的客户端/服务端 RPC 每次请求都带新的 `rpcId`。只读的模型目录、技能、命令、预设列表在一次界面加载或重渲染中常被重复请求。`src/client/rpc-share.js` 只处理同源 `POST /api/<method>` 的 JSON `client-request` 信封，并同时校验调用方法与请求体里的方法名：

- **静态清单（最长复用 5 分钟）**：`models/catalog`、`agentPresets/list`、`commands/list`、`skills/list`、`permissionPresets/catalog`、`schedule/catalog`、`web/listProviders`、`llm/listProviders`、`llm/listConfigurableProviders`。
- **突发合并（800ms）**：`credentials/describe`，只合并很短的连续重复请求。
- **键**：调用身份 `rpcId` 不参与比较；其余参数规范化后参与，所以参数变了不会误用旧结果。
- **回复**：每个等待者拿到自己的 `rpcId`；主调用者拿到原始响应，其他等待者得到重放副本。
- **取消**：每个调用者的 `AbortSignal` 仍会立即拒绝自己的 Promise，但不会取消其他等待者还需要的共享网络腿。已被中止的调用不会发起请求。
- **不缓存**：非 2xx、不能解析、缺少 `rpcId` 或结构不符的回复，以及所有写入、同步、会话、账号和未知请求。禁用或卸载立即清空小缓存表并还原 `fetch`。

**它减少的是重复请求数，不是所有操作的墙钟时间。** 在本机回环服务上，同条件 3 对 A/B 实测：页面重载的目录请求 `23 → 12`（约 −48%），切到 dsh-optimizer 的目录请求 `3 → 2`；但稳定切换的 `longtask` 仍是约 52–56ms，重载就绪时间没有稳定下降。详细口径和限制见 [0.3.0 实测记录](docs/DSH运行时优化插件_0.3.0实测记录.md)。

## 0.2.0：真实折叠留白

真实 `0.3.0-rc.3` 会话里，包着多条思考/工具记录的**过程组标题**是带 `aria-expanded` 的 `button`，不是旧版假设的 `[data-disclosure-row]`。`0.1.0` 只匹配后者，因此用户复测“并没有解决”。`0.2.0` 同时识别两类展开按钮。

收起真实过程组时，DSH 会稍后给 `[data-chat-turn-spacer]` 写入 `height: 400px`，但仍保留 `data-chat-following-tail`；内容变矮后滚动位置没有降低，于是出现 400px 空白。**只写 `scrollTop = scrollHeight` 不够**：还要借 DSH 自带的「回到底部」恢复尾部跟随。修复只处理用户原本处于尾部跟随或贴近底部、展开后又收起的路径；滚轮、触摸、键盘翻页或点击别处都会取消本次修复，不抢回看历史时的位置。

隔离副本真实浏览器复测（Edge + Playwright，1440×960）：原版收起后 `scrollTop=1250`、`scrollHeight=2134`、spacer 400px；`0.2.0` 后约 55ms 内（`t=168ms → t=223ms`）变为 `scrollTop=850`、`scrollHeight=1734`、spacer 清空并保持尾部跟随。详见 [0.2.0 实测记录](docs/DSH运行时优化插件_0.2.0实测记录.md)。

## 构建与测试

要求 Node.js 22+（开发机为 Node 24）。

```bash
npm install
npm run check          # 生成 dist/client.js，再跑 tests/*.test.mjs
```

当前 **36/36** 个测试通过：折叠修复 12 例、缩放/帧与启动统计/思考展开信号 10 例、只读请求共享 9 例、设置存储 5 例。`npm run check` 成功生成约 72kB 的 `dist/client.js`。DOM 测试用 JSDOM 模拟滚动几何和 DSH 的原生按钮，不是浏览器实机帧率测试。

## 本机运行期检查

- DSH 插件管理：`dsh-optimizer` 以 `link:D:\DeepSeekHarness_BackUp\workspaces\dsh-optimizer` 安装，`enabled: true`、`installed: true`。
- DSH 客户端槽位检查：`settings.section` 中存在 `dsh-optimizer`，`shell.overlay` 中存在 `dsh-optimizer-hud`；禁用/重新启用插件后这两个条目随之消失/恢复。
- 隔离副本真实浏览器测试使用独立 DSH Web 历史快照，不触碰原窗口的数据。最新 0.3.0 的 `rpcShare` 默认/关闭对照、路径与数值见 [0.3.0 实测记录](docs/DSH运行时优化插件_0.3.0实测记录.md)。

## 安装与更新

本机已通过 DSH 插件管理以**本地目录**方式安装并启用。更新代码后：

1. `npm run check` 重新生成 `dist/client.js` 并跑测试；
2. 在 DSH 插件管理里重新加载/启用这个本地目录，必要时重载客户端或重启 DSH；
3. 打开 **设置 → dsh-optimizer**，即可看到控制开关、只读请求共享开关与诊断卡片。

在另一台机器上，安装本目录（或它的 npm tarball）即可；`package.json` 的 `files` 字段列明需要发布的产物。当前包标记为 `private`，本地安装不依赖 npm 发布。

## 实现边界与已知限制

- **不是“万能加速器”，也没有达到“所有操作至少一倍”。** 0.3.0 只验证了重复只读目录请求的数量显著下降（重载 `23 → 12`）；本机稳态工作区切换的约 52–56ms 主线程长任务、约 145–157ms 的切后会话标题就绪时间都没有稳定改善。**工作区切换卡顿仍未解决**，不能把诊断数字、请求数或缓存命中冒充端到端提速。
- 曾做过 `content-visibility` 的“长对话省渲染”实验并写成候选功能，但真实对照发现 DSH `0.3.0-rc.3` 已对聊天流使用 `content-visibility: hidden` 的窗口化；实验规则造成额外 96px 占位、改变虚拟化行为，**已在 0.3.0 删除，不应重新启用**。
- 已尝试的其它切换优化——CSS `contain`、延迟焦点、切换时临时隐藏/复制主面板、减少动效或无动画——在隔离开真实会话的 CDP/长任务对照中均未显示稳定收益，因此没有合入功能开关。真实证据与负结果见 [0.3.0 实测记录](docs/DSH运行时优化插件_0.3.0实测记录.md)。
- **只读清单的复用窗口是有限的折中。** 同一页面里静态清单最长 5 分钟、凭据配置仅 800ms；如果某个目录在这期间发生变化而界面没有重建，可能暂时显示旧目录。禁用开关/卸载会立即清空缓存并恢复原始 `fetch`。会话数据与用户正文从不缓存。
- **折叠、缩放与动效依赖 DSH 当前的 DOM / 语义类结构。** 验证对象是本机 `0.3.0-rc.3`；选择器匹配不到时会保持不动，但 DSH 升级后应重跑测试。
- **“平滑缩放”是输入合并，不是转场动画。** 它减少每一帧的重复提交；缩放后的重排仍由浏览器完成。原生浏览器缩放快捷键不受影响。
- **诊断是页内采样，不是逐插件归因。** 页面启动基线只读取浏览器已缓冲的 Navigation Timing、FCP 与已观测资源数；客户端加载晚于冷启动，无法据此给启动慢做逐插件归因。JS 堆仅在 Chromium 暴露 `performance.memory` 时出现；不支持长任务 API 时界面会提示。
- **真实浏览器验收范围有限。** 隔离副本与 Playwright/Edge 验证了折叠数值、贴底位置、RPC 对照与卸载生命周期；未做长时间内存/帧率回放，也未做真实缩放的长程视觉回归。JSDOM 单测、真实 DOM 测量和原窗口人工确认是不同证据，不能互相冒充。

## 文件地图

- `index.js` / `cordis.patch.yml`：宿主半部的空入口与插件装载条目；运行工作都在浏览器端。
- `src/client/fold-fix.js`：尾部跟随修复。只读 DOM 几何，复用 DSH 按钮，不依赖 React 内部状态。
- `src/client/rpc-share.js`：只读目录 RPC 合并/缓存、逐调用 `rpcId` 与中止信号处理。
- `src/client/zoom-controller.js`：缩放状态应用、键盘与滚轮输入合并。
- `src/client/perf-monitor.js`：按需开关的 rAF / PerformanceObserver 采样。
- `src/client/settings.js`：本地存储、校验、默认值。
- `src/client/ui.jsx` / `hud.jsx` / `styles.js`：设置页、`shell.overlay` 里的悬浮诊断条与作用域样式。
- `tests/`：行为与存储测试。
- `docs/DSH运行时优化插件_0.3.0实测记录.md`：RPC 请求共享的 A/B、实测数字、负结果与未达标说明。
- `docs/DSH运行时优化插件_0.2.0实测记录.md`：真实过程组折叠复现与工作区切换的初步定位。
- `docs/DSH运行时优化插件_调研与方案.md`：18 个开源项目、利弊与分期路线。
- `docs/DSH运行时优化插件_方案一页纸.md`：从调研到实现的执行版。

## License

MIT
