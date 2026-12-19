# dsh-optimizer 0.6.1 实测记录：插件市场显示中文描述

日期：2026-12-19。宿主：本机 DeepSeek Harness `0.3.0-rc.3` 桌面端；检查的市场：`dsh-market 1.88.5` 的「已安装 (10)」页。

## 原因

`dshmarket` 对已安装包的作者简介优先取市场目录里的本地化文本；**目录里没有的本地安装包，则回退到 `manifest.description`，也就是 `package.json` 的 `description`，不读取 `locale/*.json`**。本插件没有收录进市场公开目录，旧 `package.json.description` 又是英文，所以「已安装」中整段显示英文。

这不同于 DSH 原生插件详情的本地化：原生详情能读取 `locale/zh.json` 的 `meta.description`，因此只改 locale 不足以修正这个市场的已安装卡片。

## 改动

- `package.json` 的 `description` 改为中文，并在 `locale/zh.json`、`locale/en.json` 同步最新功能描述。
- 版本从 `0.6.0` 升至 `0.6.1`，同步 `package-lock.json`、`src/client/version.js` 并重新构建 `dist/client.js`。功能、默认值与设置不变。
- 新描述：**DeepSeek Harness 运行时优化：折叠历史按需挂载，稳定长会话滚动，平滑缩放与减少动效，共享只读目录请求，并提供本地性能诊断、插件自耗读数和自动更新。**

## 验证

- `npm run check`：**62/62 通过**，重新生成 `dist/client.js`（139,449 字节）。
- 在正在运行的 DSH 桌面窗口打开「插件市场 → 已安装」，无需重装或重启，卡片显示 **dsh-optimizer · v0.6.1 · 本地开发**，简介为上面的完整中文；读取后已切回原会话。
- 公开市场目录（`awesome-dsh-plugin.com/plugins.json`）检索 `dsh-optimizer`、`read-more-books` 命中为 0。因此这里的修复是让**已安装页**说中文；若以后要进入市场的「发现」列表，需要另行向该目录提交收录，不能只靠本仓库改字。
