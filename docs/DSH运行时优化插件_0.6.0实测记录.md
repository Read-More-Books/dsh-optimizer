# dsh-optimizer 0.6.0 实测记录：折叠成员按需挂载与插件自身开销

日期：2026-12-18。宿主：本机 DeepSeek Harness `0.3.0-rc.3` Web 客户端。浏览器：Edge 无头 + Playwright，1440×960，独立隔离 profile / 历史快照；不改动当前正在使用的会话。

## 1. 为什么做这个改动

0.5.1 的源码与 DOM 证据表明：长会话里的过程组虽然折叠，`ChatGroupSeat` 仍把全部成员挂在 DOM，只把容器设为 `hidden="until-found"`。在一个约 24,659 个元素的历史快照里，仅一个折叠过程组就含有 16,110 个隐藏元素；首次打开会话曾稳定触发约 1.18–1.24 秒长任务。

0.6.0 做的是**实验性的按需挂载**，不是虚拟化整个时间线，也没有修改 DSH 安装目录里的源码。插件在浏览器内通过公开的 `slots` 服务，在 `conversation.chat.flow` 的组件被调用时包一层：折叠过程组的成员不创建 React 元素；用户点击该组标题时才正常创建，DSH 提交隐藏后再卸载。禁用插件或关闭开关即恢复原状。

## 2. 实现

- `src/client/lazy-history.js`：在 `ctx.slots.inject('conversation.chat.flow', …)` 内取 `entriesOfSlot()`，订阅槽位版本，找到当前已挂载的 `ChatFlow` 并替换其 `component`，保留原组件引用、`children` 与 `inject`。支持普通函数、`React.memo` / `forwardRef` 对象和 `React.lazy`。
- 用一层 React context 提供 `useChatGroup` / `useGroupAction` 的包装。`useChatGroup(groupKey, selector)` 的 selector 返回值只在“启用开关、该过程组折叠中、且结果是由节点成员组成的数组”时替换为缓存 Proxy：`.map` 返回空数组，但 `members?.[0]?.key` 仍保持原值，因此 DSH 的分组、首键、turn 定位与滚动逻辑拿到的元数据不变。Proxy 用 `WeakMap` 缓存，满足 `useSyncExternalStore` 对快照稳定性的要求。
- `useGroupAction(hidden, reveal)` 先调用原 hook，再在真实元素上观察 **已经落到 DOM 的 `hidden` 属性**，而不是仅看传入的期望值。DSH 的折叠先播放 `data-chat-motion="collapse"`，在动画提交阶段才设置 `hidden="until-found"`；本插件用 `useLayoutEffect` + `MutationObserver` 等这一步完成后才把该组标记为可卸载，所以不会截断 DSH 自己的收起动画。初始无法确认状态时宁可先不挂载；展开时先出现真实元素，下一帧恢复成员。
- 开关名：**`长历史懒挂载（实验）`**，默认**关闭**。打开后会刷新界面；关闭或卸载插件会清空 context、观察器和 Proxy 缓存。只处理聊天流中的过程组，单条思考/工具节点和其它内容照旧。
- `src/client/own-cost.js` 与 `perf-monitor.js`、`fold-fix.js`、`zoom-controller.js`：诊断开启时，用 `performance.now()` 量本插件自己的同步回调耗时（诊断采样、折叠修复、缩放），通过嵌套深度避免重复计数；设置页显示“插件自身开销”。**全部在本机浏览器里计算，不调用模型或网络，不产生 token，也不向外上报。** 该读数只覆盖本插件同步回调的毫秒数，不包含 React 渲染、浏览器布局/绘制、其它插件与网络等待，也不是对所有插件做归因。

检查过的真实打包源码位于 `.research/p2-history-src/`（由已安装的 ASAR 只读提取）：`dsh-client-ui-chat/src/client/chat/ChatGroupSeat.tsx`、`ChatFlow.tsx`、`flow-motion.ts`、`searchable-hidden.ts`。其中 `ChatGroupSeat` 无条件渲染 `GroupMembers`；`useFlowHidden` 先走收起动画，随后才以 `hidden="until-found"` 提交；`useFlowTransition` 负责处理启用/停用、展开与收回。

## 3. 真实浏览器数据

### 3.1 懒挂载前 / 后

最终 v0.6.0 隔离验证，命令 `node .research/verify-lazy-ui.mjs`，输出 `.research/verify-lazy-060.out`：

| 项目 | 原版（开关默认关闭） | 开启懒挂载并重载后 |
|---|---:|---:|
| 全页 DOM 元素 | 24,659 | 2,072 |
| 会话内 DOM 元素 | 22,943 | 356 |
| 三个过程组内元素总数 | 22,629 | 42 |
| 仍有成员挂载的过程组数 | 3 | 0 |
| 聊天流文本 | 1,434 字符 | 1,434 字符（不变） |
| 滚动位置 | top 850 / height 1,734 / client 884 | 同前（不变） |

全页元素数下降 **22,587（约 91.6%）**，会话内元素从 22,943 降到 356；这是 DOM 结构变化，不是端到端提速百分比。

真实点击第一个折叠过程组（其初始化数据中 `groupHasMembers=130`）：

