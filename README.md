# Tauri Vue 设备控制台

基于 Tauri 2 + Vue 3 + TypeScript + Vite + Element Plus 的桌面设备调试工具，包含串口/TCP、WebSocket、MQTT、SQLite 示例，以及设置中心、权限、axios 请求封装、Tauri 日志和自动更新。

## 开发

```sh
pnpm install
pnpm tauri dev        # 桌面开发：串口、TCP、WebSocket、MQTT、SQLite、通知、更新
pnpm dev              # 浏览器界面预览
pnpm build            # 生产构建
pnpm build:test       # 测试环境构建（保留 sourcemap、不压缩）
cargo test --locked --manifest-path src-tauri/Cargo.toml
```

## 环境与更新

- `.env`：应用名称、默认语言、GitHub 仓库。
- `.env.development` / `.env.test` / `.env.production`：API 地址 `VITE_API_BASE`、官网地址 `VITE_OFFICIAL_URL`；测试/生产环境还可配置更新检查延迟 `VITE_UPDATE_STARTUP_DELAY` 和自动重启延迟 `VITE_UPDATE_RESTART_DELAY`（秒，未配置时默认 10 / 30）。
- 自动更新使用 Tauri 官方 `tauri-plugin-updater`，更新源和公钥配置在 `src-tauri/tauri.conf.json`，更新清单为 GitHub Releases 的 `latest.json`。

## 项目结构

| 路径 | 说明 |
| --- | --- |
| `src/App.vue`、`src/components`、`src/views` | Element Plus 主框架、设置中心与示例页面 |
| `src/api`、`src/utils/request.ts` | axios 请求封装与接口示例 |
| `src/directives`、`src/stores/user.ts` | 权限指令、用户态与路由权限 |
| `src/router`、`src/menu`、`src/i18n` | 路由、菜单与双语文案 |
| `src/stores` | 主题、语言、侧栏、通知、自动更新、设备配置 |
| `src/services` | 串口/TCP、MQTT、SQLite、桌面能力与更新日志调用 |
| `src/utils/logger.ts` | Tauri 日志（Rust `app_log`，按日期写入日志目录） |
| `src-tauri` | Rust 后端命令、插件权限与 Tauri 配置 |
| `.github/workflows/release.yml` | 多平台构建与 GitHub Releases 发布 |

SQLite 数据库位于应用数据目录 `database/app.sqlite3`，日志位于应用日志目录 `YYYY-MM-DD.log`，MQTT 密码仅保存在当前页面内存中。

## 发布

在 **设置 → 关于** 中检查更新、下载并重启安装；支持自动检查间隔、自动下载和桌面通知。发布新版本时更新 `package.json` 版本号与 `CHANGELOG.md`，推送 `v*` 标签后由 GitHub Actions 构建并发布。签名密钥通过仓库 Actions Secrets 配置。
