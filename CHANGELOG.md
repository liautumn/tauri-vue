# 更新日志

## 0.1.1

- 界面迁移到 Element Plus，统一主框架、设置中心、主题、字号、强调色和双语文案，移除 Quasar。
- 新增 axios 请求封装、用户权限与 `v-permission` 指令、路由权限校验及 Pinia 持久化。
- 日志改为 Tauri 后端 `app_log` 写入按日期划分的日志文件，桌面通知接入 Tauri 通知插件。
- 自动更新改用 Tauri 官方 `tauri-plugin-updater` 与 GitHub Releases，支持自动检查间隔、自动下载、倒计时重启、通知提醒和更新日志查看。
- 更新日志优先读取 GitHub Releases API，限流或失败时回退读取 `CHANGELOG.md`；Release 正文由流水线自动从 `CHANGELOG.md` 生成。
- 发布流水线直接创建已发布 Release，当前仅构建 Apple Silicon macOS 的 `app` 和 `dmg` 安装包。

## 0.1.0

- 示例合集包含串口/TCP、WebSocket、MQTT 和 SQLite。桌面窗口中的收发日志和 SQLite 表格会利用可用的垂直空间。
- 串口/TCP 示例支持文本与十六进制收发、定时发送和传输统计。WebSocket 和 MQTT 示例提供连接设置和消息查看，MQTT 支持订阅与发布。
- SQLite 示例支持记录的新增、编辑、删除、搜索和分页。数据库与活动日志保存在本机应用数据目录。
- 应用支持简体中文和英文、主题切换、桌面通知，以及从 GitHub Releases 查看更新日志。
- Linux x86_64 提供 DEB 和 RPM，macOS 提供 Apple Silicon 和 Intel 版本，Windows x86_64 提供 NSIS 安装版和独立运行版。安装版支持签名更新，Windows 独立运行版通过下载新版手动更新。
