# dsh-optimizer 0.5.0 实测记录

日期：2026-12-18。宿主：Windows 本机 DSH `0.3.0-rc.3`；独立 profile `optimizer-test` 与隔离 `DSH_HOME`。真实浏览器为 Edge + Playwright（1440×960、`zh-CN`，无头）。本记录对应已批准方案的第一批：侧栏更新状态 + 本地诊断升级。它没有把诊断结果冒充成加速成果。

## 自动化检查

`npm run check`：esbuild 生成 `dist/client.js`（121,464 字节）后运行 `node --test tests/*.test.mjs`。

- **54 / 54 通过，0 失败**（约 1.2 秒）。
- 分布：折叠 12、缩放/采样基础 10、只读请求共享 9、设置存储 5、自动更新 12、共享更新状态 4、诊断采样与导出 2。
- 新增的 6 例覆盖：两个订阅者共享一次 in-flight 刷新；自动/间隔/手动操作串行化并发布状态；页面隐藏停止轮询、恢复可见立即刷新且不重叠；停止后清理监听与订阅；性能条目按场景归一化并限制数量；报告只含白名单数值且不泄密。
- 只在真实动态 DOM 中出现的问题（Esc 关闭、折叠轨道布局、Lexical 真实 input 事件）由下方浏览器检查覆盖，不把 JSDOM 单测当作等价证明。

## 侧栏更新入口

最终 0.5.0 构建（先用 0.4.0 源构建过同批代码来调试，随后升到 0.5.0 并重新构建、复跑）：

- 展开侧栏时，底部“更新”按钮位于账号入口上方；状态“已是最新版本”时按钮显示该文案；`aria-label="更新：已是最新版本"`。实测盒 `x=8, y≈853.66, 119×48.34`，在 1440×960 视口内，不遮挡设置/账号入口。
- 点开弹层后显示“软件更新”、当前版本 `v0.5.0`、状态、自动检查开关、间隔选项、立即检查按钮、下次/上次检查时间与 GitHub 链接；弹层 `x=14, y≈621.4, 326×268.6`，完整在视口内。按 Esc 后弹层关闭，焦点回到触发按钮。
- 改间隔为 30 分钟，界面和 `POST /dsh-optimizer/api/update/prefs` 返回均为 30；关自动更新后开关 `aria-checked=false`、间隔下拉禁用、宿主偏好 `autoUpdate:false`、侧栏摘要“自动检查已关闭”；再打开后恢复 true，`nextCheckAt` 成为有效未来时间。
- 点击“立即检查并更新”后真实请求完成：最终 `status:"up-to-date"`、`busy:false`、`error:null`、`checkedAt` 前进、重新排好 `nextCheckAt`，按钮从“正在检查…”恢复。
- 折叠侧栏后，入口类为 `dso-side-update is-rail`，文字缩为图标，`aria-label` 保留状态，盒 `36×36`；点开弹层仍可用。
- 调到“设置 → dsh-optimizer”标题显示 `v0.5.0`；诊断开关初始 false；启用后出现实时 HUD、FPS/帧间隔/长任务/堆/DOM/启动基线/分场景/Event Timing/LoAF/导出按钮。整个首次界面流页面错误为 `[]`。
- 本页主界面流结束用 API 恢复 `autoUpdate:true`、`intervalMinutes:360`。

测试时 `main` 尚未发布 0.5.0，远端清单仍是 0.4.0；状态机把它视为“没有可安装的更高版本”，不降级，且提示改用当前 `v0.5.0` 表述，而不是拿远端较旧的 0.4.0 当成本机版本。发布后远端清单应为 0.5.0。

## 分场景诊断与脱敏导出

用第二个全新浏览器上下文（诊断开启、真实键盘与鼠标事件、长历史会话）：

1. 打开 DSH 历史会话（打开时宿主已有 `/api/changes.summary` 404，不属本插件；检查到的坏请求里没有 `/dsh-optimizer/`），在 Lexical 编辑器中用真实按键输入 15 次字符。`locator.fill()` 在该编辑器只触发 beforeinput/keydown、不产生 input，不能拿来验证键盘到下一帧的延迟；这是测试方法注记，不是插件失败。
2. 切换工作区行、点一个旧会话、在长会话滚动 4 段，再回设置页查看分场景样本并下载报告。最终一次报告实测（单机、非严格 A/B，数值随会话/运行波动）：

