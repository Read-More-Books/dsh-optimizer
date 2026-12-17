# dsh-optimizer 0.3.0 实测记录

日期：2026-12-17。运行对象：本机 DSH `0.3.0-rc.3` Web 客户端；测试使用**隔离的 profile/home 副本 + 独立 DSH Web（`127.0.0.1:49400`）**，Playwright + 本机 Edge，1440×960。原 DSH 窗口的数据没有被测试修改。

## 1. 0.3.0 改了什么

- 新增默认开启的 `rpcShare`：在浏览器 `window.fetch` 外层合并同一页面里的只读目录 RPC。通过 `rpcId` 重放回复，按各调用者的 `AbortSignal` 立即拒绝被取消的等待者，同时不让单个调用者取消其他等待者共享的网络请求。
- 只对同源 `POST /api/<method>`、JSON `client-request` 信封、方法名与 URL 一致的请求生效。静态清单复用上限 5 分钟；`credentials/describe` 只合并 800ms 突发；参数参与键；非 2xx/非 JSON 不缓存；写入、同步、会话、账号与未知方法原样透传。
- **删除**了此前的 `liteRender`（给聊天流加 `content-visibility: auto` 的“省渲染”候选）。原因见下节负结果。
- 折叠修复、缩放与诊断沿用 0.2.0；`npm run check` 在 0.3.0 包上通过 **36/36** 测试并重新生成 `dist/client.js`（约 72kB）。

## 2. 负结果：liteRender 与 DSH 自身窗口化冲突

在真实会话同一滚动位置，对 `rpcShare` 开/关不参与、仅比较 `liteRender` 的 DOM：

| 状态 | `<html>` 标记 | 前 20 条 `[data-chat-flow-key]` | 滚动几何 |
|---|---|---|---|
| liteRender 开（实验版本） | `data-dsh-optimizer-lite-render` | `content-visibility: auto`，离屏项仍 `h=96` | `scrollHeight=1758, scrollTop=874` |
| liteRender 关（原版行为） | 无该标记 | 窗口外 `content-visibility: hidden, h=0` | `scrollHeight=1734, scrollTop=850` |

DSH `0.3.0-rc.3` 已经用 `content-visibility: hidden` 做聊天流窗口化。插件的规则把隐藏项覆盖为 `auto`，加上 `contain-intrinsic-size` 造成额外 96px 占位、`scrollHeight` 多 24px，并改变原有窗口化行为——不是无障碍的性能提升。**已在 0.3.0 删除该功能、开关和本地化文案**，旧 localStorage 字段会被设置校验丢弃。此实验不能算作 0.3.0 的功能。

## 3. RPC 共享：同条件 A/B 结果

脚本：`.research/load-bench.mjs 3 > .research/load-bench.out`。每轮按 on/off 与 off/on 交替，共 3 个配对、6 次独立 browser context；每个 context 从空缓存启动，只把 `dsh-optimizer:v1:settings` 的 `rpcShare` 设为 true/false。两臂执行**同一个用户动作**：先打开工作区选择器切到 dsh-codrive 归一化起点，再选 dsh-optimizer；随后在同一 context、同工作区执行一次 `page.reload()`。请求计数仅统计 `/api/` 下 10 个静态/突发只读目录方法（不是全部网络请求）。`switchReady` 为点击菜单项到会话标题可见；`reloadReady` 为调用 `reload()` 到工作区选择器可见；long task 来自页面内 `PerformanceObserver('longtask')`。这是短时 bench，不是统计功效充分的性能证明。

| 指标（3 次） | rpcShare 开 | rpcShare 关 | 观察 |
|---|---:|---:|---|
| 重载时只读目录请求数 | **12 / 12 / 12** | **23 / 23 / 23** | 开：−47.8%；3 对全部一致 |
| 重载时 `models/catalog` | 1 / 1 / 1 | 5 / 5 / 5 | 去重 |
| 重载时 `agentPresets/list` | 1 / 1 / 1 | 4 / 4 / 4 | 去重 |
| 重载时 `web/listProviders` | 1 / 1 / 1 | 3 / 3 / 3 | 去重 |
| 重载时 `credentials/describe` | 3 / 3 / 3 | 5 / 5 / 5 | 短窗口合并 |
| 工作区切换时只读目录请求数 | **2 / 2 / 2** | **3 / 3 / 3** | 开：少一次 `agentPresets/list` |
| 切换后的 long task | `[55], [52], [54]` ms | `[53], [53], [56]` ms | 没有稳定改善 |
| `switchReady` | 152 / 153 / 146 ms | 157 / 150 / 152 ms | 中位均 152ms；噪声 |
| `reloadReady` | 872 / 811 / 842 ms | 810 / 813 / 833 ms | 开的中位 842ms，反而慢约 29ms（单次样本噪声级） |
| Navigation DCL | 116 / 98 / 112 ms | 98 / 98 / 113 ms | 无稳定改善 |
| Navigation load 事件 | 783 / 725 / 758 ms | 719 / 727 / 748 ms | 无稳定改善 |

