# dsh-optimizer 0.5.1 实测记录

日期：2026-12-18。宿主：Windows 本机 DSH `0.3.0-rc.3`；隔离 profile `optimizer-test` 与隔离 `DSH_HOME`；真实浏览器为 Edge + Playwright（无头，1440×960，`zh-CN`）。本版包含一个已交付的用户设置和三项 P2 调查。**调查没有变成新的加速功能，也没有证明卡顿已解决。**

## 1. 侧栏更新入口改为默认关闭

用户要求：“在用户名上方显示‘更新’的设置，默认关闭”。实现如下：

- `src/client/settings.js` 新增 `sidebarUpdate: false`。缺失该字段的旧 localStorage 设置、溢出或非法类型都回到 `false`；可以打开、保存并恢复默认。
- `src/client/ui.jsx` 的更新卡片新增独立开关“在用户名上方显示‘更新’”。它只控制 `/sidebar/footer.action` 里的 `SidebarUpdateEntry` 是否渲染；不会关闭自动检查，设置页的更新卡片仍可检查、改间隔与安装更新。
- 隐藏时同时关闭已经打开的弹层。重新打开后入口出现在侧栏底部、用户名和账号按钮上方；折叠到 56px 图标轨道时仍是带状态 `aria-label` 的 36×36 图标按钮。
- 该偏好是浏览器界面设置，保存在当前浏览器 localStorage 的 `dsh-optimizer:v1:settings`，不写入自动更新的宿主偏好、模型上下文或网络请求。

设置单测新增一例，覆盖新字段默认 false、旧设置缺字段仍保持旧偏好、非法值被拒绝、保存 true 与恢复默认 false。完整 `node --test` 共 **55 / 55 通过**。

真实 DSH 浏览器检查（`.research/verify-sidebar-setting.mjs`，隔离 profile）：

| 检查 | 结果 |
|---|---|
| 全新浏览器设置中 `sidebarUpdate` 初始值 | `false`；侧栏“更新”触发按钮数量 `0` |
| 打开设置开关 | 值持久化为 `true`，按钮出现；0.5.1 最终构建的设置页标题显示 `v0.5.1` |
| 刷新页面 | 开关仍为 true，更新入口仍可见，摘要为“自动更新已开启” |
| 在侧栏入口打开更新弹层 | 可打开；窗口宽度 1440×960 内未被裁切 |
| 关闭设置开关 | localStorage 中为 `false`；入口数量回到 `0`；再刷新仍隐藏 |
| 页面错误 | `[]` |

截图：`.research/verify-sidebar-setting-switch-off.png`（默认关闭、设置开关）、`.research/verify-sidebar-setting-on.png`（打开后入口可见）、`.research/verify-sidebar-setting-rail.png`（折叠轨道）、`.research/verify-sidebar-setting-default-off.png`（首次进入的设置）。这些是研究目录中的本地证据，不随发布包分发。

版本升级到 0.5.1 后重新构建并复跑：`npm run check` 55/55 通过、`dist/client.js` 122,932 字节；最终隔离浏览器设置页读到 `FRONTEND_VERSION v0.5.1`，默认“更新”入口数量仍为 0，开关、持久化、弹层与折叠轨道检查的最终输出在 `.research/verify-sidebar-setting-051.out`。

注意：用户拒绝的项是“插件自身开销的独立读数”。该设想是毫秒数值，不是模型 token；本插件不向模型注入提示或占用上下文，也没有 token 计数/上报。用户取消的“全面至少提速一倍”不再列入验收。

## 2. P2 调查：启动时 client-modules 重复组装

**方法。** 在隔离 DSH 启动时通过 `--import .research/instrument-compose.mjs` 加载一个只读观测 preload：它导入已安装的 `ClientModuleRegistry`，包住 `compose()` 并只把耗时写到 `.research/compose-trace.jsonl`，不修改 DSH 文件或行为。预热就绪 268ms，随后等 10 秒，期间没有新的 compose。

**实测。** 共调用 `compose()` **8 次**：1 次空表 + 7 次随插件到齐逐步累积的 1→57→80→87→91→95→98 个条目。各次耗时约 `0.7、0.89、2.68、13.11、4.58、4.29、4.05、4.47 ms`，合计 **34.77ms**（preload 起点约 3145ms 到 4254ms）。数据在单机一次启动；不含未预热的磁盘冷读，但足以判断本机这条路径没有秒级成本。

**源码与判断。** `<app>/@deepseek-ai/dsh-client-modules/src/index.ts` 的确会在注册/刷新事件里把脏条目批量交给 `compose()`；新 calls 在 `flush` 的微任务里合并；`compose()` 对当前完整表重新 `orderByModuleGraph` 并生成 bootstrap/client 批次与每表 combo，即使响应已有缓存也仍组装。因此重复工作是真实的，但本机只有约 35ms。把它改为 lazy accessors 只能省几十毫秒且要 patch 私有字段，普通插件不应依赖；不作为本插件的修复项。启动主要慢点不在重复 compose。

## 3. P2 调查：工作区顶部选择器切换

这里的“工作区切换”指点击顶部工作区选择器并选另一工作区，与展开左侧工作区组的树形折叠不同。用 `.research/p2-workspace-probe.mjs`，两个全新 browser context，各依次切 `dsh-optimizer → dsh-codrive → Inotia4 → ADS脚本 → dsh-optimizer → dsh-codrive`。测点击后 rAF 最大间隔与 PerformanceObserver longtask；基线含 0.5.0 插件但未开诊断。