| 项目 | 实测（最终一次） |
|---|---|
| 实时概况 | FPS 46，p95 帧间隔 16.8 ms，最慢帧 517.3 ms；长任务 6 个、共 1192 ms；DOM 8367；JS 堆 84.4 MB |
| 启动基线 | DOM 就绪 130 ms；FCP/load 在此加载时机未提供，显示 null；已观测资源 11 |
| 工作区行切换 | 1 次，p95/worst 37.4 ms |
| 会话行切换 | 1 次，p95/worst 269.2 ms |
| 长文本输入 | 15 次，p95/worst 31.1 ms，mean 22.2 ms |
| 连续滚动 | 4 段，36 FPS，帧间隔 p95 33.4 ms，最慢 517.3 ms |
| Event Timing（≥16 ms 的慢交互） | 27 次，p95 240 ms，最慢 496 ms，mean 60.1 ms |
| Long Animation Frames | 12 个，总时长 2526.9 ms，阻塞 924.8 ms，最慢 672.2 ms |

这说明采样确实能抓到会话语境里的重交互/长帧，并给出比“感觉卡”更可比较的基线。不同运行的绝对数值会变；它不证明卡顿由哪个插件引起，也没有证明任何加速倍数。

- 导出文件名由浏览器触发，内容 schema 为 `dsh-optimizer/diagnostics@1`；tool version 为 `0.5.0`；视口 1440×960、DPR 1；每场景上限 360；Event Timing 阈值 16 ms。报告含 `sampling`、`capabilities`、`startup`、`live`、`eventTiming`、`longAnimationFrames`、`scenarios`，没有原始 DOM、事件对象或输入文本。
- 测试同时断言报告不含输入探针字符串、当前会话标题、`session-`/`workspace:` 标识符、URL 或 Cookie；`REPORT_PRIVACY_FIELDS_CLEAN true`。导出是本机下载，没有上传代码路径。页面 `PAGE_ERRORS []`；控制台仅有宿主自己的上述三个 404。

## 未覆盖 / 边界

- 本轮**没有实现新的加速特性**：工作区切换、会话切换、滚动的主线程耗时优化仍在后续 P2 调查范围，不能把这里的诊断数字或侧栏 UI 说成已解决；先前关于全面至少提速一倍的诉求也未达成。
- 因升级版本只改版本号/文案，0.4.0 → 0.5.0 没有再次重复完整的下载替换沙箱演示；下载/校验/备份/回滚/重载路径由未改动的自动更新代码和 12 条测试覆盖，0.4.0 有真实更新记录。本轮新增的入口复用同一宿主服务，没有实现第二套更新器。
- 诊断的性能数据依赖浏览器能力：长任务、Event Timing、LoAF 各有支持检查；`performance.memory` 仅 Chromium 有。仅采当前页、仅内存；页面刷新即丢。开启采样本就需要观察这些性能条目并刷新界面，存在采样开销；数字不是长期基准，也不做逐插件归因。
- 没有测试多窗口同时打开时的长期轮询负载、复杂屏幕缩放下的像素对齐、NVDA 等读屏软件。已测键盘 Escape、焦点返回和折叠后的 aria-label；其余无障碍交互应继续回归。

## 推送后的生产复核

发布到 `Read-More-Books/dsh-optimizer` 的 `main` 后：`git ls-remote origin refs/heads/main` 与本地 `HEAD` 都指向 `5bc0a007708f58e694941e980a724758b7e182ef`。从生产 `codeload.github.com` 下载的 main 归档可被 `extractArchiveFiles` 解包，并由 `validateReleaseFiles` 验证为 0.5.0（40 个文件，包含侧栏状态模块与 0.5.0 文档）。发布后立即检查时 GitHub raw 可能仍返回缓存中的旧清单（响应 `Cache-Control: max-age=300`）；等待该缓存自然过期后，Node 的 `fetch` 返回 0.5.0，隔离 profile 的侧栏“立即检查并更新”也实测从生产地址读到 `latestVersion:"0.5.0"`、`currentVersion:"0.5.0"`、`status:"up-to-date"`。随后再次完成了自动开关、间隔、折叠轨道、设置诊断与页面无错误检查。