**结论：** `rpcShare` 确实在真实页面大幅减少了重复只读目录请求的数量（重载约 −48%，切换 3→2），且逐调用取消与 `rpcId` 重放工作正常、页面 error 为空。但只读目录请求在本机回环服务上非常快，**并未把重载、工作区切换或长任务缩短一倍**。0.3.0 不宣称“所有操作至少 1 倍加速”，也不宣称已解决工作区切换卡顿。RPC 共享是经测量的少做重复工作，是否在远程/高延迟 Host 上有更大时间收益需要相应环境另测。

另外的清理后探针（`.research/rpc-after.mjs > .research/rpc-after-v3.out`）读到：默认 `window.fetch` 为 `wrappedFetch`、无 `lite-render` 标记；一次默认页面加载的目录请求计数 13（`credentials/describe=4`，其余九项各 1），切至 Inotia4 仅 `commands/list` 与 `skills/list` 各 1 次；关掉开关重载为 23 次。该探针的 ON/OFF 序号与切换工作区不用于上面的严格配对 A/B，只作为功能存在的旁证。

## 4. 工作区切换：仍未解决

此前（0.2.0 阶段及本轮）在同一隔离环境对左侧工作区组与顶部工作区选择器做了测量与源码追踪：

- 真实选择器切换：首次约 131ms 会话标题 ready，存在 59ms 长任务；后续稳定切换约 145–180ms ready，约 52–56ms long task，JS 约 50–65ms、样式重算约 31–33ms。不是单个网络请求导致；CPU profile 指向 React 提交、DOM 删除/重建、样式计算与焦点移动。
- 已试且**未合入**的候选：CSS `contain`（没有稳定收益）；延迟 focus（焦点调用不在热路径/收益不稳）；切换时临时 `content-visibility:hidden` 或隐藏主面板（部分轮次更慢，有时还遮住菜单位置）；减少动效/no-anim（无稳定收益）；下一帧才提交选中态（无稳定收益）。这些实验不构成本版功能。
- 选择器切换路径会恢复/重建工作区选中态 → 重拉/重渲染工作区与会话列表 → 切换当前会话视图并移动焦点。要得到阶跃式提速，需在 DSH 上游的 React 渲染边界、组件 key/列表重建或状态调度层改造；只靠后来注入的客户端插件做遮罩、延迟或重写定时器，没有找到不改变功能又稳定的提速点。
- 顶部工作区选择器只是“选择目标工作区”；用户若指的是**点击左侧工作区组展开/收起**，本轮也做了组 toggle 的 5 次对照：约 17–22ms，无 2x 优化空间（该测量与未验证范围在 0.2.0 记录中也有说明）。

**因此工作区切换卡顿在 0.3.0 仍未解决。** 0.2.0 实测记录保留了详细工作区切换初测与负结果；0.3.0 的新增仅 RPC 请求共享。没有把回归性/无效的开关合入。

## 5. 如何复现与如何撤回

- 构建与测试：`npm run check`（36/36，生成约 72kB）。
- 真实浏览器：用隔离 profile 副本通过本地 DSH Web 打开同一会话，运行 `.research/load-bench.mjs 3`。这些 `.research` 脚本是验证工具，不属于 npm 发布产物。
- 撤回：在 **设置 → dsh-optimizer** 关闭「合并只读目录请求」，或禁用/卸载 `dsh-optimizer`。插件会清空内存中的小表、还原 `window.fetch`；非跟随的会话状态不会被改写。
- 只读清单最长 5 分钟的复用是本版的已知折中。若依赖安装/技能修改立即可见，关闭该开关即可；未实现写入后的自动失效广播。