| 轮次 | 六次切换 rAF 最大间隔 | 六次切换 longtask |
|---|---|---|
| 1 | 195（首次）、62、69、60、51、53 ms | 61、53、60、57、无、50 ms |
| 2 | 69、62、68、63、54、58 ms | 66、58、64、62、51、55 ms |

仍能看到约 50–70ms 的停顿，首切还会更高。这个量级与 0.3.0 的旧测一致：原有 React 提交/重建、样式计算与焦点路径没有变化，插件没有找到可稳定降低它的低风险切入点。旧尝试（CSS `contain`、`content-visibility`、延迟焦点、临时隐藏/复制、去动画、下一帧提交选中态）都未显示稳定收益且可能伤功能，不重新启用。结论不是“已优化”，而是需 DSH 上游改渲染边界或状态调度后才能有阶跃式收益。

## 4. P2 调查：长历史会话首次打开（本轮最强证据）

**方法。** `.research/p2-history-probe.mjs` 在三个全新 browser context 中从空白工作区点击左侧 `dsh-optimizer` 的会话“DSH运行时优化插件思路调研”，target `session:session-e1e1d2f3-8804-4e3b-a321-15c26a184a3d`。用 PerformanceObserver 收 longtask/Event Timing/layout-shift，并记录 DOM 与 flow 条目。三轮均复现，完整原始输出在 `.research/p2-history-probe.out`，截图在 `.research/p2-history-open-{0,1,2}.png`。

**实测（三轮一致）。** 点击后约 0.26s 开始出现会话区域，但约 1.81–1.86s 才一次性挂载。主线程出现单个约 **1.18–1.24 秒**的长任务（从点击计时约 0.42–0.48s 开始），另有约 0.1s 的前置任务；Event Timing 记录 17 次慢交互，最坏点击事件约 160–528ms。点击后的浏览器资源里 `/api/commands/list` 与 `/api/skills/list` 各 1 次、耗时个位毫秒；没有证据把这一秒级卡顿归因于这两个网络请求。

最终稳定态的会话 DOM：

- 全页 **24,659** 个元素，其中会话区 **22,943** 个；会话流含 **1,088 条** `data-chat-node-key` / `data-chat-group-key` 条目。
- 这 1,088 条里，按 `getBoundingClientRect` 有 **约 320 条可见、768 条隐藏/零尺寸**（隐藏项含嵌套子项，不能当作独立节点相加）。
- 最大单个隐藏结构是一个已折叠的 process 组：**16,110 个元素、`innerText` 长度 0、高度 0、`hidden=true`**。另一个 process 组 3,798 元素、另一个 2,721 元素；真正可见的一条回答约 62 元素。该 16k 元素隐藏组本身占了全页约 65% DOM 元素。

**源码解释。** 当前 DSH 的 `dsh-client-ui-chat` 中：

1. `ChatFlow.tsx` 是 `memo`，但 `entries.map` 对每个 node/group 都创建 `ChatNodeSeat` / `ChatGroupSeat`，没有虚拟列表。`TurnNavigator` 才用到 `@tanstack/react-virtual`，那只是右侧跳转轨。
2. `ChatGroupSeat.tsx` 计算 `outerHidden` 后，仍无条件渲染 `<GroupMembers>`；`GroupMembers` 又 map 全部 `ChatNodeSeat`。折叠只让 wrapper 进入 `hidden="until-found"`：`useSearchableHidden` 的源码注释写明“Apply searchable hidden state without unmounting a stable subtree”。所以浏览器可以查找并滚动揭示折叠内容，但 React 已经创建了所有 DOM。
3. 会话按页载入（`PAGE_MESSAGES = 50`，普通历史页 `maxMessages: 500`、至少 2 个 turn；跳到旧处另有 200 的选项），但**页内**所有折叠过程仍全量挂载。问题不在分页大小本身，而在展开/折叠策略没有延后挂载。

结论：这是时长、DOM 体量、单个隐藏子树和源码行为相互吻合的强证据；本轮没有在正在运行的 DSH 上热改 React 验证“去掉该子树就省多少”，因此不写成严格因果 2x 结论。可落地的上游方向是：在聊天流对包含大量隐藏过程的组做虚拟化/按需挂载，折叠时只保留可访问标题与必要占位，首次展开时再挂载成员，并保留滚动锚点。代价是会失去当前用浏览器 Ctrl+F 搜索折叠内容的能力；若必须保留，需要另做搜索索引/自定义查找，不能靠 CSS 得到同样收益。**该改法属于 DSH 内核或上游补丁，不属于本插件可安全提交的运行时优化；本版未改 DSH。**

## 5. 边界与未完成

- 本轮只是把 P2 的“哪里慢”推进到可复现证据：启动重复组装不是主因；顶部工作区切换约 50–70ms 且未修；长历史首次打开约 1.2s，根因高度指向折叠后仍全量挂载的大量隐藏过程 DOM，尚未在上游实施修复。
- 所有数字是单机短时研究结果，未做统计功效充分的 A/B，也未做 CPU profile 的 React commit 分解；不能外推到所有历史或所有机器。
- 0.5.0 是已回滚点；0.5.1 只增加默认关闭的设置及调查文档，不改变旧的折叠、缩放、RPC 共享和自动更新行为。原有折叠留白/工作区切换等未解决项仍如实保留。
