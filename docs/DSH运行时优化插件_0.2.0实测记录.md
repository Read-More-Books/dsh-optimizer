# dsh-optimizer 0.2.0 实测记录

日期：2026-12-17  
环境：Windows、本机 DSH `0.3.0-rc.3`、Edge（Playwright `1.52.x` headless）、视口 `1440×960`。  
验证对象：**复制本机 DSH profile 后启动的独立 DSH Web 实例**（`127.0.0.1:49400`）。它使用同一份 `dsh-optimizer` 本地插件和同一个真实会话快照；没有操作原桌面窗口，也没有把原始令牌写进本文。原始 trace、截图和脚本留在本地 `.research/`（已被 `.gitignore` 忽略、不随 npm 包发布）。

## 1. 用户反馈与 v0.1.0 漏因

用户反馈：展开思考后再次折叠，会话只“往上走”不往回降，历史和输入框之间留下空白；v0.1.0 安装后用户复测仍说“并没有解决”。

2.0 的真实页面检查定位到漏因：

- 真实会话里包着多条“思考 / 工具调用”的过程组标题是 `button[aria-expanded]`，它没有旧代码要求的 `[data-disclosure-row]` 祖先。旧实现只监听后者，收不到这次点击，也就不会启动修复。
- 收起后 DSH 还会**异步**写入折叠空间：点击后先缩，随后才给 `[data-chat-turn-spacer]` 写 inline `height: 400px`。所以“收起后下一帧立刻只清一次 spacer”也不够，结算窗口必须持续一小段时间，直到异步布局稳定。

## 2. 修复前：真实浏览器复现

操作：加载会话 → 确认一开始贴底 → 点击过程组标题展开 → 再点一次折叠。数值单位 px。

| 时刻 | scrollTop | scrollHeight | clientHeight | followingTail | spacer |
|---|---:|---:|---:|---|---|
| 初始（贴底） | 850 | 1734 | 884 | true | 空 |
| 展开后 | 1258 | 2142 | 884 | true | 空 |
| 折叠后 `t=168ms` | 1250 | 2134 | 884 | true | `400px` |
| 折叠后 `t=1901ms` | 1250 | 2134 | 884 | true | `400px` |

结论：滚动位置确实到了当时的 `scrollHeight - clientHeight`（2134 − 884 = 1250），且 DSH 仍认为自己在跟随尾部；但那 400px 是未回收的 spacer，于是输入框上方留出一整块空白。用“多写一次 `scrollTop = scrollHeight`”无法解决。

## 3. 修复后：真实浏览器复测

`0.2.0` 的 `src/client/fold-fix.js` 同时匹配 `[data-disclosure-row], button[aria-expanded]`，收起后在最多 1 秒的结算窗口内逐动画帧复查延迟写入的 spacer，并保留用户已滚动/输入/点击别处就退出的约束。

| 时刻 | scrollTop | scrollHeight | followingTail | spacer |
|---|---:|---:|---|---|
| 展开后 | 1258 | 2142 | true | 空 |
| 收起 `t=168ms` | 1250 | 2134 | true | `400px` |
| 收起 `t=223ms` | 850 | 1734 | true | 空 |
| 收起 `t=1901ms` | 850 | 1734 | true | 空 |

修复后状态回到初始贴底几何；到 `t=1901ms` 仍保持。对照：孤立 JSDOM 回归覆盖了过程组 `aria-expanded` 按钮、折叠后延迟若干帧才写 spacer 的情况，以及非跟随、滚轮取消、键盘、turning off / dispose 等反例。

## 4. 工作区切换卡顿：已定位，但尚未修复

在同一个隔离副本的真实页面上，点击工作区选择器并切换，使用 `requestAnimationFrame` 间隔与 `PerformanceObserver('longtask')` 记录：

- **稳定复现**：多次常规切换都出现约 **50–70ms 的单帧卡顿**；`longtask` 多在点击后约 60–70ms 开始，持续约 50–63ms。
- **首次冷切换**：偶发 184–240ms 的帧延迟，通常伴随一个 55–79ms 的 long task；首次还有一次性数据/组件初始化，不能与稳定切换混为一谈。
- **CPU profile**：约 2.23s 采样中大量为 idle；活跃自耗时靠前的有 `focus`（约 20ms）、匿名回调、`removeChild`（约 8ms）、`get`、`resize`、React `renderWithHooks`/`commit` 等。工作区/会话数据请求本身不是主要等待：切换到已打开过的空会话时，新会话的创建请求/server resource 在几十毫秒内返回，而主线程的 React 提交/滚动布局/focus 更突出。
- **CDP 分项指标（`Performance.getMetrics`，连续 6 次切换，`ws-cdp-metrics.mjs`）**：首次切换的 task 194ms、script 70ms、recalc style 47ms、layout 8ms；之后 5 次 task 约为 121–145ms、script 50–65ms、recalc style 31–33ms、layout 4–8ms，对应帧间隔 55–64ms（首次 209ms）。这段采样中 JS 与样式重算都是大项，而不是单一“网络加载慢”；因此仅加动画开关或给容器加 CSS containment 都不能稳定消掉它。
- 关键路径（读取当前 DSH 客户端源码）：工作区选择 → `openWorkspace` → `connectBlank` → 会话/面板状态更新 → `ChatView` 与侧栏树提交。完全绕开宿主 React 提交不是公开插件槽位能安全做到的。

尝试过的方案（都只在本地研究脚本里，不随插件发布）：

| 尝试 | 结果 | 处置 |
|---|---|---|
| 给主面板/侧栏/中心列/动画容器加 CSS `contain` | 6 轮实测，各变体仍 ~50–77ms；相对 baseline 无稳定收益 | 放弃，不合入 |
| 重复新上下文对照 `contain`（`ws-contain-verify.out`） | baseline 首轮 187ms、重测 75ms；contain 首轮 72/75/73/69ms；稳态各轮都约 53–72ms。首轮差异不稳定，不能归因于方案 | 放弃，不合入 |
| 点击后延迟 `focus()` | 只捕获到 BUTTON 聚焦，baseline/defer 都 ~50–63ms | 放弃，不合入 |
| 点击捕获阶段将主面板置 `content-visibility:hidden`，下帧恢复 | 多数 ~53–72ms，部分轮次反而更慢；还遮住了面板内菜单位置 | 放弃，不合入 |

**状态：r-8 的工作区切换卡顿未解决。** 0.2.0 没有增加一个宣称已修复该问题的开关。进一步需要 DSH 上游的渲染调度/组件级优化；本插件不能通过遮罩、刷新或全局计时器改写把这一帧做“没看见”。

## 5. 证据边界

- 隔离副本真实浏览器实测验证了：过程组折叠留白修复的行为、几何与持久性。**未验证**：原窗口当前进程是否已重载新 bundle（本机插件是 link 安装，需要重新启用/重载）、长时间真实使用是否还有其它折叠残留、真实缩放的长程视觉回归、整机 FPS 曲线。
- JSDOM 单元测试、隔离副本实测、原窗口人工复测是三种证据，不互相替代。请用户在更新/重载后按第 2 节流程复测。
- 工作区切换实验是采样统计，不是对所有机器、会话大小和插件的普适结论；失败方案也不是“已被证明绝无可能”，只是没有达到可发布的标准。
