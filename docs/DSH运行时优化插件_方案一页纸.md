# dsh-optimizer · 方案与实施一页纸

> 状态：**v0.3.0 已实现，36/36 单测通过，并在隔离 profile 副本的真实 Edge 页面完成 A/B 实测**（2026-12-17）。面向本机 DeepSeek Harness `0.3.0-rc.3` Web 客户端。调研、18 个开源项目对比与完整路线见[调研与方案](DSH运行时优化插件_调研与方案.md)；最新数据与负结果见 [0.3.0 实测记录](DSH运行时优化插件_0.3.0实测记录.md)。

## 当前结论

- **折叠留白已修复（0.2.0）**：真实 `0.3.0-rc.3` 的过程组标题是 `button[aria-expanded]`；收起后 DSH 会稍后给 `[data-chat-turn-spacer]` 写入 `height: 400px` 且保留 `data-chat-following-tail`。插件观测收起、回收延迟 spacer，并仅对原本在尾部跟随/贴近底部的人，借 DSH 自带的「回到底部」恢复跟随。真实复测从 `scrollTop=1250 / scrollHeight=2134 / spacer 400px` 回到 `scrollTop=850 / scrollHeight=1734 / spacer 清空`。滚轮、触摸、键盘翻页、输入或点击别处会取消该意图；非跟随读者不会被拽回。
- **只读 RPC 共享已实现（0.3.0，默认开）**：同源 `POST /api/<method>` 的 9 种静态目录（模型、预设、命令、技能等）在页内同参数合并/缓存（最长 5 分钟），`credentials/describe` 只做 800ms 突发合并。键去掉 `rpcId`；每个等待者收到自己的 `rpcId`；每个调用者的 `AbortSignal` 立即拒绝自己，但不会取消其他等待者共享的网络腿；写入、同步、会话、账号和未知请求原样透传。禁用/卸载立即清表并还原 `window.fetch`。
- **0.3.0 同条件 A/B**：重载时目录请求 **23 → 12（−47.8%）**；切到 dsh-optimizer 时 **3 → 2**。但稳定切换的 long task 为 **约 52–56ms（两臂相同量级）**，重载就绪/导航计时没有稳定改善。**没有达到“所有操作至少一倍”，工作区切换卡顿仍未解决。** 请求数是有效收益，但不冒充端到端提速。
- **`liteRender` 已删除**：曾给聊天流加 `content-visibility:auto` 的候选在真实对照里覆盖了 DSH 已有的 `content-visibility:hidden` 窗口化，造成额外 96px 占位、滚动高度多 24px。它是回归，不是优化，0.3.0 不再包含。CSS `contain`、延迟焦点、临时隐藏主面板、减少动效等候选均未显示稳定收益，也未合入。

## 交付的能力（均可在 DSH 设置页开关）

| 能力 | 默认 | 实现要点 |
|---|---|---|
| 思考折叠后回到底部 | 开 | 捕获两类展开按钮（`[data-disclosure-row]` 与 `button[aria-expanded]`）；收起后 48ms 起有界结算、等待延迟 spacer、最多 1 秒；只点 DSH 自己的「回到底部」按钮；不猜 React 内部状态。 |
| 合并只读目录请求 | 开 | 同页同参数只读 RPC 的合并/有限 TTL 缓存，按 `rpcId` 重放，逐调用者支持中止；不是会话/消息缓存。 |
| 界面缩放 80%–160% | 100% | 设置页按钮/滑杆、HUD、`Ctrl/⌘ + 滚轮` 与 `Ctrl/⌘ + Alt + = / - / 0`；5% 网格；写入 `<html>` CSS 变量；不抢原生 Ctrl/⌘ 快捷键。 |
| 平滑滚轮缩放 | 开 | 累计鼠标档位与触控板小 delta，每动画帧最多提交一档；方向反转丢余数。是输入合并，不是零重排承诺。 |
| 减少聊天区动效 | 关 | 只把 `[data-chat-flow]` 内 transition/animation 压到 1ms，保留开合状态。 |
| 本地性能诊断 | 关 | HUD 显示 FPS、p95 帧间隔、最慢帧、长任务次数/时长、DOM 节点数、可用时的 JS 堆；设置页有只读启动基线。关闭时不跑 rAF/Observer，数据仅在页内内存。 |