- 展开后全页 **2,072 → 4,779** 个元素；页面显示 28,785 字符内容（真实思考/工具记录出现）。
- 展开前 `scrollTop=850, scrollHeight=1734`；展开后 `scrollTop=1258, scrollHeight=2142`、`clientHeight=884`，底部仍贴齐输入区。
- 再次折叠后，成员数回到 **0**，全页回到 **2,072** 个元素，`scrollTop=850, scrollHeight=1734`，没有残留空占位。
- 整个流程 `PAGE_ERRORS=[]`、`CONSOLE_ERRORS=[]`，设置页显示 `dsh-optimizer | v0.6.0`。

截图：`.research/verify-lazy-collapsed.png`、`.research/verify-lazy-expanded.png`、`.research/verify-lazy-selfcost.png`。

### 3.2 首次打开长会话的耗时对照（新增，有限样本）

命令 `node .research/measure-lazy.mjs`，同一隔离服务、独立浏览器 context。先丢弃一次预热，再按 默认→懒挂载→懒挂载→默认 交替。`readyAtMs` 是从点击会话行到轮询看到聊天流出现的墙钟时间（50ms 轮询，因此有约 ±50ms 的分辨率）；长任务来自 `PerformanceObserver('longtask')`，统计范围从点击前重置的性能时间点起，至就绪后 1.2 秒。`worstEventMs` 来自 Event Timing；CLS 为 0。

| 次序 | 模式 | readyAtMs | 长任务数 | 长任务总时长 | 最长单个长任务 | worstEventMs |
|---|---|---:|---:|---:|---:|---:|
| 预热（丢弃） | 默认 | 2,282 | 3 | 1,659 | 1,334 | 560 |
| 1 | 默认 | 1,981 | 2 | 1,244 | 1,141 | 144 |
| 2 | 懒挂载 | 1,389 | 2 | 653 | 547 | 160 |
| 3 | 懒挂载 | 1,382 | 2 | 639 | 537 | 160 |
| 4 | 默认 | 1,990 | 2 | 1,244 | 1,144 | 144 |

两次默认的中位数约 **1,985.5ms** 就绪、长任务总时长 **1,244ms**、最长 **1,142.5ms**；两次懒挂载约 **1,385.5ms**、**646ms**、**542ms**。即在这组本机热缓存小样本里：就绪墙钟约 **−30%**，长任务总时长约 **−48%**，最长长任务约 **−53%**。**这不是严格基准，不能外推成所有机器、所有历史或所有操作的保证**；懒挂载下仍存在约 0.5 秒的长任务，最坏 Event Timing 也没有变好（144→160ms）。没有测长时间滚动/多会话压力，也没有对页内搜索、Ctrl+F、打印等所有浏览器行为做回归。

### 3.3 插件自身开销

最终 v0.6.0 隔离验证中开启“启用性能采样”，读取一小段时间窗口（设置页显示）：**5 次回调，合计 0.6ms，p95 0.3ms，最坏 0.3ms，约占采样时间 0.02%**。前一轮同场景是 0.5ms / p95 0.2ms / 最坏 0.2ms，说明有正常波动。这个数字只包含插件自己的同步回调；不包含其它插件、React 与浏览器工作，也不基于或消耗任何模型 token。

## 4. 自动化检查与限制

- `npm run check`：**62/62 通过**，0 失败；生成 `dist/client.js` **139,285 字节**。新增 4 个 `lazy-history` 测试（成员数组过滤、元数据保留、隐藏态策略、`memo`/`forwardRef` 包装）和 2 个插件自耗测试；原 56 个保留。
- 第一次真实浏览器接入时没有生效，原因是错误地用 `typeof entry.component === 'function'` 筛选，漏掉了 `React.memo` 对象；修正为 `isRenderableSlotComponent` 后，真实浏览器和单测都覆盖了该分支。
- **开关默认关闭。** 这是有行为取舍的实验：折叠组的成员此时不挂进 DOM，浏览器原生页内搜索、Ctrl+F 或辅助技术不能再找到/读到隐藏成员，直到展开；DSH 有可能依赖“折叠内容仍挂载”的其它行为，本次只覆盖了展开/收回、滚动贴底、设置切换与基本控制台无错误，未对全部功能做穷尽回归。旧开关、历史折叠修复、缩放、RPC 共享、自动更新与设置默认值均保持不变。
- 这不是把整个时间线虚拟化，也不会减少服务端的历史数据或模型上下文；它解决的是**已加载到浏览器里的折叠 DOM 膨胀**。首次打开仍可能受网络/数据处理/React 渲染影响，数表显示仍有残留长任务。
- 本版没有消除工作区切换卡顿；启动 `compose()` 重复、工作区切换仍属 P2 的后续调查范围，之前 0.5.1 的现有结论不变。

## 5. 复现

```bash
npm install
npm run check
node .research/verify-lazy-ui.mjs   # 需要隔离服务与同目录下 .research/lazy-verify.url；会修改测试 profile 的临时浏览器状态
node .research/measure-lazy.mjs     # 与上面共用隔离服务；只写临时性能探针，不改产品
```

最终验证的隔离服务已关闭；当前正在使用的主 GUI 没有重启。截图与原始输出保存在 `.research/`，不参与发布包。
