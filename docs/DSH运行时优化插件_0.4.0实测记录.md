# dsh-optimizer 0.4.0 自动更新实测记录

日期：2026-12-18。宿主：Windows 本机 DSH `0.3.0-rc.3`，独立测试 profile 与隔离 `DSH_HOME`；真实浏览器为 Edge + Playwright（1440×960）。主要过程用本地 HTTP 源模拟 GitHub，以快速重置重复；**推送后也从真实 GitHub 下载并完成了同一升级**，见下方生产实测。

## 设置页与持久化

- 自动更新默认开启，选项为 30/60/180/360/720/1440 分钟。首轮启动在约 20 秒后检查；之后两次检查之间按保存的间隔等待，重启不会把间隔清零。离线尝试也记入间隔，避免循环重试。
- 真浏览器中关闭开关后下拉框禁用并显示“自动检查已关闭”，重新打开恢复；修改间隔立即成功写回。<DSH_HOME>/dsh-optimizer/update.json 保存 `autoUpdate`、`intervalMinutes`、`lastCheckAt`、`lastInstalled`。浏览器 localStorage 仍只保存界面偏好。
- 手动检查时的首版存在一个返回时机错误：检查任务清理前就取了快照，导致成功响应仍显示 `busy:true`、`nextCheckAt:null`。现在定时器重新排好后再生成响应；真实点击后返回 `busy:false` 与有效的下次检查时间。自动更新只会安装严格高于当前版本的版本。

## 从 0.3.9 沙箱真实更新到 0.4.0

测试沙箱 `.research/update-sandbox-e2e` 是以本项目当前文件构造的独立副本：把版本标成 `0.3.9`，只在沙箱把更新清单/归档 URL 指向本地 HTTP 源后重新构建；主工作区、主 DSH 配置和会话不受影响。

1. 独立 DSH profile 以 `link:` 指向沙箱，启动版本 0.3.9。打开 **设置 → dsh-optimizer**，点击“立即检查并更新”。
2. 更新器请求本地清单（声明 0.4.0），比较版本并下载归档；校验包名、版本、必需入口、归档体积/文件类型/路径后在内存中解包。
3. 写入前把原文件备份到 `<DSH_HOME>/dsh-optimizer/backups/0.4.0-.../`；逐文件替换沙箱；保存 `lastInstalled` 与 `lastCheckAt`。约 0.6 秒后调用 DSH 插件管理器的 `setPluginEnabled(entryId, true)`。
4. 点击后约 1.5 秒，同一服务的 status API 已给出 `currentVersion: "0.4.0"`、`status: "updated"`、`busy:false`、正确的新 `nextCheckAt`，不再停留在 0.3.9。又等待约 9.6 秒，原标签页的设置页标题和更新卡片都显示 **v0.4.0 / 已更新到 v0.4.0**；期间没有整页导航事件，浏览器没有 `pageerror` 或控制台 error。
5. 磁盘 package.json 已是 0.4.0，`update.json` 的 `lastInstalled.version` 是 0.4.0，备份目录存在。重新打开页面仍显示 0.4.0；服务端此时返回 `latestVersion:null`、`status:updated`。同版本或更低版本不会触发安装由版本比较单测覆盖。

该测试重复了多次（每次先重置沙箱到 0.3.9、重启隔离 profile），均可更新与保留备份。新开页面单独加载 0.4.0 也正常。测试运行中曾尝试加一个“页面监测到版本不一致就刷新”的保险，后发现 DSH 自身已经能重新组合并刷新前端内容，保险徒增每几秒一次状态轮询，最终删除；最终交付的是不含该轮询的代码。

## 推送后的生产 GitHub 实测

`0.4.0` 发布到 `Read-More-Books/dsh-optimizer` 的 `main`（提交 `c7f5a7eb6b795d836d57cd15acefa7bccb673075`）后，把同一隔离沙箱重新填回最终发布包并只改版本号为 `0.3.9`；更新地址使用产品自带的真实 `raw.githubusercontent.com` 清单和 `codeload.github.com` 归档，不再指向本地模拟源。实际在 2026-12-18 18:44 点击设置页“立即检查并更新”：

- 状态依次为 `checking` → `installing`（已识别远端 0.4.0）→ `updated`；约 3.2 秒后同一服务已返回 `currentVersion:0.4.0`、`busy:false`、有效的新 `nextCheckAt`。
- 安装备份为 `0.4.0-2026-12-18T10-44-24-587Z-22016`，磁盘 `package.json`、`src/client/version.js` 和 `update.json.lastInstalled` 均为 0.4.0。
- 全程原始页面导航计数仍为 1（仅打开页那一次）；再等 8.1 秒，旧页面标题与更新卡片都显示 v0.4.0，4 秒后仍一致；新开页面正常。此前与之后 `pageerror`/控制台 error 都为空。

因此，生产 GitHub 的清单读取、归档下载、解包校验、备份写入、重新组合与浏览器界面更新均已实测；不是仅做单测或静态检查。

## 自动化测试

`npm run check` 先 esbuild 生成 `dist/client.js`（约 85 kB），再跑 `node --test tests/*.test.mjs`。最终结果 **48/48 通过，0 失败**（约 1.2 秒）：

- 原有 36 例：折叠/滚动 12、缩放/启动采样 10、RPC 只读共享 9、设置存储 5。
- 新增 12 例：semver 与偏好白名单；手写 ustar 归档解包及越界/链接/错误根/版本不符拒绝；GitHub 清单请求；首检与间隔时间计算；本地安装/重载、写入失败恢复；registry 分支与失败诊断；路由输入/错误；更新客户端；无插件管理器时的“需要重启”提示。
- 覆盖的已知修复：首次应约 20 秒启动检查；`checkNow` 响应在调度完成后取快照；registry 更新后也请求重载；错误消息带底层原因；无管理器不静默。
- 单测中的 registry 使用假插件管理器；真实实测覆盖的是 link 本地安装。Git 方式有意拒绝自动更新。

## 未覆盖 / 边界

- 生产 GitHub 真实下载已在推送后实测（见上一节）；若以后网络不可达仍会显示错误并按间隔等待。
- 未验证 Windows 进程被强制终止时写入到一半的恢复；回滚由可注入失败的文件系统单测覆盖。
- 归档由 HTTPS 获取并做内容约束，但没有独立代码签名；信任边界仍是本项目 GitHub `main`。不支持降级、自定义地址/镜像或 Git 检出自动改写。
- 备份用于写入失败回滚，不是已成功升级后的自动降级机制。真实 DSH 的插件管理器升级 registry 的实际执行仅由假管理器单测覆盖。
- 自动更新不修复 0.3.0 记录中的折叠/工作区切换/全面加速未达标项；那些是独立功能问题，见 README 与对应实测记录。