设置存于 localStorage 的 `dsh-optimizer:v1:settings`；`ctx.effect` 管理样式、监听器、rAF/Observer 与槽位清理；设置注册在 `settings.section`，HUD 在 `shell.overlay`。不做遥测、网络上传、全局 timer/rAF 改写、自动禁用别的插件、自动刷新或正文采集。

## 开源借鉴与未照搬

- 吸收 `dsh-fast` 的「多请求合并、逐调用者 rpcId 重放」思路，以及 `dsh-fastswitch` 的只读 RPC 去重及按 rpcId 重放；本项目缩小了作用面并补充逐调用者中止处理。参考实现未作为运行时依赖，未复制成外部服务。
- `dsh-perf` / `dsh-fast` 支持「先测量后判断」；诊断只在本地、按需运行。`dsh-perf-boost` 类全局 rAF/timer 接管与聊天 `content-visibility` 不进入默认功能。
- 没有 `dsh-unlag` 式重建/刷新，没有“万能加速按钮”，没有把上游在别的 DSH 版本/机器上的帧率数字当作本机承诺。

## 验证与证据

- `npm run check`：构建 `dist/client.js`（约 72kB），`tests/*.test.mjs` **36/36 通过**（折叠 12、缩放/帧/启动/思考信号 10、RPC 共享 9、设置 5）。
- DSH 本机插件管理以本地目录 `link:...\workspaces\dsh-optimizer` 安装并启用；`settings.section` 与 `shell.overlay` 槽位存在、禁用/重新启用可撤销/恢复。
- 隔离真实浏览器复测（1440×960、独立 DSH `127.0.0.1:49400`）验证折叠修复（含真实过程组、延迟 spacer）与 0.3.0 RPC 共享（3 对同条件 A/B）。完整时间线、负结果和边界见 [0.3.0 实测记录](DSH运行时优化插件_0.3.0实测记录.md)。
- 工作区切换：真实选择器稳定切换约 145–180ms 就绪、约 52–56ms 一帧长任务，CPU profile 指向 React 提交/DOM/样式/焦点。此前尝试的 CSS `contain`、延迟 focus、临时隐藏/复制主面板、无动画等均无稳定收益；不改功能就找不到客户端插件层的 2x 收益点。若要阶跃提速，应优先在 DSH 上游的 React 渲染边界、组件 key/列表重建或状态调度层优化。

## 下一步（按证据驱动）

1. **不要宣称已全量 2x**。先在用户原窗口重载 0.3.0 后复测折叠、RPC 开关与真实高延迟 Host；页面内存/长时间帧率回放仍未做。
2. **工作区切换走上游证据**：把隔离 trace（JS ~50–65ms、style ~31–33ms、layout ~4–8ms、React commit/连续 rebuild）交给 DSH 上游；评估公开扩展点是否足以做组件级/调度级优化。不要靠遮罩、延迟、重绘重复或全局计时器造假象。
3. **加载优化继续用严格 A/B**：RPC 共享只在目录请求上已验证；可研究跨页面快速恢复只读目录，但会牵涉持久化和失效，需先证明真实收益。
4. 保留 36 个单测为回归；每次 DSH 升级重跑真实 DOM/会话页面验收。

## 源码地图

- `src/client/fold-fix.js`：思考折叠尾部跟随修复。
- `src/client/rpc-share.js`：只读目录请求共享、rpcId 重放与信号处理。
- `src/client/zoom-controller.js`：缩放应用与输入合并。
- `src/client/perf-monitor.js`：按需 rAF/长任务/堆/DOM 采样与启动基线。
- `src/client/settings.js`：校验并持久化设置。
- `src/client/ui.jsx`、`hud.jsx`、`styles.js`：设置分区、`shell.overlay` HUD 与样式。
- `src/client/index.jsx`：注册、注入、`ctx.effect` 生命周期。
- `scripts/build.mjs`：esbuild 打包 DSH `window.__ModuleLoader__.load` 客户端包。
- `.research/load-bench.mjs` / `.research/rpc-after.mjs`：本轮验证脚本（不属 npm 发布产物）。
