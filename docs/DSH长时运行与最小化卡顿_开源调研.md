# DSH 长时运行 / 最小化后卡顿：开源做法与可实施建议

日期：2026-12-19。调研时插件版本：dsh-optimizer 0.6.1。宿主：DSH `0.3.0-rc.3` 桌面端。**后记：当天随后的实测否定了下方建议 1 的普通刷新；0.7.0 没有发布“重载界面”，改为默认开启建议 3 的懒挂载。结果见同目录 0.7.0 实测记录。**

> 这是调研和方案建议，不是对本机某一次卡顿的确诊。下面引用项目的数字均为项目作者自测或 issue 报告，未在这里独立复跑。它们大多很小、很新，不能因为 README 写得确定就当成稳定依赖。

## 一、先把“变慢”拆成三个问题

### 1. 长会话、长时运行：常驻内存越积越多

- DSH 0.3 的聊天流仍会把已加载的事件映射成真实 DOM；官方讨论 [#4900](https://github.com/deepseek-ai/deepseek-harness/discussions/4900) 记录了旧版 web 端全量渲染、渲染进程随会话增长、刷新后 RSS 下降而服务端内存稳定的完整对照。我们自己的 0.3.0-rc.3 源码检查和 0.6.0 实测也看到同一类问题：一次打开长会话会同时增加约 2.2 万个 DOM 节点并产生约 0.9–1.2 秒长任务。0.6.0 的“折叠步骤组按需挂载”能把首次打开从约 2 秒降到 1.4 秒、长任务约减半，但并未消灭剩余半秒卡顿，而且默认关闭。
- 宿主侧还有另一条内存线：会话历史、工具结果、派生投影和缓存可能整段常驻。官方讨论 [#13334](https://github.com/deepseek-ai/deepseek-harness/discussions/13334) 收集了长日志打开慢、宿主堆 ~4 GB 上限和运行数十小时后 OOM 的报告；它引用的 [dsh-session-reaper](https://github.com/NothingToSay0031/dsh-plugins/tree/master/dsh-session-reaper) 已把“历史留在磁盘、按需回读、热尾有界”做成很激进的插件方案。
- 因此“跑久了卡”不一定只是 React 或 GC：渲染进程 DOM/JS 堆和 Electron 宿主堆是两本账，需要分别看。一次只读快照里，本机 DeepSeek Harness 进程组的单个 renderer 约 0.51 GB 工作集、GPU 约 0.21 GB，另一个进程约 1.19 GB；这只是瞬时值，但说明宿主侧值得专门观测。

### 2. 最小化一段时间再恢复：后台积累与恢复时的集中处理

- Electron 主窗口默认启用后台节流；最小化时 `requestAnimationFrame` 基本停走，定时器按 Chromium 策略降频。DSH 的会话服务里也专门有“页面隐藏时用 `setTimeout(0)` 代替等下一帧”的 `nextPaint()` 逻辑。后台继续收到的流式更新、被推迟的动画、观察器回调，可能在恢复可见时一起补做，形成一次长任务。
- 官方较老版本的讨论 [#1316](https://github.com/deepseek-ai/deepseek-harness/discussions/1316) 给出过一个直接的“后台输出拖慢前台交互”证据：事件 mux 把每个 token 都广播给浏览器，无按会话订阅过滤、无合并背压；[#1262](https://github.com/deepseek-ai/deepseek-harness/discussions/1262) 则是 FrameQueue 在恢复/重连后放大成 100% CPU 的事件环。这些是旧版本报告，不能直接当成 0.3.0-rc.3 仍有的 bug，但机制值得按当前版本重测。
- 第三方 DSH NEXT 桌面的 issue [#1618](https://github.com/anywhere-labs/dsh-desktop/issues/1618) 还记录了“窗口在后台无操作时 renderer 与 GPU 各占 20–27% 单核”。它属于第三方桌面分支且装在 0.2.2 运行时上，只适合作旁证：后台低占用也要量，不能只看最小化期间不卡。

### 3. 其他插件或缓存增长

统计、记忆、长上下文、HMR、轮询类插件可能把 `$DSH_HOME/storages/` 写成数万小文件或持续扫描。官方和社区的体检类项目都建议先分进程、分会话对照，再决定是软刷新、冷归档还是处理插件；不要凭截图就归因到某一个插件。

## 二、值得读的开源项目

| 项目 | 针对的环节与可借鉴点 | 主要代价 / 不推荐直接做的部分 | 判断 |
| --- | --- | --- | --- |
| [TsubasaKotori/dsh-qingzhou](https://github.com/TsubasaKotori/dsh-qingzhou)（轻舟，MIT） | 明确支持 DSH 0.3 线；只读体检、手动软刷新、可逆冷归档；隐藏 45 秒后停掉自己的观察器和定时器并清资源计时；每个渲染优化都可单独关闭、熔断、恢复 | 优化面很多，包含 `content-visibility` 行级离屏、降低首页窗口到 120 条等实验项；DOM 依赖会随 DSH 升级失效。我读了它 `lib/client.js` 的 visibility 处理：停的是它自己的 DOM 采样器和观察器，不会让 DSH 核心定时器或后台事件停下。项目体量/质量尚未独立复核 | **最值得读源码的第一名**。优先借鉴“按需清扫 + 明确恢复 + 可回滚开关”；不要整包装上方方面面的实验项 |
| [AlLHHH/dsh-perf-boost](https://github.com/AlLHHH/dsh-perf-boost)（MIT） | 直接针对久用/后台：窗口不可见不排帧、后台暂停 `setInterval`、空闲降帧、会话列表节流、长对话 CSS 离屏；文档把视觉副作用说得很清楚 | README 的验证环境停在 DSH 0.2.1-rc.3；它接管全局 `requestAnimationFrame` / `setInterval`，会影响所有插件（可能把轮询攒到恢复后一次跳变）。与我之前测试过的 `content-visibility`/liteRender 方向相同，但 DSH 0.3 上不一定有同样收益；我们 0.3 的尝试出现过不稳定。 | **借设计、不整包套用**。全页 Timer 接管风险最大；只对插件自己的任务做隐藏暂停更可控 |
| [NothingToSay0031/dsh-plugins / dsh-session-reaper](https://github.com/NothingToSay0031/dsh-plugins/tree/master/dsh-session-reaper)（MIT） | 如果主因是 Host 堆/长日志，它在根因层做有界常驻：懒读回、软预算、增量记账、压力驱逐；0.13 的文档写到在 Desktop 0.3.0-rc.3 验证 | 需要改写日志后端/会话数据对象和缓存，属于极重补丁；作者也明确是“绕法不是根治”，快照/缓存/压缩峰值有保护边界。仅适用于确实发生宿主 OOM/常驻暴涨的会话 | **若测到宿主堆主导，再看/再合作**。不建议我们先复制这种复杂度 |
| [unifilitence/dsh-light-guard](https://github.com/unifilitence/dsh-light-guard)（MIT） | 较早的零常驻轮询、会话冷归档、侧栏瘦身、体检、快照差异；把“别用另一个 rAF 轮询修复卡顿”讲得对 | README 面向 DSH 0.2.x；旧路径会裁 `SessionEventStream` 首页、content-visibility；与 0.3 的适配不是主线，后代 dsh-qingzhou 已重构。只宜看设计/历史 | 当前 0.3 不优先安装；适合查“归档只移不删、活跃保护、体检优先” |
| [awaYFawa/dsh-fastboot](https://github.com/awaYFawa/dsh-fastboot)（MIT） | 冷启动而非久用：等长 ASAR 补丁、V8 字节码磁盘缓存、插件 MCP 延迟初始化和主窗口并行；备份/哈希/无损还原做得细 | 直接改安装包，一旦 DSH 升级/版本不匹配就需要还原/重做；收益数据来自作者 26 插件的环境。不能解决历史 DOM、后台事件和宿主会话内存 | **不作为当前卡顿的解**；若另行发现启动/插件冷读是瓶颈，可单独评估其备份与回滚工程 |
| [dsh-lightweight-mode](https://www.npmjs.com/package/dsh-lightweight-mode)（npm 0.1.4，仓库/许可在包元数据中未给出） | 与“最小化”最贴：关窗到托盘、延迟后用 Windows `EmptyWorkingSet`、POSIX `SIGSTOP` 处理渲染进程，并在托盘恢复；说明确有此需求 | `engines.dsh >=0.2.0-rc.2 <0.3.0-0`，不覆盖当前 0.3；清工作集只是把页换出，恢复可能更慢；暂停进程/杀内存存在首帧和任务恢复风险；未看到源仓库/许可，不能抄代码 | **只作风险反例和验证方向**。不要在当前 DSH 启用或照搬 |

补充但优先级更低：[dsh-lag-guard](https://github.com/456erddgr/dsh-lag-guard)（把历史窗口硬收到 120 条，省内存但改变历史视图边界）、[FirsryFan/dsh-perf-suite](https://github.com/FirsryFan/dsh-perf-suite)（流合并、历史裁剪、压缩、预载等大而全）、[juanweimao/dsh-long-session](https://github.com/juanweimao/dsh-long-session)（长会话堆/ASAR 补丁，适合查思路）、[mengyihh233/dsh-optimizer](https://github.com/mengyihh233/dsh-optimizer)（history 分页补丁与体检，维护时间和作者侧重需再核实）。

## 三、给 dsh-optimizer 的落地顺序

1. **~~先加一个“可看得见”的低风险恢复手段（P0，可先做）~~（已实测否定，未发布）**：候选实现确实只重载渲染页面、不重启 Host，但 DSH 的 `dsh.sessions.current` 会让刷新后直接重建同一长会话：24,659 → 24,670 个 DOM，堆未降；用自带“新建会话”降到 1,765 是 DSH 原生效果，刷新没有额外收益。删除内部会话键会跳到别的工作区，不采用。因此 0.7.0 撤回这一项，不提供无效按钮。
2. **自己的后台任务先进入“安静模式”（P1，低-中风险）**：统一暂停我们的 rAF、观察器和诊断采样，隐藏/失焦超过约 30–45 秒深度停；恢复时不要补跑全部过期 tick，只刷新一次关键 UI。我们在 0.6.1 只有个别模块做了 visibility 处理，可把它收成一个公共生命周期（不是接管全页 `setInterval`，也不会假装能暂停 DSH 核心）。这项是防止自己成为负担，需要单独测插件自耗，不能宣称解决核心卡顿。
3. **把已有按需挂载设为默认开启（已落地于 0.7.0）**：0.6.0 已证明折叠旧的步骤组可明显减少节点，0.7.0 在真实隔离 DSH 的新上下文验证了默认开启（2,083 节点）、关闭后刷新恢复原挂载（24,670 节点）、已有显式选择保留。它只覆盖折叠组，不覆盖全部历史、已经展开的组、图片/代码高亮和侧栏会话；不是彻底修复。CSS 离屏（qingzhou/perf-boost 的 `content-visibility`）先不要叠上来：我们已在 0.3 上试过并因不稳定撤下。
4. **后台积压而不是先把内存换出（P1，必须按当前版本复测）**：若恢复瞬间卡顿，用当前 0.3 测“前台空闲 vs 后台其它会话仍在输出 vs 最小化”三组，检查 events.mux 帧率、每帧载荷、每秒 React render、Long Task 与恢复后第一帧。若存在无过滤/无合批，应把建议提给 DSH：按活跃会话订阅过滤、token 批量（例如 50–100 ms 一帧）、队列有界和背压。插件侧只宜做活动会话隔离/延迟渲染的小型适配，不能直接修改服务器广播语义。
5. **Host 内存治理另立项（P2，高风险）**：如果反复看到 DSH Host 堆随历史变大、OOM 或开启很老的会话前内存持续上涨，再评估 dsh-session-reaper 或上游“历史保留磁盘、按需读回、有界缓存”。这不是 dsh-optimizer 一个 UI 设置能安全解决的。

## 四、先量一次，避免把三类问题混成“加个开关”

- 固定 30–60 秒采样 DeepSeek Harness 各进程的工作集/私有内存/CPU（只读），标明 renderer、GPU、Host。
- 在设置里打开本地诊断，分别记录：新会话、当前长会话、运行 2 小时后；正常可见、最小化 10 分钟、恢复后的第一个 5 秒里：FPS/p95、Long Task 总/最长、DOM 节点数、JS 堆、慢交互、LoAF；若恢复后才出现长任务，优先查后台事件/动画补帧。
- A/B 逐个试：先只启用懒挂载；再试自己的静默；最后才考虑 qingzhou/perf-boost 的 CSS 与 timer 方案。不要同时装多个全局 rAF/定时器补丁。
- 目前**没有**一个经独立验证、适用于 DSH 0.3、装上就全面解决久用/最小化卡顿的现成插件。现有项目提供的价值主要是：按需卸载历史、后台不排帧/不空转、先量后治；普通软刷新在本机 DSH0.3 已实测无效，不把它算作恢复手段。已落地的是默认开启的折叠组懒挂载；自己的后台静默与恢复首帧仍待下一步实测，宿主级补丁留给上游或专门的重量级项目。

## 参考原始资料

- 官方讨论：[#4900 全量 ChatView 与渲染内存](https://github.com/deepseek-ai/deepseek-harness/discussions/4900)、[#13334 历史载荷与 OOM](https://github.com/deepseek-ai/deepseek-harness/discussions/13334)、[#1316 mux 无过滤/背压](https://github.com/deepseek-ai/deepseek-harness/discussions/1316)、[#1262 FrameQueue 恢复/重连后的 CPU 环](https://github.com/deepseek-ai/deepseek-harness/discussions/1262)
- 背景旁证：[anywhere-labs/dsh-desktop #1618 后台 CPU](https://github.com/anywhere-labs/dsh-desktop/issues/1618)（第三方桌面分支）
- 开源项目：[dsh-qingzhou](https://github.com/TsubasaKotori/dsh-qingzhou)、[dsh-perf-boost](https://github.com/AlLHHH/dsh-perf-boost)、[dsh-session-reaper](https://github.com/NothingToSay0031/dsh-plugins/tree/master/dsh-session-reaper)、[dsh-light-guard](https://github.com/unifilitence/dsh-light-guard)、[dsh-fastboot](https://github.com/awaYFawa/dsh-fastboot)、[dsh-lightweight-mode on npm](https://www.npmjs.com/package/dsh-lightweight-mode)
